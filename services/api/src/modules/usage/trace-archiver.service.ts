import { Injectable, Logger } from '@nestjs/common';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaService } from '../../prisma/prisma.service.js';

interface TraceEvent {
  /** Event type — ZeroClaw uses `event_type`, not `type`. */
  event_type: string;
  turn_id?: string;
  timestamp?: string;
  channel?: string;
  /** Payload fields (ZeroClaw nests most data under `payload`). */
  payload?: {
    content_preview?: string;
    sender?: string;
    reply_target?: string;
    message_id?: string;
    model?: string;
    input_tokens?: number;
    output_tokens?: number;
    cached_input_tokens?: number;
    duration_ms?: number;
    tool_call_count?: number;
    total_elapsed_ms?: number;
    text?: string;
    content?: string;
    raw_response?: string;
    tool?: string;
    tool_name?: string;
    arguments?: string;
    output?: string;
    success?: boolean;
  };
  /** Sender ID for shared bot per-user tracking. */
  sender_id?: string;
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
    const tracePath = join(volumePath, 'workspace', 'state', 'runtime-trace.jsonl');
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

    // Build turns by grouping sequential events.
    // Inbound/outbound events lack turn_id, so we track by sequence:
    // channel_message_inbound → [llm_request, llm_response, tool_*...] (with turn_id) → channel_message_outbound
    const completeTurns: TurnAggregate[] = [];
    const watermark = this.watermarks.get(deploymentId);
    let currentInbound: TraceEvent | null = null;
    let currentTurnId: string | null = null;
    const currentTurnEvents: TraceEvent[] = [];

    const flushTurn = () => {
      if (!currentInbound || !currentTurnId || currentTurnEvents.length === 0) {
        currentInbound = null;
        currentTurnId = null;
        currentTurnEvents.length = 0;
        return;
      }

      if (watermark && currentTurnId <= watermark) {
        currentInbound = null;
        currentTurnId = null;
        currentTurnEvents.length = 0;
        return;
      }

      const p = currentInbound.payload;
      const llmResp = currentTurnEvents.find((e) => e.event_type === 'llm_response');
      const finalResp = currentTurnEvents.find((e) => e.event_type === 'turn_final_response');
      const toolStarts = currentTurnEvents.filter((e) => e.event_type === 'tool_call_start');
      const toolResults = currentTurnEvents.filter((e) => e.event_type === 'tool_call_result');

      const toolCalls = toolStarts.map((start, i) => {
        const result = toolResults[i];
        return {
          tool: start.payload?.tool ?? start.payload?.tool_name ?? 'unknown',
          arguments: start.payload?.arguments ?? '',
          output: result?.payload?.output ?? '',
          success: result?.payload?.success !== false,
          durationMs: result?.payload?.duration_ms ?? 0,
        };
      });

      completeTurns.push({
        turnId: currentTurnId,
        timestamp: currentInbound.timestamp ?? new Date().toISOString(),
        sender: p?.sender ?? 'unknown',
        userMessage: p?.content_preview ?? '',
        botResponse:
          finalResp?.payload?.text ??
          finalResp?.payload?.content ??
          finalResp?.payload?.raw_response ??
          '',
        model: llmResp?.payload?.model ?? 'unknown',
        inputTokens: llmResp?.payload?.input_tokens ?? 0,
        outputTokens: llmResp?.payload?.output_tokens ?? 0,
        durationMs: llmResp?.payload?.duration_ms ?? 0,
        toolCalls,
        iterations: llmResp?.payload?.tool_call_count ? llmResp.payload.tool_call_count + 1 : 1,
        success: finalResp?.payload?.success !== false,
      });

      currentInbound = null;
      currentTurnId = null;
      currentTurnEvents.length = 0;
    };

    for (const event of events) {
      const et = event.event_type;

      if (et === 'channel_message_inbound') {
        // Start of a new turn — flush any previous incomplete turn
        flushTurn();
        currentInbound = event;
      } else if (et === 'channel_message_outbound') {
        // End of turn — flush
        flushTurn();
      } else if (event.turn_id) {
        // Middle events (llm_request, llm_response, tool_call_*, turn_final_response)
        if (!currentTurnId) currentTurnId = event.turn_id;
        currentTurnEvents.push(event);
      }
    }
    // Flush any remaining turn
    flushTurn();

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
    const tracePath = join(volumePath, 'workspace', 'state', 'runtime-trace.jsonl');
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

    const liveTurns: TurnAggregate[] = [];
    let curInbound: TraceEvent | null = null;
    let curTurnId: string | null = null;
    const curEvents: TraceEvent[] = [];

    const flush = () => {
      if (curInbound && curTurnId && curEvents.length > 0 && !archivedTurnIds.has(curTurnId)) {
        const p = curInbound.payload;
        const llmResp = curEvents.find((e) => e.event_type === 'llm_response');
        const finalResp = curEvents.find((e) => e.event_type === 'turn_final_response');
        const toolStarts = curEvents.filter((e) => e.event_type === 'tool_call_start');
        const toolResults = curEvents.filter((e) => e.event_type === 'tool_call_result');

        const toolCalls = toolStarts.map((start, i) => {
          const result = toolResults[i];
          return {
            tool: start.payload?.tool ?? start.payload?.tool_name ?? 'unknown',
            arguments: start.payload?.arguments ?? '',
            output: result?.payload?.output ?? '',
            success: result?.payload?.success !== false,
            durationMs: result?.payload?.duration_ms ?? 0,
          };
        });

        liveTurns.push({
          turnId: curTurnId,
          timestamp: curInbound.timestamp ?? new Date().toISOString(),
          sender: p?.sender ?? 'unknown',
          userMessage: p?.content_preview ?? '',
          botResponse:
            finalResp?.payload?.text ??
            finalResp?.payload?.content ??
            finalResp?.payload?.raw_response ??
            '',
          model: llmResp?.payload?.model ?? 'unknown',
          inputTokens: llmResp?.payload?.input_tokens ?? 0,
          outputTokens: llmResp?.payload?.output_tokens ?? 0,
          durationMs: llmResp?.payload?.duration_ms ?? 0,
          toolCalls,
          iterations: llmResp?.payload?.tool_call_count ? llmResp.payload.tool_call_count + 1 : 1,
          success: finalResp?.payload?.success !== false,
        });
      }
      curInbound = null;
      curTurnId = null;
      curEvents.length = 0;
    };

    for (const event of events) {
      const et = event.event_type;
      if (et === 'channel_message_inbound') {
        flush();
        curInbound = event;
      } else if (et === 'channel_message_outbound') {
        flush();
      } else if (event.turn_id) {
        if (!curTurnId) curTurnId = event.turn_id;
        curEvents.push(event);
      }
    }
    flush();

    return liveTurns;
  }
}
