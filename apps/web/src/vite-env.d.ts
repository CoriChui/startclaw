/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  readonly VITE_GOOGLE_CLIENT_ID: string;
  readonly VITE_STRIPE_PRO_PRICE_ID: string;
  readonly VITE_STRIPE_ENTERPRISE_PRICE_ID: string;
  readonly VITE_CRISP_WEBSITE_ID: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Meta Pixel (loaded in index.html)
declare function fbq(
  action: string,
  event: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string },
): void;
