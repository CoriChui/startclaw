import { insertPainPost, type PainPost } from '../ideas-db.js';

const SEARXNG_URL = process.env.SEARXNG_URL || 'http://localhost:8888';

const PAIN_PHRASES = [
  "I'd pay for",
  'wish there was a tool',
  'anyone built a tool for',
  'looking for a SaaS that',
  'struggling to find',
  'is there a service that',
  'manually doing',
  'willing to pay for',
];

interface SearXNGResult {
  title: string;
  url: string;
  content: string;
}

/** Search SearXNG for Indie Hackers posts. */
async function searchIH(phrase: string): Promise<PainPost[]> {
  const posts: PainPost[] = [];

  try {
    const query = `site:indiehackers.com "${phrase}"`;
    const url = `${SEARXNG_URL}/search?q=${encodeURIComponent(query)}&format=json&categories=general&language=en&pageno=1`;

    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) return posts;

    const data = (await res.json()) as { results?: SearXNGResult[] };
    const results = (data.results ?? []).slice(0, 5);

    for (const r of results) {
      if (!r.url.includes('indiehackers.com')) continue;

      // Create a stable ID from URL
      const slug = r.url
        .replace(/https?:\/\/(www\.)?indiehackers\.com\/?/, '')
        .replace(/[^a-zA-Z0-9]/g, '_')
        .slice(0, 60);

      posts.push({
        id: `ih:${slug}`,
        source: 'ih',
        sourceUrl: r.url,
        title: r.title.slice(0, 200),
        body: r.content.slice(0, 1500),
        upvotes: 0,
      });
    }
  } catch (e) {
    console.warn(`[Pain-IH] "${phrase}": ${e instanceof Error ? e.message : String(e)}`);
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

/** Collect pain-point posts from Indie Hackers via SearXNG. */
export async function collectPainIndieHackers(): Promise<PainPost[]> {
  console.log('[Pain-IH] Collecting pain-point posts from Indie Hackers...');

  const available = await isSearXNGAvailable();
  if (!available) {
    console.warn('[Pain-IH] SearXNG not reachable — skipping IH collection');
    return [];
  }

  const allPosts: PainPost[] = [];
  const seen = new Set<string>();

  for (const phrase of PAIN_PHRASES) {
    const posts = await searchIH(phrase);

    for (const post of posts) {
      if (seen.has(post.id)) continue;
      seen.add(post.id);
      allPosts.push(post);
    }

    await sleep(500);
  }

  // Persist to DB
  let inserted = 0;
  for (const post of allPosts) {
    if (insertPainPost(post)) inserted++;
  }

  console.log(`[Pain-IH] Found ${allPosts.length} posts, ${inserted} new`);
  return allPosts;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
