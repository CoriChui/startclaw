import { upsertItem, type TrendItem } from '../db.js';

const HN_API = 'https://hn.algolia.com/api/v1';

interface HNHit {
  objectID: string;
  title: string;
  url: string | null;
  points: number;
  num_comments: number;
  created_at: string;
  author: string;
}

const QUERIES = [
  'AI agent',
  'LLM',
  'GPT',
  'Claude',
  'open source model',
  'RAG',
  'startup',
  'Show HN',
  'developer tools',
  'infrastructure',
];

/** Collect top AI-related stories from Hacker News (past 24h). */
export async function collectHackerNews(): Promise<TrendItem[]> {
  console.log('[HN] Collecting top AI stories...');
  const items: TrendItem[] = [];
  const seen = new Set<string>();

  for (const query of QUERIES) {
    try {
      const yesterday = Math.floor((Date.now() - 86400000) / 1000);
      const url = `${HN_API}/search?query=${encodeURIComponent(query)}&tags=story&numericFilters=created_at_i>${yesterday}&hitsPerPage=10`;
      const res = await fetch(url);
      if (!res.ok) continue;

      const data = (await res.json()) as { hits: HNHit[] };

      for (const hit of data.hits) {
        const key = `hn:${hit.objectID}`;
        if (seen.has(key)) continue;
        seen.add(key);

        // Only keep stories with traction
        if (hit.points < 20) continue;

        const item: TrendItem = {
          id: key,
          source: 'hackernews' as TrendItem['source'],
          title: hit.title,
          url: hit.url ?? `https://news.ycombinator.com/item?id=${hit.objectID}`,
          description: undefined,
          score: hit.points,
          tags: ['hackernews'],
          metadata: {
            points: hit.points,
            comments: hit.num_comments,
            author: hit.author,
            hnUrl: `https://news.ycombinator.com/item?id=${hit.objectID}`,
          },
        };

        items.push(item);
        upsertItem(item);
      }

      await new Promise((r) => setTimeout(r, 200));
    } catch (e) {
      console.warn(`[HN] Error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Deduplicate and sort by points
  const unique = [...new Map(items.map((i) => [i.id, i])).values()];
  unique.sort((a, b) => b.score - a.score);

  console.log(`[HN] Collected ${unique.length} stories`);
  return unique;
}
