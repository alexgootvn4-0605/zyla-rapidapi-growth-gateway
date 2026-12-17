import { OPENAPI_SPEC } from './openapi.mjs';
import { scrapeGoogleAds } from './scrapers/google-ads.mjs';
import { scrapeProductHunt } from './scrapers/product-hunt.mjs';
import { scrapeChromeExtensions } from './scrapers/chrome-extensions.mjs';
import { extractVideoId, scrapeYoutubeTranscript } from './scrapers/youtube-transcript.mjs';

function jsonResponse(body, status = 200, cacheControl = 'public, max-age=120') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'Content-Type, Authorization, X-RapidAPI-Proxy-Secret, X-Zyla-Secret',
      'cache-control': status === 200 ? cacheControl : 'no-store',
    },
  });
}

function isAuthorized(request, env = {}) {
  const expectedSecret = env.API_GATEWAY_SECRET;
  if (!expectedSecret || env.PUBLIC_DEMO_MODE === 'true') {
    return true;
  }

  const rapidSecret = request.headers.get('X-RapidAPI-Proxy-Secret');
  const zylaSecret = request.headers.get('X-Zyla-Secret');
  const authHeader = request.headers.get('Authorization') || '';
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : null;

  return (
    rapidSecret === expectedSecret ||
    zylaSecret === expectedSecret ||
    bearerSecret === expectedSecret
  );
}

async function handleGoogleAds(url) {
  const query = (
    url.searchParams.get('domain') ||
    url.searchParams.get('q') ||
    url.searchParams.get('query') ||
    url.searchParams.get('advertiserId') ||
    ''
  ).trim();

  if (!query) {
    return jsonResponse({ error: 'Missing required query parameter: domain' }, 400);
  }

  const region = url.searchParams.get('region') || 'US';
  const format = url.searchParams.get('format') || 'ALL';
  const limit = url.searchParams.get('limit') || '10';

  const result = await scrapeGoogleAds({ query, region, format, limit });
  return jsonResponse(result);
}

async function handleProductHunt(url) {
  const mode = url.searchParams.get('mode') || 'daily_launches';
  const topic = url.searchParams.get('topic') || '';
  const query = url.searchParams.get('q') || url.searchParams.get('query') || '';
  const minVotes = url.searchParams.get('min_votes') || url.searchParams.get('minVotes') || '0';
  const limit = url.searchParams.get('limit') || '20';

  const result = await scrapeProductHunt({ mode, topic, query, minVotes, limit });
  return jsonResponse(result);
}

async function handleChromeExtensions(url) {
  const query = (
    url.searchParams.get('q') ||
    url.searchParams.get('query') ||
    url.searchParams.get('id') ||
    url.searchParams.get('extensionId') ||
    ''
  ).trim();

  if (!query) {
    return jsonResponse({ error: 'Missing required query parameter: q' }, 400);
  }

  const minRating = url.searchParams.get('min_rating') || url.searchParams.get('minRating') || '0';
  const minUsers = url.searchParams.get('min_users') || url.searchParams.get('minUsers') || '0';
  const limit = url.searchParams.get('limit') || '10';

  const result = await scrapeChromeExtensions({ query, minRating, minUsers, limit });
  return jsonResponse(result);
}

async function handleYoutubeTranscript(url) {
  const videoIdOrUrl = (
    url.searchParams.get('videoId') ||
    url.searchParams.get('url') ||
    url.searchParams.get('videoUrl') ||
    url.searchParams.get('v') ||
    ''
  ).trim();

  if (!videoIdOrUrl) {
    return jsonResponse({ error: 'Missing required query parameter: videoId' }, 400);
  }

  if (!extractVideoId(videoIdOrUrl)) {
    return jsonResponse({ error: `Invalid YouTube videoId or URL: "${videoIdOrUrl}"` }, 400);
  }

  const langParam = url.searchParams.get('lang') || url.searchParams.get('languages') || 'en,vi';
  const languages = langParam
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const includeTimestamps = url.searchParams.get('timestamps') !== 'false';

  const result = await scrapeYoutubeTranscript({
    videoIdOrUrl,
    languages: languages.length ? languages : ['en', 'vi'],
    includeTimestamps,
  });
  return jsonResponse(result);
}

export async function routeRequest(request, env = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, OPTIONS',
        'access-control-allow-headers': 'Content-Type, Authorization, X-RapidAPI-Proxy-Secret, X-Zyla-Secret',
      },
    });
  }

  const url = new URL(request.url);

  if (url.pathname === '/health' || url.pathname === '/') {
    return jsonResponse(
      {
        service: 'Zyla & RapidAPI Growth Intelligence Gateway',
        status: 'ok',
        endpoints: [
          '/health',
          '/openapi.json',
          '/v1/google-ads',
          '/v1/product-hunt',
          '/v1/chrome-extensions',
          '/v1/youtube-transcript',
        ],
      },
      200,
      'no-store'
    );
  }

  if (url.pathname === '/openapi.json') {
    return jsonResponse(OPENAPI_SPEC, 200, 'public, max-age=300');
  }

  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({ error: 'Unauthorized: invalid or missing API gateway secret' }, 401);
  }

  try {
    switch (url.pathname) {
      case '/v1/google-ads':
        return await handleGoogleAds(url);
      case '/v1/product-hunt':
        return await handleProductHunt(url);
      case '/v1/chrome-extensions':
        return await handleChromeExtensions(url);
      case '/v1/youtube-transcript':
        return await handleYoutubeTranscript(url);
      default:
        return jsonResponse({ error: 'Not found' }, 404);
    }
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
}

export async function createNodeServer(env = typeof process !== 'undefined' ? process.env : {}) {
  const httpMod = 'node:http';
  const http = await import(httpMod);

  return http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || '127.0.0.1:8787';
      const fullUrl = `http://${host}${req.url || '/'}`;
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }

      const webReq = new Request(fullUrl, {
        method: req.method || 'GET',
        headers,
      });

      const webRes = await routeRequest(webReq, env);
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
  });
}

async function maybeStartCliServer() {
  if (typeof process === 'undefined' || !process.versions?.node || !process.argv?.[1]) {
    return;
  }
  const urlMod = 'node:url';
  const { pathToFileURL } = await import(urlMod);
  if (import.meta.url !== pathToFileURL(process.argv[1]).href) {
    return;
  }

  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '127.0.0.1';
  const server = await createNodeServer(process.env);
  server.listen(port, host, () => {
    console.log(`zyla-rapidapi-growth-gateway listening on http://${host}:${port}`);
  });
}

maybeStartCliServer();

export default {
  fetch(request, env) {
    return routeRequest(request, env);
  },
};
