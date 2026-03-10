import { Injectable, Logger } from '@nestjs/common';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaService } from '../../prisma/prisma.service.js';

interface TraceEvent {
  type: string;
  turn_id?: string;
  timestamp?: string;
  content_preview?: string;
  sender?: string;
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  duration_ms?: number;
  raw_response?: string;
  tool_name?: string;
  arguments?: string;
  output?: string;
  success?: boolean;
  tool_call_count?: number;
  total_elapsed_ms?: number;
  content?: string;
}

interface TurnAggregate {
  turnId: string;
  timestamp: string;
  sender: string;
  userMessage: string;
  botResponse: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  toolCalls: {
    tool: string;
    arguments: string;
    output: string;
    success: boolean;
    durationMs: number;
  }[];
  iterations: number;
  success: boolean;
}

@Injectable()
export class TraceArchiverService {
  private readonly logger = new Logger(TraceArchiverService.name);

  /** Watermark: last archived turn_id per deployment to avoid re-processing. */
  private readonly watermarks = new Map<string, string>();

  constructor(private readonly prisma: PrismaService) {}

  /** Archive completed turns from runtime-trace.jsonl into the session_turns table. */
  async archiveTurns(deploymentId: string, volumePath: string): Promise<number> {
    const tracePath = join(volumePath, '.zeroclaw', 'workspace', 'state', 'runtime-trace.jsonl');
    if (!existsSync(tracePath)) return 0;

    let content: string;
    try {
      content = readFileSync(tracePath, 'utf-8');
    } catch {
      return 0;
    }

    const lines = content.split('\n').filter(Boolean);
    if (lines.length === 0) return 0;

    // Parse all events
    const events: TraceEvent[] = [];
    for (const line of lines) {
      try {
        events.push(JSON.parse(line) as TraceEvent);
      } catch {
        continue;
      }
    }

    // Group by turn_id
    const turnEvents = new Map<string, TraceEvent[]>();
    for (const event of events) {
      if (!event.turn_id) continue;
      const existing = turnEvents.get(event.turn_id);
      if (existing) {
        existing.push(event);
      } else {
        turnEvents.set(event.turn_id, [event]);
      }
    }

    // Skip already-archived turns (watermark)
    const watermark = this.watermarks.get(deploymentId);

    // Aggregate complete turns
    const completeTurns: TurnAggregate[] = [];
    for (const [turnId, turnEvts] of turnEvents) {
      // Skip turns before the watermark
      if (watermark && turnId <= watermark) continue;

      // A turn is complete when it has both inbound and final response/outbound
      const inbound = turnEvts.find((e) => e.type === 'channel_message_inbound');
      const finalResp = turnEvts.find(
        (e) => e.type === 'turn_final_response' || e.type === 'channel_message_outbound',
      );
      if (!inbound || !finalResp) continue;

      const llmResp = turnEvts.find((e) => e.type === 'llm_response');
      const toolStarts = turnEvts.filter((e) => e.type === 'tool_call_start');
      const toolResults = turnEvts.filter((e) => e.type === 'tool_call_result');

      const toolCalls = toolStarts.map((start, i) => {
        const result = toolResults[i];
        return {
          tool: start.tool_name ?? 'unknown',
          arguments: start.arguments ?? '',
          output: result?.output ?? '',
          success: result?.success ?? true,
          durationMs: result?.duration_ms ?? 0,
        };
      });

      const outbound = turnEvts.find((e) => e.type === 'channel_message_outbound');

      completeTurns.push({
        turnId,
        timestamp: inbound.timestamp ?? new Date().toISOString(),
        sender: inbound.sender ?? 'unknown',
        userMessage: inbound.content_preview ?? '',
        botResponse: finalResp.content ?? finalResp.raw_response ?? '',
        model: llmResp?.model ?? 'unknown',
        inputTokens: llmResp?.input_tokens ?? 0,
        outputTokens: llmResp?.output_tokens ?? 0,
        durationMs: outbound?.total_elapsed_ms ?? llmResp?.duration_ms ?? 0,
        toolCalls,
        iterations: llmResp?.tool_call_count ? llmResp.tool_call_count + 1 : 1,
        success: finalResp.success !== false,
      });
    }

    if (completeTurns.length === 0) return 0;

    // Upsert into database
    let archived = 0;
    for (const turn of completeTurns) {
      try {
        await this.prisma.sessionTurn.upsert({
          where: {
            deploymentId_turnId: {
              deploymentId,
              turnId: turn.turnId,
            },
          },
          create: {
            deploymentId,
            turnId: turn.turnId,
            timestamp: new Date(turn.timestamp),
            sender: turn.sender,
            userMessage: turn.userMessage,
            botResponse: turn.botResponse,
            model: turn.model,
            inputTokens: turn.inputTokens,
            outputTokens: turn.outputTokens,
            durationMs: turn.durationMs,
            toolCalls: turn.toolCalls,
            iterations: turn.iterations,
            success: turn.success,
          },
          update: {
            botResponse: turn.botResponse,
            outputTokens: turn.outputTokens,
            durationMs: turn.durationMs,
            toolCalls: turn.toolCalls,
            iterations: turn.iterations,
            success: turn.success,
          },
        });
        archived++;
      } catch (error) {
        this.logger.warn(
          `Failed to archive turn ${turn.turnId} for deployment ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // Update watermark to the last archived turn
    const lastTurn = completeTurns[completeTurns.length - 1];
    if (lastTurn) {
      this.watermarks.set(deploymentId, lastTurn.turnId);
    }

    if (archived > 0) {
      this.logger.log(`Archived ${archived} turn(s) for deployment ${deploymentId}`);
    }

    return archived;
  }

  /** Read unarchived turns from the trace file (for live display before next cron run). */
  readLiveTurns(volumePath: string, archivedTurnIds: Set<string>): TurnAggregate[] {
    const tracePath = join(volumePath, '.zeroclaw', 'workspace', 'state', 'runtime-trace.jsonl');
    if (!existsSync(tracePath)) return [];

    let content: string;
    try {
      content = readFileSync(tracePath, 'utf-8');
    } catch {
      return [];
    }

    const lines = content.split('\n').filter(Boolean);
    const events: TraceEvent[] = [];
    for (const line of lines) {
      try {
        events.push(JSON.parse(line) as TraceEvent);
      } catch {
        continue;
      }
    }

    const turnEvents = new Map<string, TraceEvent[]>();
    for (const event of events) {
      if (!event.turn_id) continue;
      const existing = turnEvents.get(event.turn_id);
      if (existing) {
        existing.push(event);
      } else {
        turnEvents.set(event.turn_id, [event]);
      }
    }

    const liveTurns: TurnAggregate[] = [];
    for (const [turnId, turnEvts] of turnEvents) {
      if (archivedTurnIds.has(turnId)) continue;

      const inbound = turnEvts.find((e) => e.type === 'channel_message_inbound');
      const finalResp = turnEvts.find(
        (e) => e.type === 'turn_final_response' || e.type === 'channel_message_outbound',
      );
      if (!inbound || !finalResp) continue;

      const llmResp = turnEvts.find((e) => e.type === 'llm_response');
      const toolStarts = turnEvts.filter((e) => e.type === 'tool_call_start');
      const toolResults = turnEvts.filter((e) => e.type === 'tool_call_result');

      const toolCalls = toolStarts.map((start, i) => {
        const result = toolResults[i];
        return {
          tool: start.tool_name ?? 'unknown',
          arguments: start.arguments ?? '',
          output: result?.output ?? '',
          success: result?.success ?? true,
          durationMs: result?.duration_ms ?? 0,
        };
      });

      const outbound = turnEvts.find((e) => e.type === 'channel_message_outbound');

      liveTurns.push({
        turnId,
        timestamp: inbound.timestamp ?? new Date().toISOString(),
        sender: inbound.sender ?? 'unknown',
        userMessage: inbound.content_preview ?? '',
        botResponse: finalResp.content ?? finalResp.raw_response ?? '',
        model: llmResp?.model ?? 'unknown',
        inputTokens: llmResp?.input_tokens ?? 0,
        outputTokens: llmResp?.output_tokens ?? 0,
        durationMs: outbound?.total_elapsed_ms ?? llmResp?.duration_ms ?? 0,
        toolCalls,
        iterations: llmResp?.tool_call_count ? llmResp.tool_call_count + 1 : 1,
        success: finalResp.success !== false,
      });
    }

    return liveTurns;
  }
}
