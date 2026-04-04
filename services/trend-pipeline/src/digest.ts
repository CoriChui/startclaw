import { getRecentItems, saveDigest, type TrendItem } from './db.js';

/** Format a Telegram-ready digest from recent items. */
export function buildDigest(hours = 24): { text: string; itemCount: number } | null {
  const items = getRecentItems(hours);
  if (items.length === 0) return null;

  const github = items.filter((i) => i.source === 'github').slice(0, 5);
  const arxiv = items.filter((i) => i.source === 'arxiv').slice(0, 5);
  const hf = items.filter((i) => i.source === 'huggingface').slice(0, 5);

  const sections: string[] = [];
  const date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  sections.push(`🔥 <b>AI Trend Digest — ${date}</b>`);

  if (github.length > 0) {
    sections.push('');
    sections.push('📈 <b>TRENDING REPOS</b>');
    for (const r of github) {
      const meta = (r.metadata ?? {}) as { stars?: number; starsPerDay?: number };
      const stars = String(meta.stars ?? '?');
      const spd = String(meta.starsPerDay ?? '?');
      sections.push(
        `• <a href="${r.url}">${r.title}</a> — ⭐${stars} (+${spd}/day)` +
          (r.description ? `\n  <i>${truncate(r.description, 80)}</i>` : ''),
      );
    }
  }

  if (arxiv.length > 0) {
    sections.push('');
    sections.push('📄 <b>NEW PAPERS</b>');
    for (const p of arxiv) {
      sections.push(
        `• <a href="${p.url}">${truncate(p.title, 80)}</a> (score: ${p.score})` +
          (p.description ? `\n  <i>${truncate(p.description, 100)}</i>` : ''),
      );
    }
  }

  if (hf.length > 0) {
    sections.push('');
    sections.push('🤗 <b>TRENDING MODELS</b>');
    for (const m of hf) {
      const meta = (m.metadata ?? {}) as { likes?: number; pipelineTag?: string };
      const likes = String(meta.likes ?? '?');
      const tag = String(meta.pipelineTag ?? '');
      sections.push(`• <a href="${m.url}">${m.title}</a> — ❤️${likes}` + (tag ? ` (${tag})` : ''));
    }
  }

  // Convergence signal — same words across sources
  const convergence = findConvergence(items);
  if (convergence.length > 0) {
    sections.push('');
    sections.push('🎯 <b>CONVERGENCE SIGNALS</b>');
    for (const c of convergence) {
      sections.push(`• "${c.keyword}" — seen in ${c.sources.join(', ')} (${c.count} items)`);
    }
  }

  const text = sections.join('\n');
  const itemCount = github.length + arxiv.length + hf.length;

  saveDigest(text, itemCount);
  return { text, itemCount };
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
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
