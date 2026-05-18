import { z } from 'zod';

// ── API service environment ─────────────────────────────────────────
export const ApiEnvSchema = z.object({
  // Database
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  // Auth
  JWT_SECRET: z.string().min(1, 'JWT_SECRET is required'),
  JWT_EXPIRY: z.string().default('7d'),
  GOOGLE_CLIENT_ID: z.string().min(1, 'GOOGLE_CLIENT_ID is required'),
  GOOGLE_CLIENT_SECRET: z.string().min(1, 'GOOGLE_CLIENT_SECRET is required'),

  // Stripe
  STRIPE_SECRET_KEY: z.string().min(1, 'STRIPE_SECRET_KEY is required'),
  STRIPE_WEBHOOK_SECRET: z.string().min(1, 'STRIPE_WEBHOOK_SECRET is required'),
  STRIPE_PRO_PRICE_ID: z.string().min(1, 'STRIPE_PRO_PRICE_ID is required'),
  STRIPE_ENTERPRISE_PRICE_ID: z.string().optional(),
  STRIPE_TOPUP_5_PRICE_ID: z.string().optional(),
  STRIPE_TOPUP_10_PRICE_ID: z.string().optional(),
  STRIPE_TOPUP_20_PRICE_ID: z.string().optional(),

  // AI Provider API Keys
  OPENROUTER_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  MOONSHOT_API_KEY: z.string().optional(),
  MINIMAX_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  GOOGLE_AI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  PLAYGROUND_ENABLED: z.string().optional(),

  // Encryption
  ENCRYPTION_KEY: z.string().min(1, 'ENCRYPTION_KEY is required'),

  // Telegram
  TELEGRAM_WEBHOOK_BASE_URL: z.string().optional(),

  // ZeroClaw Bot
  ZEROCLAW_BOT_IMAGE: z.string().default('ghcr.io/zeroclaw-labs/zeroclaw:main'),
  ZEROCLAW_DATA_DIR: z.string().default('/var/lib/startclaw/bots'),

  // Composio (optional)
  COMPOSIO_API_KEY: z.string().optional(),

  // Brave Search (optional)
  BRAVE_API_KEY: z.string().optional(),

  // CAPTCHA Solving (optional — legacy, replaced by Bright Data)
  CAPSOLVER_API_KEY: z.string().optional(),

  // Bright Data (optional — anti-bot fallback)
  BRIGHT_DATA_API_KEY: z.string().optional(),
  BRIGHT_DATA_SCRAPER_KEY: z.string().optional(),

  // Residential Proxy (optional — legacy, replaced by Bright Data)
  RESIDENTIAL_PROXY_URL: z.string().optional(),

  // Jina Reader (optional — markdown extraction fallback)
  JINA_API_KEY: z.string().optional(),

  // Playwright Sidecar (optional — shared browser automation)
  PLAYWRIGHT_SIDECAR_TOKEN: z.string().optional(),
  PLAYWRIGHT_SIDECAR_URL: z.string().optional(),

  // Admin Bot (optional)
  ADMIN_BOT_TOKEN: z.string().optional(),
  ADMIN_BOT_CHAT_IDS: z.string().optional(),

  // Meta Conversions API (optional)
  META_PIXEL_ID: z.string().optional(),
  META_ACCESS_TOKEN: z.string().optional(),
  META_TEST_EVENT_CODE: z.string().optional(),

  // Vibefollow lifecycle email integration (optional)
  // Without these the SDK service no-ops; with them, signup + subscription
  // events feed the Vibefollow autopilot at https://app.vibefollow.com.
  VIBEFOLLOW_API_KEY: z.string().optional(),
  VIBEFOLLOW_BASE_URL: z.string().default('https://api.vibefollow.com'),

  // GA4 Measurement Protocol (optional — server-side events)
  GA4_MEASUREMENT_ID: z.string().optional(),
  GA4_API_SECRET: z.string().optional(),

  // WhatsApp Embedded Signup (optional — Cloud API onboarding)
  WHATSAPP_APP_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_CONFIG_ID: z.string().optional(),

  // GitHub (optional — authenticated API for skills catalog)
  GITHUB_TOKEN: z.string().optional(),

  // Redis (optional — shared bot pairing, rate limiting)
  REDIS_URL: z.string().optional(),

  // Shared Bot (optional — single shared Telegram bot for pairing)
  SHARED_BOT_TOKEN: z.string().optional(),
  SHARED_BOT_USERNAME: z.string().optional(),
  SHARED_BOT_CALLBACK_SECRET: z.string().optional(),

  // Google Ads Conversions API (optional — server-side offline conversions)
  GOOGLE_ADS_CUSTOMER_ID: z.string().optional(),
  GOOGLE_ADS_CONVERSION_ACTION_ID: z.string().optional(),
  GOOGLE_ADS_DEVELOPER_TOKEN: z.string().optional(),
  GOOGLE_ADS_REFRESH_TOKEN: z.string().optional(),

  // Resend (optional — password reset emails)
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().optional(),

  // Server
  PORT: z
    .string()
    .default('3000')
    .transform((val) => parseInt(val, 10)),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  FRONTEND_URL: z.string().default('http://localhost:3001'),
  LOG_LEVEL: z.enum(['verbose', 'debug', 'log', 'warn', 'error']).default('log'),
});

export type ApiEnv = z.infer<typeof ApiEnvSchema>;

// ── Web app environment (VITE_ prefixed) ────────────────────────────
export const WebEnvSchema = z.object({
  VITE_API_URL: z.string().default('http://localhost:3000/api'),
  VITE_GOOGLE_CLIENT_ID: z.string().min(1, 'VITE_GOOGLE_CLIENT_ID is required'),
  VITE_STRIPE_PRO_PRICE_ID: z.string().min(1, 'VITE_STRIPE_PRO_PRICE_ID is required'),
  VITE_STRIPE_ENTERPRISE_PRICE_ID: z.string().optional(),
  VITE_CRISP_WEBSITE_ID: z.string().optional(),
  VITE_WHATSAPP_APP_ID: z.string().optional(),
  VITE_WHATSAPP_CONFIG_ID: z.string().optional(),
});

export type WebEnv = z.infer<typeof WebEnvSchema>;

// ── Docker Compose / root environment ───────────────────────────────
export const RootEnvSchema = z.object({
  POSTGRES_PASSWORD: z.string().min(1, 'POSTGRES_PASSWORD is required'),
});

export type RootEnv = z.infer<typeof RootEnvSchema>;

// ── Backwards compat: union schema (deprecated, use specific schemas) ──
/** @deprecated Use ApiEnvSchema, WebEnvSchema, or RootEnvSchema instead */
export const EnvSchema = ApiEnvSchema;
/** @deprecated Use ApiEnv, WebEnv, or RootEnv instead */
export type Env = ApiEnv;
