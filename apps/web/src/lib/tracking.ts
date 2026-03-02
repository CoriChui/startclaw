export const GA4_ID = 'G-CMBEFV9ZW3';
export const GOOGLE_ADS_ID = 'AW-17984095556';
export const META_PIXEL_ID = '1644404593234503';

// Google Ads conversion labels — replace TODO placeholders after creating conversions in Google Ads UI
export const CONVERSION_LABELS = {
  SIGNUP: `${GOOGLE_ADS_ID}/TODO_SIGNUP_LABEL`,
  PURCHASE: `${GOOGLE_ADS_ID}/qZa_CIjq9oAcEMSKvv9C`,
  BEGIN_CHECKOUT: `${GOOGLE_ADS_ID}/TODO_CHECKOUT_LABEL`,
} as const;

/** Fire GA4 page_view + Meta Pixel PageView on SPA route changes. */
export function trackPageView(url: string): void {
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
export function identifyUser(email: string, userId: string): void {
  // Meta Pixel — Advanced Matching: re-init with user data for better Pixel-side matching
  if (typeof fbq === 'function') {
    fbq('init', META_PIXEL_ID, { em: email });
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
  if (typeof gtag === 'function') {
    gtag('config', GA4_ID, { user_id: undefined });
  }
}
