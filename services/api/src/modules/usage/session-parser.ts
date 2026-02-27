import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';

const logger = new Logger('SessionParser');

interface SessionTokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

interface MessageUsage {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  totalTokens?: number;
}

interface JournalMessage {
  role?: string;
  usage?: MessageUsage;
  content?: string | ContentBlock[];
}

export interface ConversationStats {
  totalMessages: number;
  userMessages: number;
  assistantMessages: number;
  uniqueUsers: number;
  sessions: number;
  lastActiveAt: string | null;
}

interface SessionIndexEntry {
  sessionId?: string;
  [key: string]: unknown;
}

interface ContentBlock {
  type?: string;
  text?: string;
}

interface JournalEntry {
  type?: string;
  timestamp?: string;
  message?: JournalMessage;
}

/** Extract plain text from message content (string or array of content blocks). */
function extractText(content: string | ContentBlock[] | undefined): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  return content
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text!)
    .join('\n');
}

/** Parse OpenClaw session JSONL files to extract conversation statistics. */
export function parseConversationStats(volumePath: string): ConversationStats | null {
  const sessionsDir = join(volumePath, 'agents', 'main', 'sessions');
  const sessionsPath = join(sessionsDir, 'sessions.json');

  try {
    // Collect session IDs from the active index (if it exists)
    const sessionIds = new Set<string>();
    try {
      const raw = readFileSync(sessionsPath, 'utf-8');
      const data = JSON.parse(raw) as Record<string, SessionIndexEntry>;
      for (const entry of Object.values(data)) {
        if (entry.sessionId) {
          sessionIds.add(entry.sessionId);
        }
      }
    } catch {
      // sessions.json may not exist after a restart — that's fine,
      // we'll still count messages from rotated JSONL files below.
    }

    // Find all JSONL files — active (.jsonl) and rotated (.jsonl.reset.*)
    const allFiles = readdirSync(sessionsDir).filter(
      (f) => f.endsWith('.jsonl') || f.includes('.jsonl.reset.'),
    );

    if (allFiles.length === 0 && sessionIds.size === 0) {
      return {
        totalMessages: 0,
        userMessages: 0,
        assistantMessages: 0,
        uniqueUsers: 0,
        sessions: 0,
        lastActiveAt: null,
      };
    }

    // Build the set of files to parse: active sessions + all rotated files
    const filesToParse = new Set<string>();
    for (const sessionId of sessionIds) {
      filesToParse.add(`${sessionId}.jsonl`);
    }
    for (const f of allFiles) {
      if (f.includes('.jsonl.reset.')) {
        filesToParse.add(f);
      }
    }

    // Count unique sessions: active sessions + unique session IDs from rotated file names
    const allSessionIds = new Set(sessionIds);
    for (const f of allFiles) {
      // Rotated files: <sessionId>.jsonl.reset.<timestamp>
      const match = /^([0-9a-f-]{36})\.jsonl\.reset\./.exec(f);
      if (match) {
        allSessionIds.add(match[1]);
      }
    }

    let totalMessages = 0;
    let userMessages = 0;
    let assistantMessages = 0;
    const senders = new Set<string>();
    let lastActiveAt: string | null = null;

    const senderRegex = /"sender"\s*:\s*"([^"]+)"/;
    const labelRegex = /"label"\s*:\s*"([^"]+)"/;

    for (const file of filesToParse) {
      const filePath = join(sessionsDir, file);
      let lines: string[];
      try {
        lines = readFileSync(filePath, 'utf-8').split('\n').filter(Boolean);
      } catch {
        continue;
      }

      for (const line of lines) {
        let entry: JournalEntry;
        try {
          entry = JSON.parse(line) as JournalEntry;
        } catch {
          continue;
        }

        if (entry.timestamp) {
          if (!lastActiveAt || entry.timestamp > lastActiveAt) {
            lastActiveAt = entry.timestamp;
          }
        }

        if (entry.type !== 'message' || !entry.message?.role) continue;

        totalMessages++;

        if (entry.message.role === 'user') {
          userMessages++;
          const text = extractText(entry.message.content);
          const labelMatch = labelRegex.exec(text);
          if (labelMatch) {
            senders.add(labelMatch[1]);
          } else {
            const senderMatch = senderRegex.exec(text);
            if (senderMatch) {
              senders.add(senderMatch[1]);
            }
          }
        } else if (entry.message.role === 'assistant') {
          assistantMessages++;
        }
      }
    }

    return {
      totalMessages,
      userMessages,
      assistantMessages,
      uniqueUsers: senders.size,
      sessions: allSessionIds.size,
      lastActiveAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('ENOENT')) {
      logger.warn(`Failed to parse conversation stats at ${sessionsDir}: ${message}`);
    }
    return null;
  }
}

/** Parse OpenClaw JSONL journal files to extract total token usage. */
export function parseSessionsFile(volumePath: string): SessionTokenUsage | null {
  const sessionsDir = join(volumePath, 'agents', 'main', 'sessions');

  try {
    // Find all JSONL files — active (.jsonl) and rotated (.jsonl.reset.*)
    const files = readdirSync(sessionsDir).filter(
      (f) => f.endsWith('.jsonl') || f.includes('.jsonl.reset.'),
    );

    if (files.length === 0) return null;

    let totalInput = 0;
    let totalOutput = 0;
    let totalCacheRead = 0;
    let totalCacheWrite = 0;
    let skippedLines = 0;

    for (const file of files) {
      const filePath = join(sessionsDir, file);
      let content: string;
      try {
        content = readFileSync(filePath, 'utf-8');
      } catch {
        continue;
      }

      for (const line of content.split('\n')) {
        if (!line) continue;
        try {
          const entry = JSON.parse(line) as JournalEntry;
          if (
            entry.type === 'message' &&
            entry.message?.role === 'assistant' &&
            entry.message.usage
          ) {
            totalInput += entry.message.usage.input ?? 0;
            totalOutput += entry.message.usage.output ?? 0;
            totalCacheRead += entry.message.usage.cacheRead ?? 0;
            totalCacheWrite += entry.message.usage.cacheWrite ?? 0;
          }
        } catch {
          skippedLines++;
          continue;
        }
      }
    }

    if (skippedLines > 0) {
      logger.warn(
        `Skipped ${skippedLines} malformed JSONL line(s) in ${sessionsDir} — token usage from these lines is not counted`,
      );
    }

    return {
      inputTokens: totalInput,
      outputTokens: totalOutput,
      cacheReadTokens: totalCacheRead,
      cacheWriteTokens: totalCacheWrite,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('ENOENT')) {
      logger.warn(`Failed to parse session JSONL files at ${sessionsDir}: ${message}`);
    }
    return null;
  }
}
