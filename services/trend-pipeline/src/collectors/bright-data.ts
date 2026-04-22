const BRIGHT_DATA_API_KEY = process.env.BRIGHT_DATA_API_KEY ?? '';

/** Fetch a URL through the Bright Data Web Unlocker (raw format — preserves JSON). */
export async function fetchViaBrightData(
  url: string,
): Promise<{ status: number; body: string } | null> {
  if (!BRIGHT_DATA_API_KEY) return null;

  try {
    const res = await fetch('https://api.brightdata.com/request', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${BRIGHT_DATA_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ zone: 'web_unlocker', url, format: 'raw' }),
      signal: AbortSignal.timeout(30000),
    });

    if (!res.ok) {
      console.warn(`[BrightData] HTTP ${res.status} for ${url}`);
      return null;
    }

    const body = await res.text();
    if (!body || body.length < 10) return null;
    return { status: 200, body };
  } catch (e) {
    console.warn(`[BrightData] Error: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

export const BRIGHT_DATA_AVAILABLE = !!BRIGHT_DATA_API_KEY;
