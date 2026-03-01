// _fbp format: fb.{version}.{timestamp}.{random}
const FBP_REGEX = /^fb\.\d+\.\d+\..+$/;
// _fbc format: fb.1.{timestamp}.{fbclid}
const FBC_REGEX = /^fb\.\d+\.\d+\..+$/;

const FBCLID_SESSION_KEY = 'startclaw_fbclid';

/** Capture fbclid from URL and persist in sessionStorage for SPA navigation. */
export function captureFbclid(): void {
  const params = new URLSearchParams(window.location.search);
  const fbclid = params.get('fbclid');
  if (fbclid) {
    sessionStorage.setItem(FBCLID_SESSION_KEY, fbclid);
  }
}

/** Read and validate Meta Pixel cookies (_fbp and _fbc) from the browser. */
export function getMetaCookies(): { fbp?: string; fbc?: string } {
  const cookies = document.cookie.split('; ');
  let fbp: string | undefined;
  let fbc: string | undefined;

  for (const cookie of cookies) {
    if (cookie.startsWith('_fbp=')) {
      const val = cookie.slice(5);
      if (FBP_REGEX.test(val)) fbp = val;
    } else if (cookie.startsWith('_fbc=')) {
      const val = cookie.slice(5);
      if (FBC_REGEX.test(val)) fbc = val;
    }
  }

  // Fallback: construct _fbc from fbclid when ad blockers prevent Meta Pixel from setting the cookie
  if (!fbc) {
    const fbclid =
      new URLSearchParams(window.location.search).get('fbclid') ||
      sessionStorage.getItem(FBCLID_SESSION_KEY);
    if (fbclid) {
      fbc = `fb.1.${Date.now()}.${fbclid}`;
    }
  }

  return { fbp, fbc };
}
