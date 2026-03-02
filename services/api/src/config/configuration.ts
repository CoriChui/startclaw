import { ApiEnvSchema } from '@startclaw/shared';

const parsed = ApiEnvSchema.safeParse(process.env);

if (!parsed.success) {
  const missing = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`\n❌ Invalid environment variables:\n${missing}\n`);
  process.exit(1);
}

const env = parsed.data;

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
  adminBot: {
    token: string;
    chatIds: string;
  };
  meta: {
    pixelId: string;
    accessToken: string;
    testEventCode: string;
  };
  ga4: {
    measurementId: string;
    apiSecret: string;
  };
  googleAds: {
    customerId: string;
    conversionActionId: string;
    developerToken: string;
    refreshToken: string;
    clientId: string;
    clientSecret: string;
  };
}

export const configuration = (): AppConfig => ({
  port: env.PORT,
  nodeEnv: env.NODE_ENV,
  logLevel: env.LOG_LEVEL,
  database: {
    url: env.DATABASE_URL,
  },
  jwt: {
    secret: env.JWT_SECRET,
    expiry: env.JWT_EXPIRY,
  },
  google: {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
  },
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    proPriceId: env.STRIPE_PRO_PRICE_ID,
    enterprisePriceId: env.STRIPE_ENTERPRISE_PRICE_ID ?? '',
    topup5PriceId: env.STRIPE_TOPUP_5_PRICE_ID ?? '',
    topup10PriceId: env.STRIPE_TOPUP_10_PRICE_ID ?? '',
    topup20PriceId: env.STRIPE_TOPUP_20_PRICE_ID ?? '',
  },
  frontendUrl: env.FRONTEND_URL,
  encryptionKey: env.ENCRYPTION_KEY,
  telegramWebhookBaseUrl: env.TELEGRAM_WEBHOOK_BASE_URL ?? '',
  aiKeys: {
    openai: env.OPENAI_API_KEY ?? '',
    anthropic: env.ANTHROPIC_API_KEY ?? '',
    google: env.GOOGLE_AI_API_KEY ?? '',
  },
  openclaw: {
    botImage: env.OPENCLAW_BOT_IMAGE,
    dataDir: env.OPENCLAW_DATA_DIR,
    braveApiKey: env.BRAVE_API_KEY ?? '',
  },
  adminBot: {
    token: env.ADMIN_BOT_TOKEN ?? '',
    chatIds: env.ADMIN_BOT_CHAT_IDS ?? '',
  },
  meta: {
    pixelId: env.META_PIXEL_ID ?? '',
    accessToken: env.META_ACCESS_TOKEN ?? '',
    testEventCode: env.META_TEST_EVENT_CODE ?? '',
  },
  ga4: {
    measurementId: env.GA4_MEASUREMENT_ID ?? '',
    apiSecret: env.GA4_API_SECRET ?? '',
  },
  googleAds: {
    customerId: env.GOOGLE_ADS_CUSTOMER_ID ?? '',
    conversionActionId: env.GOOGLE_ADS_CONVERSION_ACTION_ID ?? '',
    developerToken: env.GOOGLE_ADS_DEVELOPER_TOKEN ?? '',
    refreshToken: env.GOOGLE_ADS_REFRESH_TOKEN ?? '',
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
  },
});
