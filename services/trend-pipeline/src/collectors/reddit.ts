import { upsertItem, type TrendItem } from '../db.js';
import { BRIGHT_DATA_AVAILABLE, fetchViaBrightData } from './bright-data.js';

const SUBREDDITS = [
  { name: 'LocalLLaMA', minScore: 50 },
  { name: 'MachineLearning', minScore: 100 },
  { name: 'artificial', minScore: 50 },
];

interface RedditPost {
  data: {
    id: string;
    title: string;
    url: string;
    selftext: string;
    score: number;
    num_comments: number;
    author: string;
    permalink: string;
    created_utc: number;
    link_flair_text: string | null;
  };
}

/** Collect hot AI posts from Reddit (no auth — public JSON API). */
export async function collectReddit(): Promise<TrendItem[]> {
  console.log('[Reddit] Collecting hot AI posts...');
  const items: TrendItem[] = [];

  for (const sub of SUBREDDITS) {
    try {
      const url = `https://www.reddit.com/r/${sub.name}/hot.json?limit=15`;
      let res = await fetch(url, {
        headers: { 'User-Agent': 'trend-pipeline/0.1 (by /u/startclaw)' },
      });

      // Datacenter IPs get 403'd from Reddit's public API — retry via Bright Data.
      if (
        !res.ok &&
        BRIGHT_DATA_AVAILABLE &&
        (res.status === 403 || res.status === 429 || res.status >= 500)
      ) {
        const bd = await fetchViaBrightData(url);
        if (bd) res = new Response(bd.body, { status: 200 });
      }

      if (!res.ok) {
        console.warn(`[Reddit] r/${sub.name} returned ${res.status}`);
        continue;
      }

      const data = (await res.json()) as { data: { children: RedditPost[] } };

      for (const post of data.data.children) {
        const p = post.data;

        // Skip pinned/low-score posts
        if (p.score < sub.minScore) continue;

        // Only keep posts from last 48h
        const ageHours = (Date.now() / 1000 - p.created_utc) / 3600;
        if (ageHours > 48) continue;

        const item: TrendItem = {
          id: `reddit:${p.id}`,
          source: 'reddit' as TrendItem['source'],
          title: p.title,
          url: p.url.startsWith('https://www.reddit.com')
            ? `https://www.reddit.com${p.permalink}`
            : p.url,
          description: p.selftext ? p.selftext.slice(0, 200) : undefined,
          score: p.score,
          tags: [sub.name, p.link_flair_text].filter(Boolean) as string[],
          metadata: {
            subreddit: sub.name,
            upvotes: p.score,
            comments: p.num_comments,
            author: p.author,
            flair: p.link_flair_text,
            redditUrl: `https://www.reddit.com${p.permalink}`,
          },
        };

        items.push(item);
        upsertItem(item);
      }

      await new Promise((r) => setTimeout(r, 1000)); // Reddit rate limit
    } catch (e) {
      console.warn(`[Reddit] r/${sub.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  console.log(`[Reddit] Collected ${items.length} posts`);
  return items;
}
