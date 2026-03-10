import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import Database from 'better-sqlite3';

const logger = new Logger('SessionParser');

export interface ConversationStats {
  totalMessages: number;
  userMessages: number;
  assistantMessages: number;
  uniqueUsers: number;
  sessions: number;
  lastActiveAt: string | null;
}

/**
 * Parse ZeroClaw brain.db to extract conversation statistics.
 *
 * Memory keys follow the pattern:
 *   <platform>_<username>_<platform>_<userId>_<msgId>  (e.g. telegram_Kaon_88_telegram_561250562_778)
 *   webhook_msg_<uuid>
 *
 * Each memory entry represents one conversation turn.
 */
export function parseConversationStats(volumePath: string): ConversationStats | null {
  const dbPath = join(volumePath, 'workspace', 'memory', 'brain.db');

  if (!existsSync(dbPath)) {
    return null;
  }

  let db: Database.Database | null = null;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });

    // Count total message turns (each memory = one user message + bot response)
    const countRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM memories WHERE category = 'conversation'")
      .get() as { cnt: number } | undefined;

    const totalTurns = countRow?.cnt ?? 0;
    if (totalTurns === 0) {
      return {
        totalMessages: 0,
        userMessages: 0,
        assistantMessages: 0,
        uniqueUsers: 0,
        sessions: 0,
        lastActiveAt: null,
      };
    }

    // Extract unique users from key patterns: <platform>_<username>_<platform>_<userId>_<msgId>
    const rows = db
      .prepare(
        "SELECT DISTINCT key FROM memories WHERE category = 'conversation' AND key NOT LIKE 'webhook_%'",
      )
      .all() as { key: string }[];

    const users = new Set<string>();
    for (const row of rows) {
      // Pattern: telegram_Username_telegram_12345_678
      // Extract the user identifier (platform + userId)
      const match = /^(\w+?)_(.+?)_\1_(\d+)_\d+$/.exec(row.key);
      if (match) {
        users.add(`${match[1]}_${match[3]}`); // e.g. telegram_561250562
      }
    }

    // Count distinct session_ids (ZeroClaw may group conversations into sessions)
    const sessionRow = db
      .prepare(
        "SELECT COUNT(DISTINCT session_id) AS cnt FROM memories WHERE session_id IS NOT NULL AND session_id != ''",
      )
      .get() as { cnt: number } | undefined;

    // If no explicit sessions, count unique date-based session groups
    let sessions = sessionRow?.cnt ?? 0;
    if (sessions === 0) {
      const dateRow = db
        .prepare(
          "SELECT COUNT(DISTINCT DATE(created_at)) AS cnt FROM memories WHERE category = 'conversation'",
        )
        .get() as { cnt: number } | undefined;
      sessions = dateRow?.cnt ?? 1;
    }

    // Last active timestamp
    const lastRow = db
      .prepare(
        "SELECT MAX(updated_at) AS last_active FROM memories WHERE category = 'conversation'",
      )
      .get() as { last_active: string | null } | undefined;

    return {
      totalMessages: totalTurns * 2, // each turn = user message + assistant response
      userMessages: totalTurns,
      assistantMessages: totalTurns,
      uniqueUsers: Math.max(users.size, 1), // at least 1 if there are messages
      sessions,
      lastActiveAt: lastRow?.last_active ?? null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('ENOENT')) {
      logger.warn(`Failed to parse conversation stats from ${dbPath}: ${message}`);
    }
    return null;
  } finally {
    db?.close();
  }
}
