# Deploy Zyla API Hub & RapidAPI 4-Scraper Growth Gateway

## 1. Deploy Backend to Cloudflare Workers (Free Tier: 100,000 req/day)

```bash
cd /Users/huydeptrai/.gemini/antigravity/scratch/zyla-rapidapi-growth-gateway
npx wrangler login
npx wrangler secret put API_GATEWAY_SECRET
npx wrangler deploy
```

Note your deployed Worker URL (for example: `https://zyla-rapidapi-growth-gateway.<subdomain>.workers.dev`).

## 2. Import OpenAPI Spec (`openapi.json`)

You can either upload `openapi.json` directly or import from the raw GitHub URL:

```text
https://raw.githubusercontent.com/alexgootvn4-0605/zyla-rapidapi-growth-gateway/main/openapi.json
```

### Option A: Zyla API Hub (80% Rev-Share, PayPal to Vietnam)
1. Sign in to Zyla API Hub Provider Dashboard.
2. **Create API** -> **Import OpenAPI 3.0.3** -> paste raw GitHub `openapi.json` URL or upload `openapi.json`.
3. Set Base URL to your deployed Worker URL (`https://zyla-rapidapi-growth-gateway.<subdomain>.workers.dev`).
4. In **Gateway Security / Custom Headers**, pass `X-Zyla-Secret: <API_GATEWAY_SECRET>` (matching your `wrangler secret`).
5. Configure Pricing Plans:
   - **Free**: `$0/month` — `100 req/month`
   - **Pro**: `$19/month` — `10,000 req/month`
   - **Ultra**: `$49/month` — `50,000 req/month`
6. Set Payout Method to **PayPal** -> `alexgootvn@gmail.com`.

### Option B: RapidAPI Studio (Zero 5-Item Cap)
1. Open `https://rapidapi.com/studio` (login with `alexgootvn4@gmail.com`).
2. **Add New API** -> **Import OpenAPI Spec** -> upload `openapi.json` (or import via raw GitHub URL).
3. Set Base URL to `https://zyla-rapidapi-growth-gateway.<subdomain>.workers.dev`.
4. Copy RapidAPI's `X-RapidAPI-Proxy-Secret` into `npx wrangler secret put API_GATEWAY_SECRET` (or configure `X-Zyla-Secret` / `Authorization: Bearer` if sharing one gateway secret across hubs).
5. Configure Monetization Plans:
   - **Basic (Free)**: `$0/month` — `100 req/month`
   - **Pro**: `$19/month` — `10,000 req/month` (`$0.002` overage)
   - **Ultra**: `$49/month` — `50,000 req/month` (`$0.001` overage)
6. Under **Finance / Payout Settings**, select **PayPal** -> `alexgootvn@gmail.com`.
