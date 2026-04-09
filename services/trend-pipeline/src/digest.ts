import { getRecentItemsBySource, saveDigest, type TrendItem } from './db.js';

/** Format a Telegram-ready digest from recent items. */
export function buildDigest(hours = 24): { text: string; itemCount: number } | null {
  // Query each source separately — scores aren't comparable across sources
  const github = getRecentItemsBySource('github', hours, 5);
  const arxiv = getRecentItemsBySource('arxiv', hours, 5);
  const hf = getRecentItemsBySource('huggingface', hours, 5);
  const hn = getRecentItemsBySource('hackernews', hours, 5);
  const reddit = getRecentItemsBySource('reddit', hours, 5);
  // Pick 5 random products from the top 20 to keep digest fresh across runs
  const phPool = getRecentItemsBySource('producthunt', hours, 20);
  const ph = pickRandom(phPool, 5);
  const items = [...github, ...arxiv, ...hf, ...hn, ...reddit, ...ph];
  if (items.length === 0) return null;

  const sections: string[] = [];
  const date = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const totalItems = github.length + arxiv.length + hf.length;

  sections.push(`🔥 <b>AI Trend Digest</b> — ${date}`);
  sections.push(`<i>${totalItems} signals from GitHub, HuggingFace & arXiv</i>`);

  if (github.length > 0) {
    sections.push('');
    sections.push('━━━━━━━━━━━━━━━━━━━━');
    sections.push('📈 <b>TRENDING REPOS</b>');
    sections.push('');
    for (const r of github) {
      const meta = (r.metadata ?? {}) as {
        stars?: number;
        starsPerDay?: number;
        language?: string;
        forks?: number;
      };
      const stars = meta.stars?.toLocaleString() ?? '?';
      const spd = String(meta.starsPerDay ?? '?');
      const lang = meta.language ? ` · ${meta.language}` : '';
      const forks = meta.forks ? ` · ${meta.forks.toLocaleString()} forks` : '';

      sections.push(`<b>→ <a href="${r.url}">${r.title}</a></b>`);
      sections.push(`  ⭐ ${stars} (+${spd}/day)${lang}${forks}`);
      if (r.description) {
        sections.push(`  ${truncate(r.description, 120)}`);
      }
      if (r.tags && r.tags.length > 0) {
        sections.push(`  🏷 ${r.tags.slice(0, 4).join(' · ')}`);
      }
      sections.push('');
    }
  }

  if (arxiv.length > 0) {
    sections.push('━━━━━━━━━━━━━━━━━━━━');
    sections.push('📄 <b>PAPERS</b>');
    sections.push('');
    for (const p of arxiv) {
      const meta = (p.metadata ?? {}) as { category?: string; authors?: string };
      const cat = meta.category ? ` [${meta.category}]` : '';
      const authors = meta.authors ? `  👤 ${truncate(String(meta.authors), 60)}` : '';

      sections.push(`<b>→ <a href="${p.url}">${truncate(p.title, 100)}</a></b>${cat}`);
      if (authors) sections.push(authors);
      if (p.description) {
        sections.push(`  <i>${truncate(p.description, 150)}</i>`);
      }
      sections.push('');
    }
  }

  if (hf.length > 0) {
    sections.push('━━━━━━━━━━━━━━━━━━━━');
    sections.push('🤗 <b>MODELS</b>');
    sections.push('');
    for (const m of hf) {
      const meta = (m.metadata ?? {}) as {
        likes?: number;
        downloads?: number;
        pipelineTag?: string;
        author?: string;
      };
      const likes = meta.likes?.toLocaleString() ?? '?';
      const downloads = meta.downloads ? ` · ${formatNumber(meta.downloads)} downloads` : '';
      const tag = meta.pipelineTag ? ` · ${meta.pipelineTag}` : '';
      const author = meta.author ? `by ${meta.author}` : '';

      sections.push(`<b>→ <a href="${m.url}">${m.title}</a></b>`);
      sections.push(`  ❤️ ${likes}${downloads}${tag}`);
      if (author) sections.push(`  ${author}`);
      sections.push('');
    }
  }

  // Hacker News
  if (hn.length > 0) {
    sections.push('━━━━━━━━━━━━━━━━━━━━');
    sections.push('🔶 <b>HACKER NEWS</b>');
    sections.push('');
    for (const h of hn) {
      const meta = (h.metadata ?? {}) as { points?: number; comments?: number; hnUrl?: string };
      const pts = meta.points ?? h.score;
      const comments = meta.comments ?? 0;
      const hnLink = meta.hnUrl ? ` · <a href="${meta.hnUrl}">discuss</a>` : '';
      sections.push(`<b>→ <a href="${h.url}">${truncate(h.title, 90)}</a></b>`);
      sections.push(`  ▲${pts} · 💬${comments}${hnLink}`);
      sections.push('');
    }
  }

  // Reddit
  if (reddit.length > 0) {
    sections.push('━━━━━━━━━━━━━━━━━━━━');
    sections.push('🟠 <b>REDDIT</b>');
    sections.push('');
    for (const r of reddit) {
      const meta = (r.metadata ?? {}) as {
        subreddit?: string;
        upvotes?: number;
        comments?: number;
        redditUrl?: string;
      };
      const sub = meta.subreddit ? `r/${meta.subreddit}` : '';
      const ups = meta.upvotes ?? r.score;
      const comments = meta.comments ?? 0;
      sections.push(`<b>→ ${truncate(r.title, 90)}</b>`);
      sections.push(`  ▲${ups} · 💬${comments} · ${sub}`);
      if (r.description) sections.push(`  <i>${truncate(r.description, 120)}</i>`);
      sections.push('');
    }
  }

  // Product Hunt
  if (ph.length > 0) {
    sections.push('━━━━━━━━━━━━━━━━━━━━');
    sections.push('🐱 <b>PRODUCT HUNT</b>');
    sections.push('');
    for (const p of ph) {
      const meta = (p.metadata ?? {}) as { votes?: number; comments?: number };
      const votes = meta.votes ?? p.score;
      sections.push(`<b>→ <a href="${p.url}">${p.title}</a></b>`);
      if (p.description) sections.push(`  ${truncate(p.description, 100)}`);
      if (votes > 0) sections.push(`  ▲${votes}`);
      sections.push('');
    }
  }

  // Convergence signal
  const convergence = findConvergence(items);
  if (convergence.length > 0) {
    sections.push('━━━━━━━━━━━━━━━━━━━━');
    sections.push('🎯 <b>CONVERGENCE</b>');
    sections.push('<i>Same topic trending across multiple sources:</i>');
    sections.push('');
    const srcEmoji: Record<string, string> = {
      github: '📈',
      arxiv: '📄',
      huggingface: '🤗',
      hackernews: '🔶',
      reddit: '🟠',
      producthunt: '🐱',
    };
    for (const c of convergence) {
      const srcs = c.sources.map((s) => srcEmoji[s] ?? '•').join('');
      sections.push(`  ${srcs} <b>${c.keyword}</b> — ${c.count} signals`);
    }
    sections.push('');
  }

  sections.push('━━━━━━━━━━━━━━━━━━━━');
  sections.push('<i>Sources: GitHub · arXiv · HuggingFace · HN · Reddit · Product Hunt</i>');

  const text = sections.join('\n');

  saveDigest(text, totalItems);
  return { text, itemCount: totalItems };
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
}

/** Fisher-Yates sample of `n` distinct items from `arr` (returns up to n items). */
function pickRandom<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

interface ConvergenceSignal {
  keyword: string;
  sources: string[];
  count: number;
}

function findConvergence(items: TrendItem[]): ConvergenceSignal[] {
  const keywords = [
    'agent',
    'rag',
    'moe',
    'mixture',
    'quantization',
    'reasoning',
    'browser',
    'code',
    'multimodal',
    'vision',
    'benchmark',
    'serving',
    'fine-tuning',
    'alignment',
    'scaling',
    'inference',
  ];

  const signals: ConvergenceSignal[] = [];

  for (const kw of keywords) {
    const matching = items.filter((i) =>
      `${i.title} ${i.description ?? ''}`.toLowerCase().includes(kw),
    );
    const sources = [...new Set(matching.map((i) => i.source))];

    if (sources.length >= 2) {
      signals.push({ keyword: kw, sources, count: matching.length });
    }
  }

  return signals.sort((a, b) => b.count - a.count).slice(0, 3);
}
