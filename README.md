# Zyla & RapidAPI 4-Scraper Growth Gateway

Zero-dependency, zero-proxy Edge & Node API Gateway exposing 4 high-demand growth & market intelligence scrapers on **Cloudflare Workers** (`export default { fetch }`) and **Node.js `node:http`**:

| Endpoint | Upstream Source | Parameters |
|---|---|---|
| `GET /health` | Gateway health & route list | — |
| `GET /openapi.json` | OpenAPI 3.0.3 spec | — |
| `GET /v1/google-ads` | Google Ads Transparency Center RPC (`SearchSuggestions` / `SearchCreatives`) | `domain` (required), `region`, `format`, `limit` |
| `GET /v1/product-hunt` | Product Hunt Atom Feed + Hunted.space daily leaderboard | `mode`, `topic`, `q`, `min_votes`, `limit` |
| `GET /v1/chrome-extensions` | Chrome Web Store search & detail SSR payloads (`AF_initDataCallback`) | `q` (required), `min_rating`, `min_users`, `limit` |
| `GET /v1/youtube-transcript` | YouTube Watch/Embed + Innertube Player + Caption Tracks (`json3` / XML) | `videoId` (required), `lang`, `timestamps` |

## Authentication

When `API_GATEWAY_SECRET` is configured (and `PUBLIC_DEMO_MODE !== "true"`), `/v1/*` endpoints require a matching secret in any of:
- `X-RapidAPI-Proxy-Secret: <secret>`
- `X-Zyla-Secret: <secret>`
- `Authorization: Bearer <secret>`

`/health` and `/openapi.json` remain unauthenticated for marketplace health checks and OpenAPI imports.

## Local Run & Testing

```bash
npm test      # runs node --test test/api.test.mjs
npm run dev   # starts local node:http server on http://127.0.0.1:8787
```

## Deploy

See [`DEPLOY_ZYLA_RAPIDAPI.md`](./DEPLOY_ZYLA_RAPIDAPI.md) for Cloudflare Workers deployment and 1-click OpenAPI import into Zyla API Hub & RapidAPI Studio.
