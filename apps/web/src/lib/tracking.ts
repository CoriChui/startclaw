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
    // Push page_view event to dataLayer — GTM handles GA4 config
    gtag('event', 'page_view', { send_to: GA4_ID, page_path: url });
  }
  if (typeof fbq === 'function') {
    fbq('track', 'PageView');
  }
}

/**
 * Set user identity for Meta Pixel (Advanced Matching) and Google (Enhanced Conversions + GA4 user_id).
 * Call after successful login or signup.
 */
const USER_EMAIL_KEY = 'startclaw_user_email';

export function identifyUser(email: string, userId: string, name?: string | null): void {
  if (!analyticsEnabled) return;

  // Persist email so trackCheckoutReturn can set user_data before the conversion event
  // (Enhanced Conversions needs user_data set before the conversion fires)
  try {
    localStorage.setItem(USER_EMAIL_KEY, email);
  } catch {
    // localStorage unavailable
  }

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

  // GA4 — cross-device attribution via user_id (set, not config — avoids duplicate tag)
  if (typeof gtag === 'function') {
    gtag('set', { user_id: userId });
  }
}

/* ─── Onboarding funnel tracking ─── */

/** Step names for the deploy/onboarding funnel. */
export const ONBOARDING_STEPS = ['platform_and_name', 'connect_token', 'instructions'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/**
 * Fire a GA4 event when the user views, completes, or abandons an onboarding step.
 * Also fires a Meta Pixel custom event for funnel analysis.
 */
export function trackOnboardingFunnel(
  action: 'step_viewed' | 'step_completed' | 'step_abandoned',
  stepIndex: number,
  metadata?: Record<string, string | number | boolean>,
): void {
  if (!analyticsEnabled) return;

  const stepName = ONBOARDING_STEPS[stepIndex] ?? `step_${stepIndex}`;
  const params = {
    send_to: GA4_ID,
    step_index: stepIndex,
    step_name: stepName,
    ...metadata,
  };

  if (typeof gtag === 'function') {
    gtag('event', `onboarding_${action}`, params);
  }

  if (typeof fbq === 'function') {
    fbq('trackCustom', `Onboarding_${action}`, {
      step_index: stepIndex,
      step_name: stepName,
      ...metadata,
    });
  }
}

/** Clear tracking identity on logout. */
export function clearUserData(): void {
  if (!analyticsEnabled) return;
  if (typeof gtag === 'function') {
    gtag('set', { user_id: undefined });
  }
  try {
    localStorage.removeItem(USER_EMAIL_KEY);
  } catch {
    // localStorage unavailable
  }
}

/**
 * Fire purchase/subscribe conversion events from Stripe checkout return URL.
 * Must run before auth guard can redirect and discard query params.
 * Stores checkout params in sessionStorage so dashboard.tsx can handle non-tracking
 * logic (query invalidation, param cleanup) after authentication.
 */
export function trackCheckoutReturn(): void {
  if (!analyticsEnabled) return;

  const params = new URLSearchParams(window.location.search);
  const checkout = params.get('checkout');
  if (!checkout) return;

  // Restore user_data for Enhanced Conversions before firing the conversion event.
  // identifyUser() persists the email in localStorage; we read it here so Google Ads
  // can match the conversion via hashed email even when gclid is lost after Stripe redirect.
  try {
    const email = localStorage.getItem(USER_EMAIL_KEY);
    if (email && typeof gtag === 'function') {
      gtag('set', 'user_data', { email });
    }
  } catch {
    // localStorage unavailable
  }

  const sessionId = params.get('session_id') ?? '';
  const amount = parseFloat(params.get('amount') ?? '0');

  if (checkout === 'success') {
    fbq('track', 'Subscribe', { currency: 'USD', value: amount || 49 }, { eventID: sessionId });
    // Single conversion event to Google Ads — matches sign_up pattern (which works).
    // No separate 'purchase' event: it was causing 3x AW hits via GA4→AW linked
    // destination auto-forwarding, triggering deduplication that dropped all events.
    // GA4 purchase tracking is handled server-side via Measurement Protocol.
    gtag('event', 'conversion', {
      send_to: CONVERSION_LABELS.PURCHASE,
      value: amount || 15.0,
      currency: 'USD',
      transaction_id: sessionId,
    });
  }

  if (checkout === 'topup_success' && amount > 0) {
    fbq('track', 'Purchase', { currency: 'USD', value: amount }, { eventID: sessionId });
    gtag('event', 'conversion', {
      send_to: CONVERSION_LABELS.PURCHASE,
      value: amount || 15.0,
      currency: 'USD',
      transaction_id: sessionId,
    });
  }
}
