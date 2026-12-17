const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ID_REGEX = /^[a-p]{32}$/;

export function parseExtensionId(raw) {
  const trimmed = String(raw || '').trim();
  if (ID_REGEX.test(trimmed)) return trimmed;
  const match = trimmed.match(/([a-p]{32})(?:[/?#]|$)/);
  return match ? match[1] : null;
}

async function fetchHtml(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return { html: await res.text(), finalUrl: res.url };
  } finally {
    clearTimeout(timer);
  }
}

function extractAfData(html, key) {
  const marker = `AF_initDataCallback({key: '${key}'`;
  const start = html.indexOf(marker);
  if (start === -1) return null;
  const dataIdx = html.indexOf('data:', start);
  if (dataIdx === -1) return null;
  const arrayStart = html.indexOf('[', dataIdx);
  if (arrayStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = arrayStart; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      depth++;
    } else if (ch === ']') {
      depth--;
      if (depth === 0) {
        return JSON.parse(html.slice(arrayStart, i + 1));
      }
    }
  }
  return null;
}

function collectExtensionIds(node, out, seen) {
  if (!Array.isArray(node)) return;
  if (typeof node[0] === 'string' && ID_REGEX.test(node[0]) && !seen.has(node[0])) {
    seen.add(node[0]);
    out.push(node[0]);
  }
  for (const child of node) {
    if (Array.isArray(child)) collectExtensionIds(child, out, seen);
  }
}

function normalizeWebsite(domainOrUrl, fallbackUrl) {
  const raw = typeof domainOrUrl === 'string' && domainOrUrl.trim() ? domainOrUrl.trim() : null;
  if (raw) {
    return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  }
  if (typeof fallbackUrl === 'string' && /^https?:\/\//i.test(fallbackUrl.trim())) {
    return fallbackUrl.trim();
  }
  return null;
}

export async function searchExtensionIds(query) {
  const url = `https://chromewebstore.google.com/search/${encodeURIComponent(query)}`;
  const { html } = await fetchHtml(url);
  const ids = [];
  const seen = new Set();

  const ds1 = extractAfData(html, 'ds:1');
  if (ds1) {
    collectExtensionIds(ds1, ids, seen);
  }
  if (ids.length === 0) {
    for (const m of html.matchAll(/\/detail\/[a-z0-9-]+\/([a-p]{32})/g)) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        ids.push(m[1]);
      }
    }
  }
  return ids;
}

export async function fetchExtensionDetail(extensionId, matchedQuery) {
  const targetUrl = `https://chromewebstore.google.com/detail/${extensionId}`;
  const { html, finalUrl } = await fetchHtml(targetUrl);
  const ds0 = extractAfData(html, 'ds:0');
  if (!ds0 || !Array.isArray(ds0[0])) return null;

  const core = ds0[0];
  const devBlock = Array.isArray(ds0[10]) ? ds0[10] : [];
  const catBlock = Array.isArray(core[11]) ? core[11] : [];
  const langs = Array.isArray(ds0[16]) ? ds0[16] : [];

  const rawRating = typeof core[3] === 'number' ? core[3] : null;
  const rating = rawRating !== null ? Math.round(rawRating * 100) / 100 : null;

  return {
    extensionId: typeof core[0] === 'string' ? core[0] : extensionId,
    name: typeof core[2] === 'string' ? core[2] : '',
    summary: typeof core[6] === 'string' ? core[6] : '',
    rating,
    ratingCount: typeof core[4] === 'number' ? core[4] : null,
    userCount: typeof core[14] === 'number' ? core[14] : null,
    category: typeof catBlock[0] === 'string' ? catBlock[0] : null,
    version: typeof ds0[13] === 'string' ? ds0[13] : null,
    developerName: typeof devBlock[5] === 'string' ? devBlock[5] : null,
    developerEmail: typeof devBlock[0] === 'string' ? devBlock[0] : null,
    developerWebsite: normalizeWebsite(core[7], ds0[26]),
    privacyPolicyUrl: typeof ds0[33] === 'string' ? ds0[33] : null,
    size: typeof ds0[15] === 'string' ? ds0[15] : null,
    languagesCount: langs.length,
    matchedQuery,
    url: finalUrl,
  };
}

export async function scrapeChromeExtensions({
  query = '',
  minRating = 0,
  minUsers = 0,
  limit = 10,
} = {}) {
  const cleanQuery = String(query || '').trim();
  const maxResults = Math.min(25, Math.max(1, Number(limit) || 10));
  const minRatingNum = Math.max(0, Number(minRating) || 0);
  const minUsersNum = Math.max(0, Number(minUsers) || 0);

  const directId = parseExtensionId(cleanQuery);
  const queue = [];

  if (directId) {
    queue.push({ extensionId: directId, matchedQuery: 'direct_id' });
  } else {
    const ids = await searchExtensionIds(cleanQuery);
    for (const id of ids) {
      queue.push({ extensionId: id, matchedQuery: cleanQuery });
    }
  }

  const results = [];
  const concurrency = 5;
  let cursor = 0;

  while (cursor < queue.length && results.length < maxResults) {
    const batch = queue.slice(cursor, cursor + concurrency);
    cursor += batch.length;

    const settled = await Promise.allSettled(
      batch.map((item) => fetchExtensionDetail(item.extensionId, item.matchedQuery))
    );

    for (const entry of settled) {
      if (entry.status !== 'fulfilled' || !entry.value) continue;
      const rec = entry.value;

      if (minRatingNum > 0 && (rec.rating === null || rec.rating < minRatingNum)) continue;
      if (minUsersNum > 0 && (rec.userCount === null || rec.userCount < minUsersNum)) continue;

      results.push(rec);
      if (results.length >= maxResults) break;
    }
  }

  return {
    query: cleanQuery,
    count: results.length,
    items: results,
  };
}
