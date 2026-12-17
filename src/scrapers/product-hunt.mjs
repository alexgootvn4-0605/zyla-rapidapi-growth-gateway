const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function decodeHtmlEntities(input) {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripTags(input) {
  return input.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function canonicalProductUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.search = '';
    u.hash = '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return rawUrl.split('?')[0].replace(/\/+$/, '');
  }
}

function extractSlug(url) {
  const m = url.match(/\/products\/([^/?#]+)/);
  return m ? m[1] : null;
}

function toIsoDate(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? trimmed : d.toISOString();
}

function extractTag(block, tagName) {
  const m = block.match(new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i'));
  return m ? m[1].trim() : null;
}

async function fetchWithTimeout(url, headers, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { headers, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAtomFeed(topic = '') {
  const cleanTopic = topic.trim().toLowerCase();
  const feedUrl = cleanTopic
    ? `https://www.producthunt.com/feed?category=${encodeURIComponent(cleanTopic)}`
    : 'https://www.producthunt.com/feed';

  const res = await fetchWithTimeout(feedUrl, {
    'User-Agent': USER_AGENT,
    Accept: 'application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${feedUrl}`);
  }

  const xml = await res.text();
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  const records = [];

  for (const entry of entries) {
    const rawId = extractTag(entry, 'id');
    const postIdMatch = rawId?.match(/Post\/(\d+)/);
    const postId = postIdMatch ? postIdMatch[1] : null;

    const rawTitle = extractTag(entry, 'title');
    const name = rawTitle ? decodeHtmlEntities(stripTags(rawTitle)) : '';
    if (!name) continue;

    const linkMatch = entry.match(/<link[^>]*href="([^"]+)"/i);
    const url = linkMatch ? canonicalProductUrl(decodeHtmlEntities(linkMatch[1])) : '';
    if (!url) continue;

    const rawContent = extractTag(entry, 'content') ?? '';
    const decodedContent = decodeHtmlEntities(rawContent);
    const firstParagraph = decodedContent.match(/<p>([\s\S]*?)<\/p>/i)?.[1] ?? decodedContent;
    const tagline = stripTags(firstParagraph).replace(/\s*\|\s*Link$/i, '').trim();

    const redirectMatch = decodedContent.match(/href="(https:\/\/www\.producthunt\.com\/r\/[^"]+)"/i);
    const redirectUrl = redirectMatch ? redirectMatch[1] : null;

    const makers = [];
    for (const am of entry.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi)) {
      const maker = decodeHtmlEntities(stripTags(am[1]));
      if (maker && !makers.includes(maker)) makers.push(maker);
    }

    records.push({
      postId,
      name,
      tagline,
      url,
      slug: extractSlug(url),
      topics: cleanTopic ? [cleanTopic] : [],
      makers,
      publishedAt: toIsoDate(extractTag(entry, 'published')),
      updatedAt: toIsoDate(extractTag(entry, 'updated')),
      votesCount: null,
      commentsCount: null,
      redirectUrl,
      thumbnailUrl: null,
      featured: null,
      source: 'producthunt_atom_feed',
    });
  }

  return records;
}

export async function fetchDailyLeaderboard() {
  const res = await fetchWithTimeout('https://hunted.space/', {
    'User-Agent': USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching https://hunted.space/`);
  }

  const html = await res.text();
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) return [];

  const parsed = JSON.parse(match[1]);
  const posts = parsed.props?.pageProps?.initialStats?.posts ?? [];

  return posts
    .filter((p) => Boolean(p.name && p.url))
    .map((p) => {
      const url = canonicalProductUrl(String(p.url));
      const topics = (p.topics ?? [])
        .map((t) => t.name?.trim())
        .filter(Boolean);

      return {
        postId: p.id !== undefined ? String(p.id) : null,
        name: String(p.name).trim(),
        tagline: p.tagline ? String(p.tagline).trim() : '',
        url,
        slug: p.slug ? String(p.slug) : extractSlug(url),
        topics,
        makers: [],
        publishedAt: toIsoDate(p.featuredAt ?? p.createdAt ?? null),
        updatedAt: null,
        votesCount: typeof p.votesCount === 'number' ? p.votesCount : null,
        commentsCount: typeof p.commentsCount === 'number' ? p.commentsCount : null,
        redirectUrl: p.website ? String(p.website).split('?')[0] : null,
        thumbnailUrl: p.thumbnail?.url ?? null,
        featured: p.featured === 1 || p.featured === true ? true : null,
        source: 'hunted_space_leaderboard',
      };
    });
}

function mergeRecords(primary, extra) {
  return {
    postId: primary.postId ?? extra.postId,
    name: primary.name || extra.name,
    tagline: primary.tagline || extra.tagline,
    url: primary.url || extra.url,
    slug: primary.slug ?? extra.slug,
    topics: Array.from(new Set([...primary.topics, ...extra.topics])),
    makers: Array.from(new Set([...primary.makers, ...extra.makers])),
    publishedAt: primary.publishedAt ?? extra.publishedAt,
    updatedAt: primary.updatedAt ?? extra.updatedAt,
    votesCount: primary.votesCount ?? extra.votesCount,
    commentsCount: primary.commentsCount ?? extra.commentsCount,
    redirectUrl: primary.redirectUrl ?? extra.redirectUrl,
    thumbnailUrl: primary.thumbnailUrl ?? extra.thumbnailUrl,
    featured: primary.featured ?? extra.featured,
    source: primary.source === extra.source ? primary.source : `${primary.source}+${extra.source}`,
  };
}

export async function scrapeProductHunt({
  mode = 'daily_launches',
  topic = '',
  query = '',
  minVotes = 0,
  limit = 20,
} = {}) {
  const validMode = ['daily_launches', 'feed', 'leaderboard'].includes(mode) ? mode : 'daily_launches';
  const cleanTopic = String(topic || '').trim();
  const cleanQuery = String(query || '').trim().toLowerCase();
  const minVoteNum = Math.max(0, Number(minVotes) || 0);
  const maxResults = Math.min(100, Math.max(1, Number(limit) || 20));

  let leaderboard = [];
  let feed = [];

  if (validMode === 'leaderboard') {
    leaderboard = await fetchDailyLeaderboard();
  } else if (validMode === 'feed') {
    feed = await fetchAtomFeed(cleanTopic);
  } else {
    const [lbRes, feedRes] = await Promise.allSettled([
      fetchDailyLeaderboard(),
      fetchAtomFeed(cleanTopic),
    ]);
    if (lbRes.status === 'fulfilled') leaderboard = lbRes.value;
    if (feedRes.status === 'fulfilled') feed = feedRes.value;
    if (leaderboard.length === 0 && feed.length === 0) {
      const err =
        lbRes.status === 'rejected'
          ? lbRes.reason
          : feedRes.status === 'rejected'
            ? feedRes.reason
            : new Error('No records returned from Product Hunt sources');
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  const byKey = new Map();
  const upsert = (rec) => {
    const key = (rec.postId || rec.slug || rec.url || rec.name).toLowerCase();
    const existing = byKey.get(key);
    byKey.set(key, existing ? mergeRecords(existing, rec) : rec);
  };

  for (const r of leaderboard) upsert(r);
  for (const r of feed) upsert(r);

  const topicLower = cleanTopic.toLowerCase().replace(/-/g, ' ');
  const items = Array.from(byKey.values())
    .filter((rec) => {
      if (minVoteNum > 0 && (rec.votesCount === null || rec.votesCount < minVoteNum)) {
        return false;
      }
      if (topicLower && validMode !== 'feed') {
        const hay = `${rec.topics.join(' ')} ${rec.tagline} ${rec.name}`.toLowerCase().replace(/-/g, ' ');
        if (!hay.includes(topicLower)) return false;
      }
      if (cleanQuery) {
        const hay = `${rec.name} ${rec.tagline} ${rec.topics.join(' ')} ${rec.makers.join(' ')}`.toLowerCase();
        if (!hay.includes(cleanQuery)) return false;
      }
      return true;
    })
    .slice(0, maxResults);

  return {
    mode: validMode,
    count: items.length,
    items,
  };
}
