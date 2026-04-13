import { insertPainPost, type PainPost } from '../ideas-db.js';

const SEARXNG_URL = process.env.SEARXNG_URL || 'http://localhost:8888';

const PAIN_PHRASES = [
  'is there a tool that',
  "I'd pay for something that",
  'wish there was a way to',
  'anyone know of a tool',
  'still doing this manually',
  'why is there no app for',
  'hate that I have to manually',
  'looking for a tool that',
];

interface SearXNGResult {
  title: string;
  url: string;
  content: string;
  publishedDate?: string;
}

/** Search SearXNG for X/Twitter posts matching a pain phrase. */
async function searchX(phrase: string): Promise<PainPost[]> {
  const posts: PainPost[] = [];

  try {
    const query = `site:x.com "${phrase}"`;
    const url = `${SEARXNG_URL}/search?q=${encodeURIComponent(query)}&format=json&categories=general&language=en&pageno=1`;

    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) return posts;

    const data = (await res.json()) as { results?: SearXNGResult[] };
    const results = (data.results ?? []).slice(0, 5);

    for (const r of results) {
      // Only keep x.com results (SearXNG may return other sites)
      if (!r.url.includes('x.com/') && !r.url.includes('twitter.com/')) continue;

      // Extract tweet ID from URL for dedup
      const idMatch = r.url.match(/status\/(\d+)/);
      const tweetId = idMatch ? idMatch[1] : r.url.replace(/[^a-zA-Z0-9]/g, '').slice(-20);

      posts.push({
        id: `x:${tweetId}`,
        source: 'x',
        sourceUrl: r.url,
        title: r.title.slice(0, 200),
        body: r.content.slice(0, 1500),
        upvotes: 0, // SearXNG doesn't provide engagement metrics
      });
    }
  } catch (e) {
    console.warn(`[Pain-X] "${phrase}": ${e instanceof Error ? e.message : String(e)}`);
  }

  return posts;
}

/** Check if SearXNG is reachable. */
async function isSearXNGAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${SEARXNG_URL}/healthz`, {
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Collect pain-point posts from X/Twitter via SearXNG. */
export async function collectPainX(): Promise<PainPost[]> {
  console.log('[Pain-X] Collecting pain-point posts from X...');

  const available = await isSearXNGAvailable();
  if (!available) {
    console.warn('[Pain-X] SearXNG not reachable — skipping X collection');
    return [];
  }

  const allPosts: PainPost[] = [];
  const seen = new Set<string>();

  for (const phrase of PAIN_PHRASES) {
    const posts = await searchX(phrase);

    for (const post of posts) {
      if (seen.has(post.id)) continue;
      seen.add(post.id);
      allPosts.push(post);
    }

    await sleep(500); // SearXNG is local, no need for heavy rate limiting
  }

  // Persist to DB
  let inserted = 0;
  for (const post of allPosts) {
    if (insertPainPost(post)) inserted++;
  }

  console.log(`[Pain-X] Found ${allPosts.length} posts, ${inserted} new`);
  return allPosts;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
