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
    `);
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
