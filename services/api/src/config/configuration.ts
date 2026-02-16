export interface AppConfig {
  port: number;
  nodeEnv: string;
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
  };
  encryptionKey: string;
  telegramWebhookBaseUrl: string;
  openclaw: {
    botImage: string;
  };
}

export const configuration = (): AppConfig => ({
  port: parseInt(process.env.PORT ?? '3000', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',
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
  },
  encryptionKey: process.env.ENCRYPTION_KEY ?? '',
  telegramWebhookBaseUrl: process.env.TELEGRAM_WEBHOOK_BASE_URL ?? '',
  openclaw: {
    botImage: process.env.OPENCLAW_BOT_IMAGE ?? 'openclaw-bot:latest',
  },
});
