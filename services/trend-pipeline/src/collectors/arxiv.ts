import Parser from 'rss-parser';
import { upsertItem, type TrendItem } from '../db.js';

const parser = new Parser();

const RSS_FEEDS = [
  { url: 'https://rss.arxiv.org/rss/cs.AI', category: 'cs.AI' },
  { url: 'https://rss.arxiv.org/rss/cs.LG', category: 'cs.LG' },
  { url: 'https://rss.arxiv.org/rss/cs.CL', category: 'cs.CL' },
];

const SIGNAL_KEYWORDS = [
  // Agentic
  'agent',
  'agents',
  'tool use',
  'function calling',
  'computer use',
  'browser use',
  'mcp',
  // Retrieval
  'rag',
  'retrieval',
  'grounding',
  // Reasoning
  'reasoning',
  'chain of thought',
  'tree of thought',
  'planning',
  'reflection',
  'test-time compute',
  // Architecture
  'mixture of experts',
  'moe',
  'transformer',
  'attention',
  'state space',
  // Optimization
  'quantization',
  'pruning',
  'distillation',
  'speculative decoding',
  'kv cache',
  'flash attention',
  'paged attention',
  // Multimodal
  'multimodal',
  'vision language',
  'video generation',
  'tts',
  'voice agent',
  // Eval & data
  'benchmark',
  'evaluation',
  'evals',
  'synthetic data',
  'contamination',
  // Training
  'fine-tuning',
  'alignment',
  'rlhf',
  'dpo',
  'grpo',
  // Serving
  'scaling',
  'inference',
  'serving',
  'vllm',
  'sglang',
  // Coding
  'code generation',
  'coding',
  'swe-bench',
  'code agent',
  // Edge
  'on-device',
  'gguf',
  'llama.cpp',
  'mlx',
  // Other
  'world model',
  'diffusion',
];

const LABS = ['openai', 'google', 'deepmind', 'anthropic', 'meta', 'microsoft', 'nvidia', 'apple'];

function scoreText(title: string, summary: string): number {
  const text = `${title} ${summary}`.toLowerCase();
  let score = 1;
  for (const kw of SIGNAL_KEYWORDS) {
    if (text.includes(kw)) score += 2;
  }
  for (const lab of LABS) {
    if (text.includes(lab)) score += 3;
  }
  return score;
}

/** Collect papers from arXiv RSS feeds (weekdays) + Atom API fallback (weekends). */
export async function collectArxiv(): Promise<TrendItem[]> {
  console.log('[arXiv] Collecting papers...');
  const items: TrendItem[] = [];
  const seen = new Set<string>();

  // 1. Try RSS feeds first
  for (const feed of RSS_FEEDS) {
    try {
      const parsed = await parser.parseURL(feed.url);
      for (const entry of parsed.items.slice(0, 30)) {
        const id = entry.link?.split('/abs/')?.pop() ?? entry.guid ?? entry.title ?? '';
        const key = `arxiv:${id}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const title = entry.title?.replace(/\n/g, ' ').trim() ?? 'Untitled';
        const summary = (entry.contentSnippet ?? entry.content ?? '').slice(0, 500);
        const score = scoreText(title, summary);
        if (score <= 3) continue;

        items.push({
          id: key,
          source: 'arxiv',
          title,
          url: entry.link ?? `https://arxiv.org/abs/${id}`,
          description: summary.slice(0, 200),
          score,
          tags: [feed.category],
          metadata: {
            category: feed.category,
            authors: (entry.creator ?? entry['dc:creator'] ?? undefined) as string | undefined,
            published: entry.pubDate ?? entry.isoDate,
          },
        });
      }
      await new Promise((r) => setTimeout(r, 500));
    } catch (e) {
      console.warn(`[arXiv] RSS ${feed.category}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // 2. If RSS empty (weekends), use Atom API
  if (items.length === 0) {
    console.log('[arXiv] RSS empty — using Atom API fallback');
    const queries = [
      'cat:cs.AI+AND+(abs:agent+OR+abs:reasoning+OR+abs:benchmark)',
      'cat:cs.LG+AND+(abs:scaling+OR+abs:transformer+OR+abs:fine-tuning)',
      'cat:cs.CL+AND+(abs:language+model+OR+abs:retrieval)',
    ];

    for (const q of queries) {
      try {
        const url = `https://export.arxiv.org/api/query?search_query=${q}&sortBy=submittedDate&sortOrder=descending&max_results=10`;
        const res = await fetch(url);
        if (!res.ok) continue;

        const xml = await res.text();
        const entries = xml.split('<entry>').slice(1);

        for (const entry of entries) {
          const getId = entry.match(/<id>(.*?)<\/id>/);
          const getTitle = entry.match(/<title>([\s\S]*?)<\/title>/);
          const getSummary = entry.match(/<summary>([\s\S]*?)<\/summary>/);
          const getAuthors = [...entry.matchAll(/<name>(.*?)<\/name>/g)].map((m) => m[1]);
          const getCategory = entry.match(/term="(cs\.\w+)"/);
          const getPublished = entry.match(/<published>(.*?)<\/published>/);

          const arxivId = getId?.[1]?.split('/abs/')?.pop() ?? '';
          const key = `arxiv:${arxivId}`;
          if (!arxivId || seen.has(key)) continue;
          seen.add(key);

          const title = (getTitle?.[1] ?? 'Untitled').replace(/\n/g, ' ').trim();
          const summary = (getSummary?.[1] ?? '').replace(/\n/g, ' ').trim().slice(0, 500);
          const score = scoreText(title, summary);
          if (score <= 3) continue;

          const category = getCategory?.[1] ?? 'cs.AI';

          items.push({
            id: key,
            source: 'arxiv',
            title,
            url: `https://arxiv.org/abs/${arxivId}`,
            description: summary.slice(0, 200),
            score,
            tags: [category],
            metadata: {
              category,
              authors: getAuthors.slice(0, 3).join(', ') || undefined,
              published: getPublished?.[1],
            },
          });
        }

        // arXiv API rate limit: 1 request per 3 seconds
        await new Promise((r) => setTimeout(r, 3000));
      } catch (e) {
        console.warn(`[arXiv] API: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  // Persist all
  for (const item of items) {
    upsertItem(item);
  }

  console.log(`[arXiv] Collected ${items.length} papers`);
  return items;
}
