const FALLBACK_WEB_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ANDROID_UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip';
const ANDROID_VR_UA =
  'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';
const IOS_UA = 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_1 like Mac OS X;)';
const TV_UA = 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version';
const CONSENT_COOKIE = 'CONSENT=YES+cb.20210328-17-p0.en+FX+417';

export function extractVideoId(input) {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        const id = parts[1];
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

function decodeHtmlEntities(text) {
  const named = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&apos;': "'",
    '&#39;': "'",
    '&nbsp;': ' ',
  };

  return text
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => named[m] ?? m)
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function cleanCueText(raw) {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBalancedJson(source, marker) {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < source.length; i++) {
    const ch = source[i];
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
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  return null;
}

async function fetchText(url, headers, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function getClientPayload(videoId, client) {
  switch (client) {
    case 'ANDROID':
      return {
        ua: ANDROID_UA,
        body: {
          videoId,
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '20.10.38',
              androidSdkVersion: 34,
              hl: 'en',
              gl: 'US',
            },
          },
          contentCheckOk: true,
          racyCheckOk: true,
        },
      };
    case 'ANDROID_VR':
      return {
        ua: ANDROID_VR_UA,
        body: {
          videoId,
          context: {
            client: {
              clientName: 'ANDROID_VR',
              clientVersion: '1.60.19',
              deviceMake: 'Oculus',
              deviceModel: 'Quest 3',
              osName: 'Android',
              osVersion: '12L',
              androidSdkVersion: 32,
              hl: 'en',
              gl: 'US',
            },
          },
          contentCheckOk: true,
          racyCheckOk: true,
        },
      };
    case 'TVHTML5_SIMPLY_EMBEDDED_PLAYER':
      return {
        ua: TV_UA,
        body: {
          videoId,
          context: {
            client: {
              clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
              clientVersion: '2.0',
              hl: 'en',
              gl: 'US',
            },
            thirdParty: {
              embedUrl: 'https://www.youtube.com/',
            },
          },
          contentCheckOk: true,
          racyCheckOk: true,
        },
      };
    case 'IOS':
      return {
        ua: IOS_UA,
        body: {
          videoId,
          context: {
            client: {
              clientName: 'IOS',
              clientVersion: '20.10.4',
              deviceMake: 'Apple',
              deviceModel: 'iPhone16,2',
              osName: 'iPhone',
              osVersion: '18.1.0.22B83',
              hl: 'en',
              gl: 'US',
            },
          },
          contentCheckOk: true,
          racyCheckOk: true,
        },
      };
  }
}

async function fetchInnertubePlayer(videoId, apiKey, client) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  const { ua, body } = getClientPayload(videoId, client);

  try {
    const res = await fetch(
      `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': ua,
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: CONSENT_COOKIE,
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      }
    );
    if (!res.ok) return { player: null, ua };
    return { player: await res.json(), ua };
  } catch {
    return { player: null, ua };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWatchAndEmbedMeta(videoId) {
  let apiKey = null;
  let htmlPlayer = null;

  try {
    const html = await fetchText(
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`,
      {
        'User-Agent': FALLBACK_WEB_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: CONSENT_COOKIE,
      }
    );

    const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
    if (apiKeyMatch) apiKey = apiKeyMatch[1];

    const rawPlayer = extractBalancedJson(html, 'var ytInitialPlayerResponse =');
    if (rawPlayer) {
      try {
        htmlPlayer = JSON.parse(rawPlayer);
      } catch {
        htmlPlayer = null;
      }
    }
  } catch {
    // Fallback to embed page
  }

  if (!apiKey) {
    try {
      const embedHtml = await fetchText(
        `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?hl=en`,
        {
          'User-Agent': FALLBACK_WEB_UA,
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: CONSENT_COOKIE,
        }
      );
      const apiKeyMatch = embedHtml.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
      if (apiKeyMatch) apiKey = apiKeyMatch[1];
    } catch {
      // Ignore
    }
  }

  return { apiKey, htmlPlayer };
}

function getTrackLanguageName(track) {
  if (track.name?.simpleText) return track.name.simpleText;
  if (track.name?.runs?.length) {
    return track.name.runs.map((r) => r.text ?? '').join('').trim();
  }
  return track.languageCode;
}

function selectCaptionTrack(tracks, preferredLanguages) {
  if (tracks.length === 0) return null;

  for (const lang of preferredLanguages) {
    const normalized = lang.trim().toLowerCase();
    if (!normalized) continue;

    const exactManual = tracks.find(
      (t) => t.languageCode.toLowerCase() === normalized && t.kind !== 'asr'
    );
    if (exactManual) return exactManual;

    const exactAny = tracks.find((t) => t.languageCode.toLowerCase() === normalized);
    if (exactAny) return exactAny;

    const prefixManual = tracks.find(
      (t) => t.languageCode.toLowerCase().startsWith(`${normalized}-`) && t.kind !== 'asr'
    );
    if (prefixManual) return prefixManual;

    const prefixAny = tracks.find((t) =>
      t.languageCode.toLowerCase().startsWith(`${normalized}-`)
    );
    if (prefixAny) return prefixAny;
  }

  return tracks.find((t) => t.kind !== 'asr') ?? tracks[0];
}

function parseJson3Segments(raw) {
  const data = JSON.parse(raw);
  const segments = [];
  for (const ev of data.events ?? []) {
    if (!ev.segs?.length) continue;
    const text = cleanCueText(ev.segs.map((s) => s.utf8 ?? '').join(''));
    if (!text) continue;
    const startSec = Number(((ev.tStartMs ?? 0) / 1000).toFixed(3));
    const durationSec = Number(((ev.dDurationMs ?? 0) / 1000).toFixed(3));
    segments.push({ startSec, durationSec, text });
  }
  return segments;
}

function parseXmlSegments(raw) {
  const segments = [];

  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
  let match;
  while ((match = textRegex.exec(raw)) !== null) {
    const attrs = match[1];
    const startMatch = attrs.match(/start="([^"]+)"/);
    const durMatch = attrs.match(/dur="([^"]+)"/);
    const text = cleanCueText(match[2]);
    if (!text) continue;
    segments.push({
      startSec: Number((Number(startMatch?.[1] ?? 0)).toFixed(3)),
      durationSec: Number((Number(durMatch?.[1] ?? 0)).toFixed(3)),
      text,
    });
  }

  if (segments.length > 0) return segments;

  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
  while ((match = pRegex.exec(raw)) !== null) {
    const attrs = match[1];
    const tMatch = attrs.match(/\bt="([^"]+)"/);
    const dMatch = attrs.match(/\bd="([^"]+)"/);
    const text = cleanCueText(match[2]);
    if (!text) continue;
    segments.push({
      startSec: Number(((Number(tMatch?.[1] ?? 0)) / 1000).toFixed(3)),
      durationSec: Number(((Number(dMatch?.[1] ?? 0)) / 1000).toFixed(3)),
      text,
    });
  }

  return segments;
}

async function fetchTrackSegments(baseUrl, ua) {
  const headers = {
    'User-Agent': ua,
    'Accept-Language': 'en-US,en;q=0.9',
    Cookie: CONSENT_COOKIE,
  };

  const json3Url = new URL(baseUrl);
  json3Url.searchParams.set('fmt', 'json3');

  try {
    const jsonRaw = await fetchText(json3Url.toString(), headers);
    if (jsonRaw.trim().startsWith('{')) {
      const segs = parseJson3Segments(jsonRaw);
      if (segs.length > 0) return segs;
    }
  } catch {
    // Fall through to XML fetch
  }

  try {
    const xmlRaw = await fetchText(baseUrl, headers);
    const segs = parseXmlSegments(xmlRaw);
    if (segs.length > 0) return segs;
  } catch {
    // Fall through to srv1 explicit
  }

  const srv1Url = new URL(baseUrl);
  srv1Url.searchParams.set('fmt', 'srv1');
  const srv1Raw = await fetchText(srv1Url.toString(), headers);
  return parseXmlSegments(srv1Raw);
}

function mergePlayerMetadata(players) {
  let title = '';
  let author = '';
  let channelName = '';
  let channelId = '';
  let lengthSeconds = 0;
  let viewCount = 0;
  let publishDate = '';

  for (const p of players) {
    if (!p) continue;
    const vd = p.videoDetails;
    const mf = p.microformat?.playerMicroformatRenderer;
    if (!title && vd?.title) title = vd.title;
    if (!author && vd?.author) author = vd.author;
    if (!channelName) channelName = mf?.ownerChannelName || vd?.author || '';
    if (!channelId && vd?.channelId) channelId = vd.channelId;
    if (!lengthSeconds) lengthSeconds = Number(vd?.lengthSeconds ?? mf?.lengthSeconds ?? 0);
    if (!viewCount) viewCount = Number(vd?.viewCount ?? mf?.viewCount ?? 0);
    if (!publishDate) publishDate = mf?.publishDate ?? mf?.uploadDate ?? '';
  }

  return {
    title,
    author,
    channelName,
    channelId,
    lengthSeconds,
    viewCount,
    publishDate,
  };
}

export async function scrapeYoutubeTranscript({
  videoIdOrUrl,
  languages = ['en', 'vi'],
  includeTimestamps = true,
}) {
  const videoId = extractVideoId(videoIdOrUrl);
  if (!videoId) {
    throw new Error(`Invalid YouTube URL or video ID: "${videoIdOrUrl}"`);
  }

  const { apiKey, htmlPlayer } = await fetchWatchAndEmbedMeta(videoId);
  const candidates = [];

  if (apiKey) {
    const clients = ['ANDROID', 'ANDROID_VR', 'TVHTML5_SIMPLY_EMBEDDED_PLAYER', 'IOS'];
    for (const client of clients) {
      const { player, ua } = await fetchInnertubePlayer(videoId, apiKey, client);
      if (player) {
        candidates.push({ player, ua });
        if (player.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length) {
          break;
        }
      }
    }
  }

  if (htmlPlayer) {
    candidates.push({ player: htmlPlayer, ua: FALLBACK_WEB_UA });
  }

  const meta = mergePlayerMetadata(candidates.map((c) => c.player));

  let lastError = null;
  for (const candidate of candidates) {
    const tracks = candidate.player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    if (tracks.length === 0) continue;

    const chosen = selectCaptionTrack(tracks, languages);
    if (!chosen) continue;

    try {
      const segments = await fetchTrackSegments(chosen.baseUrl, candidate.ua);
      if (segments.length === 0) continue;

      const transcriptText = segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
      const wordCount = transcriptText ? transcriptText.split(/\s+/).length : 0;
      const availableLanguages = Array.from(new Set(tracks.map((t) => t.languageCode)));

      return {
        videoId,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        title: meta.title,
        channelName: meta.channelName,
        author: meta.author,
        channelId: meta.channelId,
        lengthSeconds: meta.lengthSeconds,
        viewCount: meta.viewCount,
        publishDate: meta.publishDate,
        languageCode: chosen.languageCode,
        languageName: getTrackLanguageName(chosen),
        isAutoGenerated: chosen.kind === 'asr',
        availableLanguages,
        wordCount,
        transcriptText,
        segments: includeTimestamps ? segments : [],
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  if (lastError) {
    throw new Error(`Failed to fetch captions for ${videoId}: ${lastError.message}`);
  }
  const statuses = candidates
    .map((c) => `${c.player.playabilityStatus?.status ?? '?'}:${c.player.playabilityStatus?.reason ?? 'no tracks'}`)
    .join('; ');
  throw new Error(`No captions available for ${videoId} (${statuses || 'no player response'})`);
}
