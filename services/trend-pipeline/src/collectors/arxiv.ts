import Parser from 'rss-parser';
import { upsertItem, type TrendItem } from '../db.js';

const parser = new Parser();

const FEEDS = [
  { url: 'https://rss.arxiv.org/rss/cs.AI', category: 'cs.AI' },
  { url: 'https://rss.arxiv.org/rss/cs.LG', category: 'cs.LG' },
  { url: 'https://rss.arxiv.org/rss/cs.CL', category: 'cs.CL' },
];

/** High-signal keywords — papers mentioning these rank higher. */
const SIGNAL_KEYWORDS = [
  'agent',
  'agents',
  'tool use',
  'function calling',
  'rag',
  'retrieval',
  'grounding',
  'reasoning',
  'chain of thought',
  'planning',
  'mixture of experts',
  'moe',
  'quantization',
  'pruning',
  'distillation',
  'multimodal',
  'vision language',
  'benchmark',
  'evaluation',
  'evals',
  'scaling',
  'inference',
  'serving',
  'fine-tuning',
  'alignment',
  'rlhf',
  'dpo',
  'code generation',
  'coding',
  'transformer',
  'attention',
];

function scoreTitle(title: string, summary: string): number {
  const text = `${title} ${summary}`.toLowerCase();
  let score = 1;
  for (const kw of SIGNAL_KEYWORDS) {
    if (text.includes(kw)) score += 2;
  }
  // Boost papers from known labs
  const labs = ['openai', 'google', 'deepmind', 'anthropic', 'meta', 'microsoft', 'nvidia'];
  for (const lab of labs) {
    if (text.includes(lab)) score += 3;
  }
  return score;
}

/** Collect recent AI papers from arXiv RSS feeds. */
export async function collectArxiv(): Promise<TrendItem[]> {
  console.log('[arXiv] Collecting papers...');
  const items: TrendItem[] = [];
  const seen = new Set<string>();

  for (const feed of FEEDS) {
    try {
      const parsed = await parser.parseURL(feed.url);

      for (const entry of parsed.items.slice(0, 30)) {
        const id = entry.link?.split('/abs/')?.pop() ?? entry.guid ?? entry.title ?? '';
        const key = `arxiv:${id}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const title = entry.title?.replace(/\n/g, ' ').trim() ?? 'Untitled';
        const summary = (entry.contentSnippet ?? entry.content ?? '').slice(0, 500);
        const score = scoreTitle(title, summary);

        // Only keep papers with signal score > 3 (at least one keyword match)
        if (score <= 3) continue;

        const item: TrendItem = {
          id: key,
          source: 'arxiv',
          title,
          url: entry.link ?? `https://arxiv.org/abs/${id}`,
          description: summary.slice(0, 200),
          score,
          tags: [feed.category],
          metadata: {
            category: feed.category,
            authors: entry.creator ?? entry['dc:creator'] ?? undefined,
            published: entry.pubDate ?? entry.isoDate,
          },
        };

        items.push(item);
        upsertItem(item);
      }

      await new Promise((r) => setTimeout(r, 500));
    } catch (e) {
      console.error(
        `[arXiv] Error on ${feed.category}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  console.log(`[arXiv] Collected ${items.length} papers (filtered by relevance)`);
  return items;
}
