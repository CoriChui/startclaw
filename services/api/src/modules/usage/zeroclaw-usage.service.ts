import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import type { AppConfig } from '../../config/configuration.js';

export interface SessionTokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  webRequests: number;
  imageGenerations: number;
}

interface TraceEntry {
  timestamp?: string;
  event_type?: string;
  payload?: {
    input_tokens?: number;
    output_tokens?: number;
    cached_input_tokens?: number;
    cache_write_tokens?: number;
    tool?: string;
    arguments?: string;
  };
}

@Injectable()
export class ZeroClawUsageService {
  private readonly logger = new Logger(ZeroClawUsageService.name);

  /** Tracks the last-collected timestamp per deployment to avoid double-counting. */
  private readonly watermarks = new Map<string, string>();

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  /**
   * Read token usage delta from ZeroClaw's runtime-trace.jsonl since last collection.
   *
   * Only counts llm_response entries newer than the last watermark. This is safe
   * with rolling trace mode — old entries being evicted can't cause overcounting
   * because we only ever look forward from the watermark.
   */
  readUsageDelta(deploymentId: string): SessionTokenUsage | null {
    const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true });
    const tracePath = join(dataDir, deploymentId, 'workspace', 'state', 'runtime-trace.jsonl');

    if (!existsSync(tracePath)) {
      return null;
    }

    try {
      const content = readFileSync(tracePath, 'utf-8');
      const lines = content.split('\n').filter(Boolean);

      const watermark = this.watermarks.get(deploymentId);
      const isFirstRead = watermark === undefined;
      let inputTokens = 0;
      let outputTokens = 0;
      let cachedInputTokens = 0;
      let cacheWriteTokens = 0;
      let webRequests = 0;
      let imageGenerations = 0;
      let latestTimestamp: string | null = null;

      for (const line of lines) {
        let entry: TraceEntry;
        try {
          entry = JSON.parse(line) as TraceEntry;
        } catch {
          continue;
        }

        // Skip entries at or before the watermark
        if (watermark && entry.timestamp && entry.timestamp <= watermark) continue;

        if (entry.event_type === 'llm_response' && entry.payload) {
          inputTokens += entry.payload.input_tokens ?? 0;
          outputTokens += entry.payload.output_tokens ?? 0;
          cachedInputTokens += entry.payload.cached_input_tokens ?? 0;
          cacheWriteTokens += entry.payload.cache_write_tokens ?? 0;
        }

        // Count web requests and image generations from http_request tool calls
        if (entry.event_type === 'tool_call_start' && entry.payload?.tool === 'http_request') {
          const args = entry.payload.arguments ?? '';
          if (args.includes('/image-generate')) {
            imageGenerations++;
          } else if (args.includes('playwright') || args.includes('/read')) {
            webRequests++;
          }
        }

        if (entry.timestamp && (!latestTimestamp || entry.timestamp > latestTimestamp)) {
          latestTimestamp = entry.timestamp;
        }
      }

      // Advance watermark to the latest entry we processed
      if (latestTimestamp) {
        this.watermarks.set(deploymentId, latestTimestamp);
      }

      // On the first read after a restart, entries were already counted before the restart.
      // Advance the watermark without returning a delta to prevent double-billing.
      if (isFirstRead) return null;

      if (inputTokens === 0 && outputTokens === 0 && webRequests === 0 && imageGenerations === 0)
        return null;

      return {
        inputTokens,
        outputTokens,
        cachedInputTokens,
        cacheWriteTokens,
        webRequests,
        imageGenerations,
      };
    } catch (error) {
      this.logger.warn(
        `Failed to read usage from ${tracePath}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  /**
   * Purge stale 'daily' and 'conversation' memories older than maxAgeHours.
   *
   * Bots accumulate "site X is blocked" and old conversation memories that
   * poison future attempts. This runs alongside usage collection to keep
   * the memory database clean without requiring ZeroClaw code changes.
   */
  async purgeStaleMemories(deploymentId: string, maxAgeHours = 24): Promise<number> {
    const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true });
    const dbPath = join(dataDir, deploymentId, 'workspace', 'memory', 'brain.db');

    if (!existsSync(dbPath)) return 0;

    try {
      // Use better-sqlite3 directly instead of shelling out to sqlite3 CLI
      // (sqlite3 binary is not installed in the API container)
      const { default: Database } = await import('better-sqlite3');
      const db = new Database(dbPath);
      try {
        const cutoff = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000).toISOString();
        const result = db
          .prepare(
            `DELETE FROM memories WHERE category IN ('daily', 'conversation') AND created_at < ?`,
          )
          .run(cutoff);
        const purged = result.changes;
        if (purged > 0) {
          this.logger.log(`Purged ${purged} stale memories for deployment ${deploymentId}`);
        }
        return purged;
      } finally {
        db.close();
      }
    } catch (error) {
      this.logger.warn(
        `Failed to purge memories for ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 0;
    }
  }
}
