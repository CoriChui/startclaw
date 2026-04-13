import { getDb } from './db.js';

export interface PainPost {
  id: string;
  source: 'reddit' | 'hn' | 'x' | 'ih';
  sourceUrl: string;
  title: string;
  body: string;
  comments?: string;
  upvotes: number;
}

export interface IdeaScores {
  painScore: number;
  specificity: number;
  audience: number;
  wtpSignals: number;
  verdict: 'build' | 'archive' | 'skip';
  productIdea: string;
  targetUser: string;
}

export interface Idea {
  id: string;
  source: string;
  sourceUrl: string;
  scrapedAt: string;
  title: string;
  body: string;
  comments: string | null;
  upvotes: number;
  painScore: number | null;
  specificity: number | null;
  audience: number | null;
  wtpSignals: number | null;
  competitorScore: number | null;
  combinedScore: number | null;
  productIdea: string | null;
  targetUser: string | null;
  verdict: string | null;
  status: string;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : String(v);
}

function strOrNull(v: unknown): string | null {
  return v != null && v !== '' ? str(v) : null;
}

function rowToIdea(row: Record<string, unknown>): Idea {
  return {
    id: str(row.id),
    source: str(row.source),
    sourceUrl: str(row.source_url),
    scrapedAt: str(row.scraped_at),
    title: str(row.title),
    body: strOrNull(row.body) ?? '',
    comments: strOrNull(row.comments),
    upvotes: Number(row.upvotes ?? 0),
    painScore: row.pain_score != null ? Number(row.pain_score) : null,
    specificity: row.specificity != null ? Number(row.specificity) : null,
    audience: row.audience != null ? Number(row.audience) : null,
    wtpSignals: row.wtp_signals != null ? Number(row.wtp_signals) : null,
    competitorScore: row.competitor_score != null ? Number(row.competitor_score) : null,
    combinedScore: row.combined_score != null ? Number(row.combined_score) : null,
    productIdea: strOrNull(row.product_idea),
    targetUser: strOrNull(row.target_user),
    verdict: strOrNull(row.verdict),
    status: strOrNull(row.status) ?? 'new',
  };
}

/** Insert a raw pain post. Skips if already exists (no overwrite). */
export function insertPainPost(post: PainPost): boolean {
  const db = getDb();
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO ideas (id, source, source_url, title, body, comments, upvotes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      post.id,
      post.source,
      post.sourceUrl,
      post.title,
      post.body,
      post.comments ?? null,
      post.upvotes,
    );
  return result.changes > 0;
}

/** Get ideas that haven't been scored yet. */
export function getUnscoredIdeas(limit = 50): Idea[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM ideas
       WHERE pain_score IS NULL
       ORDER BY upvotes DESC
       LIMIT ?`,
    )
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(rowToIdea);
}

/** Update an idea with pain classifier scores. */
export function updateIdeaScores(id: string, scores: IdeaScores): void {
  const db = getDb();
  db.prepare(
    `UPDATE ideas SET
       pain_score = ?, specificity = ?, audience = ?, wtp_signals = ?,
       verdict = ?, product_idea = ?, target_user = ?
     WHERE id = ?`,
  ).run(
    scores.painScore,
    scores.specificity,
    scores.audience,
    scores.wtpSignals,
    scores.verdict,
    scores.productIdea,
    scores.targetUser,
    id,
  );
}

/** Get ideas that passed pain scoring (verdict=build) but need competitor check. */
export function getIdeasForCompetitorCheck(): Idea[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM ideas
       WHERE verdict = 'build' AND competitor_score IS NULL
       ORDER BY pain_score DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map(rowToIdea);
}

/** Update competitor score and calculate combined score. */
export function updateCompetitorScore(id: string, competitorScore: number): void {
  const db = getDb();

  // Weighted combined score:
  // pain 0.30, wtp 0.25, specificity 0.20, audience 0.15, opportunity 0.10
  // opportunity = 10 - competitorScore (lower competition = higher opportunity)
  db.prepare(
    `UPDATE ideas SET
       competitor_score = ?,
       combined_score = (
         pain_score * 0.30 +
         wtp_signals * 0.25 +
         specificity * 0.20 +
         audience * 0.15 +
         (10.0 - ?) * 0.10
       )
     WHERE id = ?`,
  ).run(competitorScore, competitorScore, id);
}

/** Compute combined score for ideas that were scored but skipped competitor check. */
export function fillCombinedScoreWithoutCompetitor(id: string): void {
  const db = getDb();
  db.prepare(
    `UPDATE ideas SET
       combined_score = (
         pain_score * 0.35 +
         wtp_signals * 0.30 +
         specificity * 0.20 +
         audience * 0.15
       )
     WHERE id = ?`,
  ).run(id);
}

/** Get top ideas that haven't been sent in a digest yet. */
export function getTopIdeas(limit = 5): Idea[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM ideas
       WHERE combined_score IS NOT NULL
         AND digested_at IS NULL
       ORDER BY combined_score DESC
       LIMIT ?`,
    )
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(rowToIdea);
}

/** Mark ideas as sent in a digest so they don't appear again. */
export function markAsDigested(ids: string[]): void {
  if (ids.length === 0) return;
  const db = getDb();
  const stmt = db.prepare(`UPDATE ideas SET digested_at = datetime('now') WHERE id = ?`);
  for (const id of ids) {
    stmt.run(id);
  }
}

/** Get today's new ideas count. */
export function getTodayStats(): { total: number; scored: number; buildVerdict: number } {
  const db = getDb();
  const total = (
    db.prepare(`SELECT COUNT(*) as c FROM ideas WHERE scraped_at >= date('now')`).get() as {
      c: number;
    }
  ).c;
  const scored = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM ideas WHERE scraped_at >= date('now') AND pain_score IS NOT NULL`,
      )
      .get() as { c: number }
  ).c;
  const buildVerdict = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM ideas WHERE scraped_at >= date('now') AND verdict = 'build'`,
      )
      .get() as { c: number }
  ).c;
  return { total, scored, buildVerdict };
}

// ── Learnings ────────────────────────────────────────────────

export type LearningType = 'niche_win' | 'niche_fail' | 'pricing' | 'stack' | 'pattern';

export interface Learning {
  id: number;
  type: LearningType;
  description: string;
  ideaId: string | null;
  evidence: string | null;
  createdAt: string;
}

/** Record a learning from a product idea lifecycle event. */
export function addLearning(
  type: LearningType,
  description: string,
  ideaId?: string,
  evidence?: string,
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO learnings (type, description, idea_id, evidence) VALUES (?, ?, ?, ?)`,
  ).run(type, description, ideaId ?? null, evidence ?? null);
}

/** Get all learnings, newest first. */
export function getLearnings(limit = 50): Learning[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM learnings ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    type: str(r.type) as LearningType,
    description: str(r.description),
    ideaId: strOrNull(r.idea_id),
    evidence: strOrNull(r.evidence),
    createdAt: str(r.created_at),
  }));
}

/** Get recent learnings formatted as context for the pain classifier prompt. */
export function getLearningsContext(): string {
  const learnings = getLearnings(20);
  if (learnings.length === 0) return '';

  const lines = learnings.map((l) => {
    const tag = l.type.replace('_', ' ').toUpperCase();
    return `- [${tag}] ${l.description}`;
  });

  return (
    '\n\nPast learnings from previous product idea cycles (use these to calibrate your scoring):\n' +
    lines.join('\n')
  );
}
