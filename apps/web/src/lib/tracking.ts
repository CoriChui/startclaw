const analyticsEnabled = import.meta.env.VITE_ANALYTICS_ENABLED !== 'false';

export const GA4_ID = 'G-CMBEFV9ZW3';
export const GOOGLE_ADS_ID = 'AW-17984095556';
export const META_PIXEL_ID = '1644404593234503';

export const CONVERSION_LABELS = {
  SIGNUP: `${GOOGLE_ADS_ID}/JwXdCP2E2oEcEMSKvv9C`,
  PURCHASE: `${GOOGLE_ADS_ID}/qZa_CIjq9oAcEMSKvv9C`,
  BEGIN_CHECKOUT: `${GOOGLE_ADS_ID}/3PYsCICF2oEcEMSKvv9C`,
} as const;

/** Fire GA4 page_view + Meta Pixel PageView on SPA route changes. */
export function trackPageView(url: string): void {
  if (!analyticsEnabled) return;
  if (typeof gtag === 'function') {
    gtag('config', GA4_ID, { page_path: url });
  }
  if (typeof fbq === 'function') {
    fbq('track', 'PageView');
  }
}

/**
 * Set user identity for Meta Pixel (Advanced Matching) and Google (Enhanced Conversions + GA4 user_id).
 * Call after successful login or signup.
 */
export function identifyUser(email: string, userId: string, name?: string | null): void {
  if (!analyticsEnabled) return;
  // Meta Pixel — Advanced Matching: re-init with user data for better Pixel-side matching
  if (typeof fbq === 'function') {
    const nameParts = name?.trim().split(/\s+/) ?? [];
    const userData: Record<string, string> = {
      em: email,
      external_id: userId,
    };
    if (nameParts[0]) userData.fn = nameParts[0];
    if (nameParts.length > 1) userData.ln = nameParts.slice(1).join(' ');
    fbq('init', META_PIXEL_ID, userData);
  }

  // Google Ads — Enhanced Conversions: set user_data so conversion events include hashed email
  if (typeof gtag === 'function') {
    gtag('set', 'user_data', { email });
  }

  // GA4 — cross-device attribution via user_id
  if (typeof gtag === 'function') {
    gtag('config', GA4_ID, { user_id: userId });
  }
}

/** Clear tracking identity on logout. */
export function clearUserData(): void {
  if (!analyticsEnabled) return;
  if (typeof gtag === 'function') {
    gtag('config', GA4_ID, { user_id: undefined });
  }
}
