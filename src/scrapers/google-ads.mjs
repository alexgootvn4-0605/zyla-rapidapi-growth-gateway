const SEARCH_SUGGESTIONS_URL =
  'https://adstransparency.google.com/anji/_/rpc/SearchService/SearchSuggestions';
const SEARCH_CREATIVES_URL =
  'https://adstransparency.google.com/anji/_/rpc/SearchService/SearchCreatives';

const WEB_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const FORMAT_MAP = {
  1: 'TEXT',
  2: 'IMAGE',
  3: 'VIDEO',
};

const REGION_GEO_IDS = {
  US: 2840,
  GB: 2826,
  UK: 2826,
  CA: 2124,
  AU: 2036,
  DE: 2276,
  FR: 2250,
  ES: 2724,
  IT: 2380,
  NL: 2528,
  BE: 2056,
  CH: 2756,
  AT: 2040,
  SE: 2752,
  NO: 2578,
  DK: 2208,
  FI: 2246,
  IE: 2372,
  PT: 2620,
  PL: 2616,
  CZ: 2203,
  RO: 2642,
  HU: 2348,
  GR: 2300,
  BR: 2076,
  MX: 2484,
  AR: 2032,
  CL: 2152,
  CO: 2170,
  IN: 2356,
  JP: 2392,
  KR: 2410,
  SG: 2702,
  VN: 2704,
  ID: 2360,
  TH: 2764,
  PH: 2608,
  MY: 2458,
  TW: 2158,
  HK: 2344,
  NZ: 2554,
  ZA: 2710,
  AE: 2784,
  SA: 2682,
  IL: 2376,
  TR: 2792,
};

export class GoogleAdsBlockedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GoogleAdsBlockedError';
  }
}

function resolveRegion(regionInput) {
  const raw = (regionInput ?? 'US').trim();
  if (!raw || ['anywhere', 'global', 'all'].includes(raw.toLowerCase())) {
    return { regionCode: 'anywhere' };
  }
  if (/^\d+$/.test(raw)) {
    return { regionCode: raw, geoId: Number(raw) };
  }
  const upper = raw.toUpperCase();
  const geoId = REGION_GEO_IDS[upper];
  if (geoId !== undefined) {
    return { regionCode: upper === 'UK' ? 'GB' : upper, geoId };
  }
  return { regionCode: 'anywhere' };
}

function parseQueryTarget(rawQuery) {
  const trimmed = rawQuery.trim();
  const urlAdvMatch = trimmed.match(/adstransparency\.google\.com\/advertiser\/(AR\d+)/i);
  if (urlAdvMatch) {
    return { kind: 'advertiserId', advertiserId: urlAdvMatch[1].toUpperCase() };
  }
  if (/^AR\d{10,}$/i.test(trimmed)) {
    return { kind: 'advertiserId', advertiserId: trimmed.toUpperCase() };
  }

  let candidate = trimmed;
  if (/^https?:\/\//i.test(candidate)) {
    try {
      candidate = new URL(candidate).hostname;
    } catch {
      candidate = candidate.replace(/^https?:\/\//i, '').split('/')[0] ?? candidate;
    }
  } else if (candidate.includes('/') && !candidate.includes(' ')) {
    candidate = candidate.split('/')[0] ?? candidate;
  }
  candidate = candidate.replace(/^www\./i, '').toLowerCase();

  if (!candidate.includes(' ') && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(candidate)) {
    return { kind: 'domain', domain: candidate };
  }

  return { kind: 'name', name: trimmed };
}

function epochToIso(ts) {
  if (!ts || ts['1'] === undefined || ts['1'] === null) return null;
  const sec = Number(ts['1']);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  return new Date(sec * 1000).toISOString();
}

function extractPreviewUrl(item) {
  const html = item['3']?.['3']?.['2'];
  if (typeof html === 'string') {
    const m = html.match(/src="([^"]+)"/i) || html.match(/src='([^']+)'/i);
    if (m?.[1]) {
      return m[1].replace(/&amp;/g, '&');
    }
  }
  const contentJsUrl = item['3']?.['1']?.['4'];
  if (typeof contentJsUrl === 'string' && contentJsUrl.startsWith('http')) {
    return contentJsUrl;
  }
  return null;
}

async function postRpc(url, reqPayload, timeoutMs = 20000) {
  const body = new URLSearchParams({ 'f.req': JSON.stringify(reqPayload) }).toString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'https://adstransparency.google.com',
        Referer: 'https://adstransparency.google.com/',
        'User-Agent': WEB_UA,
        Accept: '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      body,
    });

    const text = await res.text();
    if (res.status === 403 || res.status === 429 || res.status === 503) {
      throw new GoogleAdsBlockedError(`HTTP ${res.status} from ${url}`);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 200)}`);
    }

    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      throw new GoogleAdsBlockedError(`Unexpected non-JSON response from ${url}: ${trimmed.slice(0, 120)}`);
    }

    return JSON.parse(trimmed);
  } finally {
    clearTimeout(timer);
  }
}

async function resolveBySuggestions(query, geoId) {
  const payload = {
    '1': query,
    '2': 10,
    '3': 10,
    '5': { '1': 1 },
  };
  if (geoId !== undefined) {
    payload['4'] = [geoId];
  }

  const res = await postRpc(SEARCH_SUGGESTIONS_URL, payload);
  const items = res['1'] ?? [];

  let bestAdvertiser;
  let firstDomain;

  for (const entry of items) {
    const adv = entry['1'];
    if (adv?.['2']) {
      const upperBound = Number(adv['4']?.['2']?.['2'] ?? adv['4']?.['2']?.['1'] ?? 0);
      const score = Number.isFinite(upperBound) ? upperBound : 0;
      if (!bestAdvertiser || score > bestAdvertiser.score) {
        bestAdvertiser = {
          id: adv['2'],
          name: adv['1'] ?? '',
          score,
        };
      }
    }
    const dom = entry['2']?.['1'];
    if (dom && !firstDomain) {
      firstDomain = dom;
    }
  }

  return {
    advertiserId: bestAdvertiser?.id,
    advertiserName: bestAdvertiser?.name,
    domain: firstDomain,
  };
}

async function fetchCreativesPage({ advertiserId, domain, geoId, pageSize, pageToken }) {
  const filter = {
    '12': {
      '1': domain ?? '',
      '2': true,
    },
  };
  if (advertiserId) {
    filter['13'] = { '1': [advertiserId] };
  }
  if (geoId !== undefined) {
    filter['8'] = [geoId];
  }

  const payload = {
    '2': pageSize,
    '3': filter,
    '7': { '1': 1 },
  };
  if (pageToken) {
    payload['4'] = pageToken;
  }

  return postRpc(SEARCH_CREATIVES_URL, payload);
}

async function collectForTarget(rawQuery, target, regionInfo, formatFilter, limit, seenKeys) {
  const records = [];
  let pageToken;
  const maxPages = 10;
  const pageSize = Math.min(Math.max(limit * (formatFilter === 'ALL' ? 1 : 3), 20), 100);

  for (let page = 0; page < maxPages && records.length < limit; page++) {
    const res = await fetchCreativesPage({
      advertiserId: target.advertiserId,
      domain: target.domain,
      geoId: regionInfo.geoId,
      pageSize,
      pageToken,
    });

    const items = res['1'] ?? [];
    if (items.length === 0) {
      break;
    }

    for (const item of items) {
      const advertiserId = item['1'] ?? target.advertiserId ?? '';
      const creativeId = item['2'] ?? '';
      if (!advertiserId || !creativeId) continue;

      const format = FORMAT_MAP[item['4'] ?? 1] ?? 'TEXT';
      if (formatFilter !== 'ALL' && format !== formatFilter) {
        continue;
      }

      const key = `${advertiserId}:${creativeId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const regionSuffix = regionInfo.geoId ? `?region=${encodeURIComponent(regionInfo.regionCode)}` : '';
      records.push({
        query: rawQuery,
        advertiserId,
        advertiserName: item['12'] ?? target.advertiserName ?? '',
        creativeId,
        format,
        region: regionInfo.regionCode,
        domain: item['14'] ?? target.domain ?? null,
        daysShown: typeof item['13'] === 'number' ? item['13'] : null,
        firstShown: epochToIso(item['6']),
        lastShown: epochToIso(item['7']),
        previewUrl: extractPreviewUrl(item),
        transparencyUrl: `https://adstransparency.google.com/advertiser/${advertiserId}/creative/${creativeId}${regionSuffix}`,
        advertiserUrl: `https://adstransparency.google.com/advertiser/${advertiserId}${regionSuffix}`,
      });

      if (records.length >= limit) {
        break;
      }
    }

    pageToken = res['2'];
    if (!pageToken) {
      break;
    }
  }

  return records;
}

export async function scrapeGoogleAds({ query, region = 'US', format = 'ALL', limit = 10 }) {
  const cleanQuery = String(query || '').trim();
  const maxAds = Math.min(50, Math.max(1, Number(limit) || 10));
  const formatFilter = ['ALL', 'TEXT', 'IMAGE', 'VIDEO'].includes(String(format).toUpperCase())
    ? String(format).toUpperCase()
    : 'ALL';
  const regionInfo = resolveRegion(region);

  const seenKeys = new Set();
  const failures = [];
  let records = [];
  let blocked = false;

  try {
    const parsed = parseQueryTarget(cleanQuery);

    if (parsed.kind === 'advertiserId') {
      records = await collectForTarget(
        cleanQuery,
        { advertiserId: parsed.advertiserId },
        regionInfo,
        formatFilter,
        maxAds,
        seenKeys
      );
    } else if (parsed.kind === 'domain') {
      records = await collectForTarget(
        cleanQuery,
        { domain: parsed.domain },
        regionInfo,
        formatFilter,
        maxAds,
        seenKeys
      );

      if (records.length === 0) {
        const suggestion = await resolveBySuggestions(parsed.domain, regionInfo.geoId);
        if (suggestion.advertiserId) {
          records = await collectForTarget(
            cleanQuery,
            {
              advertiserId: suggestion.advertiserId,
              advertiserName: suggestion.advertiserName,
            },
            regionInfo,
            formatFilter,
            maxAds,
            seenKeys
          );
        }
      }
    } else {
      const suggestion = await resolveBySuggestions(parsed.name, regionInfo.geoId);
      if (suggestion.advertiserId) {
        records = await collectForTarget(
          cleanQuery,
          {
            advertiserId: suggestion.advertiserId,
            advertiserName: suggestion.advertiserName,
          },
          regionInfo,
          formatFilter,
          maxAds,
          seenKeys
        );
      }
      if (records.length === 0 && suggestion.domain) {
        records = await collectForTarget(
          cleanQuery,
          { domain: suggestion.domain },
          regionInfo,
          formatFilter,
          maxAds,
          seenKeys
        );
      }
    }

    if (records.length === 0) {
      failures.push({
        query: cleanQuery,
        error: `No ad creatives found for "${cleanQuery}" in region "${regionInfo.regionCode}"`,
      });
    }
  } catch (err) {
    if (err instanceof GoogleAdsBlockedError) {
      blocked = true;
    }
    failures.push({
      query: cleanQuery,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return {
    query: cleanQuery,
    region: regionInfo.regionCode,
    format: formatFilter,
    count: records.length,
    blocked,
    items: records,
    failures,
  };
}
