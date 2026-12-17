import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createNodeServer, routeRequest } from '../src/worker.mjs';

const SECRET = 'test-gateway-secret-123';

test('auth guard enforces API_GATEWAY_SECRET across RapidAPI, Zyla, and Bearer headers', async () => {
  const env = { API_GATEWAY_SECRET: SECRET, PUBLIC_DEMO_MODE: 'false' };

  // /health and /openapi.json remain reachable without auth
  const healthRes = await routeRequest(new Request('https://api.local/health'), env);
  assert.equal(healthRes.status, 200);
  const specRes = await routeRequest(new Request('https://api.local/openapi.json'), env);
  assert.equal(specRes.status, 200);

  // Missing secret -> 401
  const missing = await routeRequest(new Request('https://api.local/v1/product-hunt?limit=1'), env);
  assert.equal(missing.status, 401);

  // Wrong secret -> 401
  const wrong = await routeRequest(
    new Request('https://api.local/v1/product-hunt?limit=1', {
      headers: { 'X-RapidAPI-Proxy-Secret': 'wrong' },
    }),
    env
  );
  assert.equal(wrong.status, 401);

  // Valid headers pass auth (check parameter validation 400 to verify auth passed without upstream call)
  for (const headers of [
    { 'X-RapidAPI-Proxy-Secret': SECRET },
    { 'X-Zyla-Secret': SECRET },
    { Authorization: `Bearer ${SECRET}` },
  ]) {
    const res = await routeRequest(new Request('https://api.local/v1/google-ads', { headers }), env);
    assert.equal(res.status, 400, `Expected auth pass + 400 missing domain for ${JSON.stringify(headers)}`);
  }
});

test('OpenAPI 3.0.3 schema is valid and matches /openapi.json endpoint', async () => {
  const raw = await fs.readFile(new URL('../openapi.json', import.meta.url), 'utf8');
  const fileSpec = JSON.parse(raw);

  const res = await routeRequest(new Request('https://api.local/openapi.json'));
  assert.equal(res.status, 200);
  const servedSpec = await res.json();

  assert.deepEqual(servedSpec, fileSpec);
  assert.equal(fileSpec.openapi, '3.0.3');
  assert.ok(fileSpec.info?.title);
  assert.ok(fileSpec.info?.version);
  assert.ok(fileSpec.components?.securitySchemes?.RapidApiProxySecret);
  assert.ok(fileSpec.components?.securitySchemes?.ZylaSecret);
  assert.ok(fileSpec.components?.securitySchemes?.BearerAuth);

  const expectedPaths = [
    '/health',
    '/v1/google-ads',
    '/v1/product-hunt',
    '/v1/chrome-extensions',
    '/v1/youtube-transcript',
  ];
  for (const p of expectedPaths) {
    assert.ok(fileSpec.paths?.[p]?.get, `Missing GET spec for ${p}`);
    assert.ok(fileSpec.paths[p].get.responses?.['200'], `Missing 200 response for ${p}`);
  }
});

test('Node HTTP server exposes live endpoints and input validation', async (t) => {
  const server = await createNodeServer({ API_GATEWAY_SECRET: SECRET, PUBLIC_DEMO_MODE: 'false' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const authHeaders = { 'X-Zyla-Secret': SECRET };

  await t.test('GET /health returns ok and 4 endpoints', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.endpoints.includes('/v1/google-ads'));
    assert.ok(body.endpoints.includes('/v1/product-hunt'));
    assert.ok(body.endpoints.includes('/v1/chrome-extensions'));
    assert.ok(body.endpoints.includes('/v1/youtube-transcript'));
  });

  await t.test('GET /v1/youtube-transcript rejects invalid videoId with 400', async () => {
    const res = await fetch(`${baseUrl}/v1/youtube-transcript?videoId=bad`, { headers: authHeaders });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /Invalid YouTube/i);
  });

  await t.test('live GET /v1/google-ads?domain=shopify.com&limit=3', async () => {
    const res = await fetch(`${baseUrl}/v1/google-ads?domain=shopify.com&limit=3`, {
      headers: authHeaders,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.blocked, false);
    assert.ok(body.count >= 1, `Expected >= 1 Google Ads records, got ${JSON.stringify(body)}`);
    assert.ok(body.items[0].advertiserId);
    assert.ok(body.items[0].creativeId);
    assert.ok(body.items[0].transparencyUrl.startsWith('https://adstransparency.google.com/'));
  });

  await t.test('live GET /v1/product-hunt?limit=5', async () => {
    const res = await fetch(`${baseUrl}/v1/product-hunt?limit=5`, { headers: authHeaders });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.count >= 1, `Expected >= 1 Product Hunt items, got ${JSON.stringify(body)}`);
    assert.ok(body.items[0].name);
    assert.ok(body.items[0].url.startsWith('https://'));
  });

  await t.test('live GET /v1/chrome-extensions?q=scraper&limit=2', async () => {
    const res = await fetch(`${baseUrl}/v1/chrome-extensions?q=scraper&limit=2`, {
      headers: authHeaders,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.count >= 1, `Expected >= 1 Chrome extensions, got ${JSON.stringify(body)}`);
    assert.match(body.items[0].extensionId, /^[a-p]{32}$/);
    assert.ok(body.items[0].name);
  });
});
