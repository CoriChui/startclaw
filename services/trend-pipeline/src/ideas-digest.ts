import { getTopIdeas, getTodayStats, type Idea } from './ideas-db.js';

/**
 * Build one Telegram message per idea so each gets full detail
 * without hitting the 4096-char Telegram limit.
 */
export function buildIdeasDigest(): {
  messages: string[];
  itemCount: number;
  ideaIds: string[];
} | null {
  const ideas = getTopIdeas(5);
  if (ideas.length === 0) return null;

  const stats = getTodayStats();
  const messages: string[] = [];

  const date = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  // Header message
  const header = [
    `💡 <b>Product Ideas Digest</b> — ${date}`,
    '',
    `📥 ${stats.total} posts scraped`,
    `🧠 ${stats.scored} scored by AI`,
    `🏗 ${stats.buildVerdict} worth building`,
    '',
    `Top ${ideas.length} ideas ranked by composite score:`,
    `<i>score = pain×0.3 + wtp×0.25 + spec×0.2 + aud×0.15 + opportunity×0.1</i>`,
  ].join('\n');
  messages.push(header);

  // One message per idea
  for (let i = 0; i < ideas.length; i++) {
    messages.push(formatIdea(ideas[i], i));
  }

  return { messages, itemCount: ideas.length, ideaIds: ideas.map((i) => i.id) };
}

function formatIdea(idea: Idea, index: number): string {
  const lines: string[] = [];

  // Title
  lines.push(`${medal(index)} <b>#${index + 1}</b>`);
  lines.push('');

  // Full product idea
  lines.push(`<b>💡 Product idea</b>`);
  lines.push(idea.productIdea ?? idea.title);
  lines.push('');

  // Scores
  const combined = idea.combinedScore?.toFixed(1) ?? '?';
  const pain = idea.painScore?.toFixed(0) ?? '?';
  const wtp = idea.wtpSignals?.toFixed(0) ?? '?';
  const spec = idea.specificity?.toFixed(0) ?? '?';
  const aud = idea.audience?.toFixed(0) ?? '?';
  const comp = idea.competitorScore != null ? idea.competitorScore.toFixed(0) : '—';

  lines.push(`<b>📊 Score: ${combined}/10</b>`);
  lines.push(`  Pain:        ${scoreBar(Number(pain))} ${pain}/10`);
  lines.push(`  WTP:         ${scoreBar(Number(wtp))} ${wtp}/10`);
  lines.push(`  Specificity: ${scoreBar(Number(spec))} ${spec}/10`);
  lines.push(`  Audience:    ${scoreBar(Number(aud))} ${aud}/10`);
  lines.push(`  Competition: ${comp === '—' ? '—' : scoreBar(Number(comp)) + ' ' + comp + '/10'}`);
  lines.push('');

  // Target user
  if (idea.targetUser) {
    lines.push(`<b>🎯 Target user</b>`);
    lines.push(idea.targetUser);
    lines.push('');
  }

  // Source post
  const sourceLabels: Record<string, string> = {
    reddit: 'Reddit',
    hn: 'Hacker News',
    x: 'X/Twitter',
    ih: 'Indie Hackers',
  };
  const sourceEmojis: Record<string, string> = {
    reddit: '🟠',
    hn: '🔶',
    x: '🔵',
    ih: '🟣',
  };
  const sourceLabel = sourceLabels[idea.source] ?? idea.source;
  const sourceEmoji = sourceEmojis[idea.source] ?? '🔹';

  lines.push(`<b>${sourceEmoji} Source (${sourceLabel})</b>`);
  lines.push(`<a href="${idea.sourceUrl}">${idea.title}</a>`);
  lines.push(`▲ ${idea.upvotes} upvotes`);
  lines.push('');

  // Original pain point — full body
  if (idea.body) {
    lines.push(`<b>😤 Pain point</b>`);
    // Decode HTML entities, keep it readable
    const body = decodeHtmlEntities(idea.body);
    lines.push(`<i>"${truncate(body, 600)}"</i>`);
    lines.push('');
  }

  // Community comments — show validation from real people
  if (idea.comments) {
    const commentList = idea.comments
      .split('\n---\n')
      .filter((c) => c.trim().length > 20)
      .slice(0, 3);

    if (commentList.length > 0) {
      lines.push(`<b>💬 Top comments (${commentList.length})</b>`);
      for (const comment of commentList) {
        const clean = decodeHtmlEntities(comment.trim());
        lines.push(`• <i>"${truncate(clean, 250)}"</i>`);
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

function medal(index: number): string {
  return index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : '🔹';
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
}

function scoreBar(score: number): string {
  const filled = Math.round(score);
  const empty = 10 - filled;
  return '▓'.repeat(filled) + '░'.repeat(empty);
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
}
