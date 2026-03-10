import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import type { AppConfig } from '../../config/configuration.js';

export interface SessionTokenUsage {
  inputTokens: number;
  outputTokens: number;
}

interface TraceEntry {
  timestamp?: string;
  event_type?: string;
  payload?: {
    input_tokens?: number;
    output_tokens?: number;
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
    const tracePath = join(
      dataDir,
      deploymentId,
      '.zeroclaw',
      'workspace',
      'state',
      'runtime-trace.jsonl',
    );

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
      let latestTimestamp: string | null = null;

      for (const line of lines) {
        let entry: TraceEntry;
        try {
          entry = JSON.parse(line) as TraceEntry;
        } catch {
          continue;
        }

        if (entry.event_type !== 'llm_response' || !entry.payload) continue;

        // Skip entries at or before the watermark
        if (watermark && entry.timestamp && entry.timestamp <= watermark) continue;

        inputTokens += entry.payload.input_tokens ?? 0;
        outputTokens += entry.payload.output_tokens ?? 0;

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

      if (inputTokens === 0 && outputTokens === 0) return null;

      return { inputTokens, outputTokens };
    } catch (error) {
      this.logger.warn(
        `Failed to read usage from ${tracePath}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }
}
