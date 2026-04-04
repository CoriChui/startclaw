import { upsertItem, type TrendItem } from '../db.js';

/**
 * Collect trending AI products from Product Hunt.
 * Uses the unofficial RSS/embed API — no auth needed.
 */
export async function collectProductHunt(): Promise<TrendItem[]> {
  console.log('[PH] Collecting AI product launches...');
  const items: TrendItem[] = [];

  try {
    // Product Hunt topics page for AI — returns HTML but we can scrape the API-like endpoint
    const res = await fetch(
      'https://www.producthunt.com/api/v2/posts?topic=artificial-intelligence&order=votes_count&period=daily',
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'trend-pipeline/0.1',
        },
      },
    );

    // PH may block unauthenticated API calls — fall back to scraping the topic page
    if (!res.ok) {
      return await collectPHFallback();
    }

    const data = (await res.json()) as {
      posts: Array<{
        id: number;
        name: string;
        tagline: string;
        url: string;
        votes_count: number;
        comments_count: number;
        topics: Array<{ name: string }>;
      }>;
    };

    for (const post of (data.posts ?? []).slice(0, 10)) {
      const item: TrendItem = {
        id: `ph:${post.id}`,
        source: 'producthunt' as TrendItem['source'],
        title: post.name,
        url: post.url,
        description: post.tagline,
        score: post.votes_count,
        tags: post.topics?.map((t) => t.name).slice(0, 3),
        metadata: {
          votes: post.votes_count,
          comments: post.comments_count,
        },
      };
      items.push(item);
      upsertItem(item);
    }
  } catch (e) {
    console.warn(`[PH] API failed: ${e instanceof Error ? e.message : String(e)}`);
    return await collectPHFallback();
  }

  console.log(`[PH] Collected ${items.length} products`);
  return items;
}

/** Fallback: scrape Product Hunt daily top from their embed/feed endpoint. */
async function collectPHFallback(): Promise<TrendItem[]> {
  const items: TrendItem[] = [];

  try {
    // PH has an RSS-like endpoint at /feed
    const res = await fetch('https://www.producthunt.com/feed?category=ai', {
      headers: { 'User-Agent': 'trend-pipeline/0.1' },
    });

    if (!res.ok) {
      console.warn(`[PH] Fallback also failed (${res.status}) — skipping`);
      return items;
    }

    // Try parsing as RSS/Atom
    const text = await res.text();

    // Extract items from RSS XML
    const entries = text.split('<item>').slice(1, 11);
    for (const entry of entries) {
      const getTitle = entry.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/);
      const getLink = entry.match(/<link>(.*?)<\/link>/);
      const getDesc = entry.match(/<description><!\[CDATA\[(.*?)\]\]><\/description>/s);

      if (!getTitle || !getLink) continue;

      const title = getTitle[1].trim();
      const url = getLink[1].trim();
      const desc = getDesc?.[1]
        ?.replace(/<[^>]+>/g, '')
        .trim()
        .slice(0, 150);

      // Only keep AI-related
      const text = `${title} ${desc ?? ''}`.toLowerCase();
      const isAI = ['ai', 'llm', 'gpt', 'agent', 'machine learning', 'automation', 'chatbot'].some(
        (kw) => text.includes(kw),
      );
      if (!isAI) continue;

      const item: TrendItem = {
        id: `ph:${url.split('/').pop() ?? title}`,
        source: 'producthunt' as TrendItem['source'],
        title,
        url,
        description: desc,
        score: 0,
        tags: ['product-hunt'],
        metadata: {},
      };
      items.push(item);
      upsertItem(item);
    }
  } catch (e) {
    console.warn(`[PH] Fallback error: ${e instanceof Error ? e.message : String(e)}`);
  }

  console.log(`[PH] Collected ${items.length} products (fallback)`);
  return items;
}
