export const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'Zyla & RapidAPI Growth Intelligence Gateway',
    version: '1.0.0',
    description:
      'Zero-proxy edge intelligence API exposing 4 high-demand growth & market research endpoints: Google Ads Transparency creatives, Product Hunt daily launches & leaderboard, Chrome Web Store extension analytics, and YouTube video transcripts.',
    contact: {
      name: 'API Support',
      email: 'alexgootvn4@gmail.com',
    },
  },
  servers: [
    {
      url: 'https://zyla-rapidapi-growth-gateway.alexgootvn4.workers.dev',
      description: 'Cloudflare Workers Production Edge',
    },
    {
      url: 'http://127.0.0.1:8787',
      description: 'Local Node Development Server',
    },
  ],
  components: {
    securitySchemes: {
      RapidApiProxySecret: {
        type: 'apiKey',
        in: 'header',
        name: 'X-RapidAPI-Proxy-Secret',
      },
      ZylaSecret: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Zyla-Secret',
      },
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        operationId: 'getHealth',
        summary: 'Gateway health check',
        description: 'Returns service status and available endpoint paths.',
        responses: {
          '200': {
            description: 'Service is healthy',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    service: { type: 'string' },
                    status: { type: 'string' },
                    endpoints: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/v1/google-ads': {
      get: {
        operationId: 'getGoogleAdsCreatives',
        summary: 'Scrape Google Ads Transparency Center creatives',
        description:
          'Queries Google Ads Transparency Center RPC endpoints for active and historical ad creatives by advertiser domain, brand name, or AR advertiser ID.',
        security: [{ RapidApiProxySecret: [] }, { ZylaSecret: [] }, { BearerAuth: [] }],
        parameters: [
          {
            name: 'domain',
            in: 'query',
            required: true,
            description: 'Target advertiser domain, brand name, or AR advertiser ID (e.g. shopify.com).',
            schema: { type: 'string', example: 'shopify.com' },
          },
          {
            name: 'region',
            in: 'query',
            required: false,
            description: 'ISO country code (e.g. US, GB, DE) or "anywhere". Defaults to US.',
            schema: { type: 'string', default: 'US' },
          },
          {
            name: 'format',
            in: 'query',
            required: false,
            description: 'Ad creative format filter.',
            schema: { type: 'string', enum: ['ALL', 'TEXT', 'IMAGE', 'VIDEO'], default: 'ALL' },
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            description: 'Maximum number of ad creatives to return (1-50).',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
          },
        ],
        responses: {
          '200': {
            description: 'Google Ads creatives fetched successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    query: { type: 'string' },
                    region: { type: 'string' },
                    format: { type: 'string' },
                    count: { type: 'integer' },
                    blocked: { type: 'boolean' },
                    items: { type: 'array', items: { type: 'object' } },
                    failures: { type: 'array', items: { type: 'object' } },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid or missing domain parameter',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '401': {
            description: 'Unauthorized request',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '502': {
            description: 'Upstream error',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/v1/product-hunt': {
      get: {
        operationId: 'getProductHuntLaunches',
        summary: 'Fetch Product Hunt daily launches and leaderboard',
        description:
          'Aggregates live Product Hunt daily leaderboard launches (votes, comments, topics) and official Atom feed entries with optional filtering.',
        security: [{ RapidApiProxySecret: [] }, { ZylaSecret: [] }, { BearerAuth: [] }],
        parameters: [
          {
            name: 'mode',
            in: 'query',
            required: false,
            description: 'Source mode: daily_launches (merged), leaderboard, or feed.',
            schema: { type: 'string', enum: ['daily_launches', 'leaderboard', 'feed'], default: 'daily_launches' },
          },
          {
            name: 'topic',
            in: 'query',
            required: false,
            description: 'Optional Product Hunt topic/category filter (e.g. artificial-intelligence).',
            schema: { type: 'string' },
          },
          {
            name: 'q',
            in: 'query',
            required: false,
            description: 'Optional keyword filter across product name, tagline, topics, and makers.',
            schema: { type: 'string' },
          },
          {
            name: 'min_votes',
            in: 'query',
            required: false,
            description: 'Minimum vote count threshold.',
            schema: { type: 'integer', minimum: 0, default: 0 },
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            description: 'Maximum number of products to return (1-100).',
            schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          },
        ],
        responses: {
          '200': {
            description: 'Product Hunt launches fetched successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    mode: { type: 'string' },
                    count: { type: 'integer' },
                    items: { type: 'array', items: { type: 'object' } },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Unauthorized request',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '502': {
            description: 'Upstream error',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/v1/chrome-extensions': {
      get: {
        operationId: 'getChromeExtensions',
        summary: 'Search and inspect Chrome Web Store extensions',
        description:
          'Searches Chrome Web Store extensions by keyword or resolves a 32-character extension ID, returning ratings, user counts, developer metadata, and privacy URLs.',
        security: [{ RapidApiProxySecret: [] }, { ZylaSecret: [] }, { BearerAuth: [] }],
        parameters: [
          {
            name: 'q',
            in: 'query',
            required: true,
            description: 'Search query (e.g. ai agent, scraper) or 32-char extension ID.',
            schema: { type: 'string', example: 'scraper' },
          },
          {
            name: 'min_rating',
            in: 'query',
            required: false,
            description: 'Minimum average rating (0-5).',
            schema: { type: 'number', minimum: 0, maximum: 5, default: 0 },
          },
          {
            name: 'min_users',
            in: 'query',
            required: false,
            description: 'Minimum active user count.',
            schema: { type: 'integer', minimum: 0, default: 0 },
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            description: 'Maximum number of extensions to return (1-25).',
            schema: { type: 'integer', minimum: 1, maximum: 25, default: 10 },
          },
        ],
        responses: {
          '200': {
            description: 'Chrome Web Store extensions fetched successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    query: { type: 'string' },
                    count: { type: 'integer' },
                    items: { type: 'array', items: { type: 'object' } },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Missing q or id parameter',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '401': {
            description: 'Unauthorized request',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '502': {
            description: 'Upstream error',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
    '/v1/youtube-transcript': {
      get: {
        operationId: 'getYoutubeTranscript',
        summary: 'Extract YouTube video transcript and metadata',
        description:
          'Extracts full text transcript, timestamped caption segments, available caption languages, and video metadata for a YouTube video ID or URL.',
        security: [{ RapidApiProxySecret: [] }, { ZylaSecret: [] }, { BearerAuth: [] }],
        parameters: [
          {
            name: 'videoId',
            in: 'query',
            required: true,
            description: '11-character YouTube video ID or full YouTube URL (e.g. UF8uR6Z6KLc).',
            schema: { type: 'string', example: 'UF8uR6Z6KLc' },
          },
          {
            name: 'lang',
            in: 'query',
            required: false,
            description: 'Comma-separated preferred language codes (e.g. en,vi). Defaults to en,vi.',
            schema: { type: 'string', default: 'en,vi' },
          },
          {
            name: 'timestamps',
            in: 'query',
            required: false,
            description: 'Include timestamped segments array in response.',
            schema: { type: 'boolean', default: true },
          },
        ],
        responses: {
          '200': {
            description: 'YouTube transcript extracted successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    videoId: { type: 'string' },
                    url: { type: 'string' },
                    title: { type: 'string' },
                    channelName: { type: 'string' },
                    languageCode: { type: 'string' },
                    wordCount: { type: 'integer' },
                    transcriptText: { type: 'string' },
                    segments: { type: 'array', items: { type: 'object' } },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Missing or invalid videoId parameter',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '401': {
            description: 'Unauthorized request',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
          '502': {
            description: 'Upstream or caption extraction error',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
          },
        },
      },
    },
  },
};
