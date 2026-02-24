export interface AppConfig {
  port: number;
  nodeEnv: string;
  logLevel: string;
  database: {
    url: string;
  };
  jwt: {
    secret: string;
    expiry: string;
  };
  google: {
    clientId: string;
    clientSecret: string;
  };
  stripe: {
    secretKey: string;
    webhookSecret: string;
    proPriceId: string;
    enterprisePriceId: string;
    topup5PriceId: string;
    topup10PriceId: string;
    topup20PriceId: string;
  };
  frontendUrl: string;
  encryptionKey: string;
  telegramWebhookBaseUrl: string;
  aiKeys: {
    openai: string;
    anthropic: string;
    google: string;
  };
  openclaw: {
    botImage: string;
    dataDir: string;
    braveApiKey: string;
  };
}

export const configuration = (): AppConfig => ({
  port: parseInt(process.env.PORT ?? '3000', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  logLevel: process.env.LOG_LEVEL ?? 'log',
  database: {
    url: process.env.DATABASE_URL ?? '',
  },
  jwt: {
    secret: process.env.JWT_SECRET ?? '',
    expiry: process.env.JWT_EXPIRY ?? '7d',
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
  },
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY ?? '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? '',
    proPriceId: process.env.STRIPE_PRO_PRICE_ID ?? '',
    enterprisePriceId: process.env.STRIPE_ENTERPRISE_PRICE_ID ?? '',
    topup5PriceId: process.env.STRIPE_TOPUP_5_PRICE_ID ?? '',
    topup10PriceId: process.env.STRIPE_TOPUP_10_PRICE_ID ?? '',
    topup20PriceId: process.env.STRIPE_TOPUP_20_PRICE_ID ?? '',
  },
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:3001',
  encryptionKey: process.env.ENCRYPTION_KEY ?? '',
  telegramWebhookBaseUrl: process.env.TELEGRAM_WEBHOOK_BASE_URL ?? '',
  aiKeys: {
    openai: process.env.OPENAI_API_KEY ?? '',
    anthropic: process.env.ANTHROPIC_API_KEY ?? '',
    google: process.env.GOOGLE_AI_API_KEY ?? '',
  },
  openclaw: {
    botImage: process.env.OPENCLAW_BOT_IMAGE ?? 'openclaw-bot:latest',
    dataDir: process.env.OPENCLAW_DATA_DIR ?? '/var/lib/startclaw/bots',
    braveApiKey: process.env.BRAVE_API_KEY ?? '',
  },
});
