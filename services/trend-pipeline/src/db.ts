import Database from 'better-sqlite3';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';

const DATA_DIR = process.env.DATA_DIR || './data';
const dbPath = join(DATA_DIR, 'trends.db');

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    mkdirSync(DATA_DIR, { recursive: true });

    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');

    db.exec(`
      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,         -- 'github' | 'arxiv' | 'huggingface'
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        description TEXT,
        score REAL DEFAULT 0,         -- velocity score (stars/day, downloads, etc.)
        tags TEXT,                     -- JSON array of tags
        metadata TEXT,                 -- JSON blob (stars, forks, authors, etc.)
        first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS digests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content TEXT NOT NULL,
        item_count INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_items_source ON items(source);
      CREATE INDEX IF NOT EXISTS idx_items_first_seen ON items(first_seen_at);
      CREATE INDEX IF NOT EXISTS idx_items_score ON items(score DESC);

      CREATE TABLE IF NOT EXISTS ideas (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        source_url TEXT NOT NULL,
        scraped_at TEXT NOT NULL DEFAULT (datetime('now')),
        title TEXT NOT NULL,
        body TEXT,
        comments TEXT,
        upvotes INTEGER DEFAULT 0,
        pain_score REAL,
        specificity REAL,
        audience REAL,
        wtp_signals REAL,
        competitor_score REAL,
        combined_score REAL,
        product_idea TEXT,
        target_user TEXT,
        verdict TEXT,
        status TEXT NOT NULL DEFAULT 'new',
        digested_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_ideas_combined ON ideas(combined_score DESC);
      CREATE INDEX IF NOT EXISTS idx_ideas_verdict ON ideas(verdict);
      CREATE INDEX IF NOT EXISTS idx_ideas_status ON ideas(status);
      CREATE INDEX IF NOT EXISTS idx_ideas_scraped ON ideas(scraped_at);
      CREATE INDEX IF NOT EXISTS idx_ideas_digested ON ideas(digested_at);

      CREATE TABLE IF NOT EXISTS learnings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        description TEXT NOT NULL,
        idea_id TEXT,
        evidence TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (idea_id) REFERENCES ideas(id)
      );

      CREATE INDEX IF NOT EXISTS idx_learnings_type ON learnings(type);
    `);

    // Migration: add digested_at to existing ideas tables that lack it
    const cols = db.prepare(`PRAGMA table_info(ideas)`).all() as Array<{ name: string }>;
    if (cols.length > 0 && !cols.some((c) => c.name === 'digested_at')) {
      db.exec(`ALTER TABLE ideas ADD COLUMN digested_at TEXT`);
    }
  }
  return db;
}

export interface TrendItem {
  id: string;
  source: 'github' | 'arxiv' | 'huggingface' | 'hackernews' | 'reddit' | 'producthunt';
  title: string;
  url: string;
  description?: string;
  score: number;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export function upsertItem(item: TrendItem): void {
  const db = getDb();
  db.prepare(
    `
    INSERT INTO items (id, source, title, url, description, score, tags, metadata, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET
      score = excluded.score,
      description = excluded.description,
      metadata = excluded.metadata,
      updated_at = datetime('now')
  `,
  ).run(
    item.id,
    item.source,
    item.title,
    item.url,
    item.description ?? null,
    item.score,
    item.tags ? JSON.stringify(item.tags) : null,
    item.metadata ? JSON.stringify(item.metadata) : null,
  );
}

export function getRecentItemsBySource(source: string, hours = 24, limit = 10): TrendItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM items
       WHERE source = ?
         AND (first_seen_at >= datetime('now', '-' || ? || ' hours')
              OR updated_at >= datetime('now', '-' || ? || ' hours'))
       ORDER BY score DESC
       LIMIT ?`,
    )
    .all(source, hours, hours, limit) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const row = r as Record<string, string | number | null>;
    return {
      id: String(row.id),
      source: String(row.source) as TrendItem['source'],
      title: String(row.title),
      url: String(row.url),
      description: row.description ? String(row.description) : undefined,
      score: Number(row.score),
      tags: row.tags ? (JSON.parse(String(row.tags)) as string[]) : undefined,
      metadata: row.metadata
        ? (JSON.parse(String(row.metadata)) as Record<string, unknown>)
        : undefined,
    };
  });
}

export function getRecentItems(hours = 24): TrendItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `
    SELECT * FROM items
    WHERE first_seen_at >= datetime('now', '-${hours} hours')
       OR updated_at >= datetime('now', '-${hours} hours')
    ORDER BY score DESC
    LIMIT 50
  `,
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const row = r as Record<string, string | number | null>;
    return {
      id: String(row.id),
      source: String(row.source) as TrendItem['source'],
      title: String(row.title),
      url: String(row.url),
      description: row.description ? String(row.description) : undefined,
      score: Number(row.score),
      tags: row.tags ? (JSON.parse(String(row.tags)) as string[]) : undefined,
      metadata: row.metadata
        ? (JSON.parse(String(row.metadata)) as Record<string, unknown>)
        : undefined,
    };
  });
}

export function saveDigest(content: string, itemCount: number): void {
  const db = getDb();
  db.prepare('INSERT INTO digests (content, item_count) VALUES (?, ?)').run(content, itemCount);
}
