import { getRecentItemsBySource, saveDigest, type TrendItem } from './db.js';

/** Format a Telegram-ready digest from recent items. */
export function buildDigest(hours = 24): { text: string; itemCount: number } | null {
  // Query each source separately — scores aren't comparable across sources
  const github = getRecentItemsBySource('github', hours, 5);
  const arxiv = getRecentItemsBySource('arxiv', hours, 5);
  const hf = getRecentItemsBySource('huggingface', hours, 5);
  const items = [...github, ...arxiv, ...hf];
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

  // Convergence signal
  const convergence = findConvergence(items);
  if (convergence.length > 0) {
    sections.push('━━━━━━━━━━━━━━━━━━━━');
    sections.push('🎯 <b>CONVERGENCE</b>');
    sections.push('<i>Same topic trending across multiple sources:</i>');
    sections.push('');
    for (const c of convergence) {
      const srcs = c.sources
        .map((s) => (s === 'github' ? '📈' : s === 'arxiv' ? '📄' : '🤗'))
        .join('');
      sections.push(`  ${srcs} <b>${c.keyword}</b> — ${c.count} signals`);
    }
    sections.push('');
  }

  sections.push('━━━━━━━━━━━━━━━━━━━━');
  sections.push('<i>Sources: GitHub Trending · arXiv (cs.AI/LG/CL) · HuggingFace</i>');

  const text = sections.join('\n');

  saveDigest(text, totalItems);
  return { text, itemCount: totalItems };
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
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
