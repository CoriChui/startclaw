import { ApiEnvSchema } from '@startclaw/shared';
import type { ApiEnv } from '@startclaw/shared';

/** Parse and validate env vars. Called inside the factory (after ConfigModule loads .env). */
function parseEnv(): ApiEnv {
  const parsed = ApiEnvSchema.safeParse(process.env);

  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    console.error(`\n❌ Invalid environment variables:\n${missing}\n`);
    process.exit(1);
  }

  return parsed.data;
}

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
    topup5PriceId: string;
    topup10PriceId: string;
    topup20PriceId: string;
  };
  frontendUrl: string;
  encryptionKey: string;
  telegramWebhookBaseUrl: string;
  zeroclaw: {
    botImage: string;
    dataDir: string;
    braveApiKey: string;
    capsolverApiKey: string;
    brightDataApiKey: string;
    residentialProxyUrl: string;
    jinaApiKey: string;
    composioApiKey: string;
    openrouterApiKey: string;
    anthropicApiKey: string;
    moonshotApiKey: string;
    minimaxApiKey: string;
    openaiApiKey: string;
    googleAiApiKey: string;
    playwrightSidecarToken: string;
    playwrightSidecarUrl: string;
    groqApiKey: string;
  };
  playground: {
    enabled: boolean;
  };
  adminBot: {
    token: string;
    chatIds: string;
  };
  whatsapp: {
    appId: string;
    appSecret: string;
    configId: string;
  };
  meta: {
    pixelId: string;
    accessToken: string;
    testEventCode: string;
  };
  vibefollow: {
    apiKey: string;
    baseUrl: string;
  };
  ga4: {
    measurementId: string;
    apiSecret: string;
  };
  resend: {
    apiKey: string;
    fromEmail: string;
  };
  githubToken: string;
  redisUrl: string;
  sharedBotToken: string;
  sharedBotUsername: string;
  sharedBotCallbackSecret: string;
  googleAds: {
    customerId: string;
    conversionActionId: string;
    developerToken: string;
    refreshToken: string;
    clientId: string;
    clientSecret: string;
  };
}

export const configuration = (): AppConfig => {
  const env = parseEnv();
  return {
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
      topup5PriceId: env.STRIPE_TOPUP_5_PRICE_ID ?? '',
      topup10PriceId: env.STRIPE_TOPUP_10_PRICE_ID ?? '',
      topup20PriceId: env.STRIPE_TOPUP_20_PRICE_ID ?? '',
    },
    frontendUrl: env.FRONTEND_URL,
    encryptionKey: env.ENCRYPTION_KEY,
    telegramWebhookBaseUrl: env.TELEGRAM_WEBHOOK_BASE_URL ?? '',
    zeroclaw: {
      botImage: env.ZEROCLAW_BOT_IMAGE,
      dataDir: env.ZEROCLAW_DATA_DIR,
      braveApiKey: env.BRAVE_API_KEY ?? '',
      capsolverApiKey: env.CAPSOLVER_API_KEY ?? '',
      brightDataApiKey: env.BRIGHT_DATA_API_KEY ?? '',
      residentialProxyUrl: env.RESIDENTIAL_PROXY_URL ?? '',
      jinaApiKey: env.JINA_API_KEY ?? '',
      composioApiKey: env.COMPOSIO_API_KEY ?? '',
      openrouterApiKey: env.OPENROUTER_API_KEY ?? '',
      anthropicApiKey: env.ANTHROPIC_API_KEY ?? '',
      moonshotApiKey: env.MOONSHOT_API_KEY ?? '',
      minimaxApiKey: env.MINIMAX_API_KEY ?? '',
      openaiApiKey: env.OPENAI_API_KEY ?? '',
      googleAiApiKey: env.GOOGLE_AI_API_KEY ?? '',
      playwrightSidecarToken: env.PLAYWRIGHT_SIDECAR_TOKEN ?? '',
      playwrightSidecarUrl: env.PLAYWRIGHT_SIDECAR_URL ?? 'http://playwright:3100',
      groqApiKey: env.GROQ_API_KEY ?? '',
    },
    whatsapp: {
      appId: env.WHATSAPP_APP_ID ?? '',
      appSecret: env.WHATSAPP_APP_SECRET ?? '',
      configId: env.WHATSAPP_CONFIG_ID ?? '',
    },
    playground: {
      enabled: env.PLAYGROUND_ENABLED === 'true',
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
    vibefollow: {
      apiKey: env.VIBEFOLLOW_API_KEY ?? '',
      baseUrl: env.VIBEFOLLOW_BASE_URL,
    },
    ga4: {
      measurementId: env.GA4_MEASUREMENT_ID ?? '',
      apiSecret: env.GA4_API_SECRET ?? '',
    },
    resend: {
      apiKey: env.RESEND_API_KEY ?? '',
      fromEmail: env.RESEND_FROM_EMAIL ?? 'noreply@startclaw.ai',
    },
    githubToken: env.GITHUB_TOKEN ?? '',
    redisUrl: process.env.REDIS_URL || 'redis://localhost:6399',
    sharedBotToken: process.env.SHARED_BOT_TOKEN || '',
    sharedBotUsername: process.env.SHARED_BOT_USERNAME || '',
    sharedBotCallbackSecret: process.env.SHARED_BOT_CALLBACK_SECRET || '',
    googleAds: {
      customerId: env.GOOGLE_ADS_CUSTOMER_ID ?? '',
      conversionActionId: env.GOOGLE_ADS_CONVERSION_ACTION_ID ?? '',
      developerToken: env.GOOGLE_ADS_DEVELOPER_TOKEN ?? '',
      refreshToken: env.GOOGLE_ADS_REFRESH_TOKEN ?? '',
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    },
  };
};
