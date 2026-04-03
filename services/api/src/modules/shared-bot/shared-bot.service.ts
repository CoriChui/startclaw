import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaService } from '../../prisma/prisma.service.js';
import { RedisService } from '../../common/redis.service.js';
import { ZeroClawConfigService } from '../deployments/zeroclaw-config.service.js';
import type { AppConfig } from '../../config/configuration.js';

const PAIRING_TOKEN_TTL = 600; // 10 minutes
const SHARED_BOT_DATA_DIR = './data/shared-bot';

@Injectable()
export class SharedBotService implements OnModuleInit {
  private readonly logger = new Logger(SharedBotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly zeroClawConfig: ZeroClawConfigService,
  ) {}

  onModuleInit(): void {
    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    try {
      this.zeroClawConfig.setupSharedBot(dataDir);
    } catch (e) {
      this.logger.warn(`Shared bot setup skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private get botUsername(): string {
    return this.configService.get('sharedBotUsername', { infer: true });
  }

  /** Generate a one-time pairing token stored in Redis. */
  async generatePairingToken(userId: string): Promise<string> {
    const token = randomBytes(16).toString('hex');
    await this.redis.set(`pairing_token:${token}`, userId, PAIRING_TOKEN_TTL);
    this.logger.log(`Pairing token generated for user ${userId}`);
    return token;
  }

  /** Get deep link for a user. Generates token if needed. */
  async getDeepLink(userId: string): Promise<{ deepLink: string; token: string }> {
    const token = await this.generatePairingToken(userId);
    return {
      deepLink: `https://t.me/${this.botUsername}?start=auth_${token}`,
      token,
    };
  }

  /** Get pairing status for a user. */
  async getPairingStatus(userId: string): Promise<{
    paired: boolean;
    chatId: string | null;
  }> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    return {
      paired: !!pairing,
      chatId: pairing?.chatId ?? null,
    };
  }

  /** Persist pairing from ZeroClaw callback. */
  async persistPairing(userId: string, chatId: string): Promise<void> {
    await this.prisma.telegramPairing.upsert({
      where: { chatId },
      create: { userId, chatId },
      update: { userId, active: true, pairedAt: new Date() },
    });
    this.logger.log(`Pairing persisted: user ${userId} → chat ${chatId}`);
  }

  /** Revoke pairing — called on subscription cancellation. */
  async revokePairing(userId: string): Promise<void> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) return;

    await this.redis.del(`allowed:${pairing.chatId}`);
    await this.redis.del(`pairing:${pairing.chatId}`);
    await this.prisma.telegramPairing.update({
      where: { id: pairing.id },
      data: { active: false },
    });
    this.logger.log(`Pairing revoked for user ${userId} (chat ${pairing.chatId})`);
  }

  /** Store Composio entity ID for a user's Telegram chat. */
  async setComposioEntity(userId: string, entityId: string): Promise<void> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (pairing) {
      await this.redis.set(`composio:${pairing.chatId}`, entityId, 3600);
    }
  }

  /** Get usage summary with subscription limit info. */
  async getUsageSummary(userId: string): Promise<{
    messageCount: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    limitUsd: number;
    bonusLimitUsd: number;
    usagePercent: number;
    subscription: {
      status: string;
      cancelAtPeriodEnd: boolean;
      cancelAt: string | null;
      currentPeriodEnd: string;
    } | null;
  }> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });

    // Find the user's shared bot subscription. Primary lookup is deploymentId=null (correct).
    // Fallback: any active subscription for the user, in case the webhook incorrectly linked
    // the subscription to an old deployment (race condition before type='shared' fix was applied).
    const ACTIVE_STATUSES = ['active', 'past_due', 'trialing', 'incomplete'] as const;
    let sub = await this.prisma.subscription.findFirst({
      where: {
        userId,
        deploymentId: null,
        status: { in: [...ACTIVE_STATUSES] },
      },
    });
    if (!sub) {
      sub = await this.prisma.subscription.findFirst({
        where: { userId, status: { in: [...ACTIVE_STATUSES] } },
        orderBy: { createdAt: 'desc' },
      });
    }

    const baseLimit = 3;
    const bonusLimit = sub?.bonusLimitUsd ?? 0;
    const totalLimit = baseLimit + bonusLimit;

    if (!pairing) {
      return {
        messageCount: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        limitUsd: totalLimit,
        bonusLimitUsd: bonusLimit,
        usagePercent: 0,
        subscription: sub
          ? {
              status: sub.status,
              cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
              cancelAt: sub.cancelAt?.toISOString() ?? null,
              currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
            }
          : null,
      };
    }

    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    const costsPath = join(dataDir, 'workspace', 'state', 'costs.jsonl');

    const senderIds = this.resolveSenderAliases(dataDir, pairing.chatId);

    let messageCount = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let estimatedCostUsd = 0;

    // Only count costs within the current billing period
    const periodStart = sub?.currentPeriodStart ?? new Date(0);

    // Haiku pricing: $0.80/M input, $4/M output
    const INPUT_COST_PER_TOKEN = 0.8 / 1_000_000;
    const OUTPUT_COST_PER_TOKEN = 4.0 / 1_000_000;

    try {
      const content = readFileSync(costsPath, 'utf-8');
      for (const line of content.split('\n').filter(Boolean)) {
        try {
          const record = JSON.parse(line) as Record<string, unknown>;
          const usage = (record.usage ?? record) as Record<string, unknown>;

          // Only count records with a matching sender_id (chatId or username)
          const senderId = (record.sender_id ?? usage.sender_id) as string | undefined;
          if (!senderId) continue;
          if (!senderIds.has(senderId)) continue;

          const ts = (usage.timestamp ?? record.timestamp) as string | undefined;
          if (ts && new Date(ts) < periodStart) continue;

          const inTok = (usage.input_tokens as number) || 0;
          const outTok = (usage.output_tokens as number) || 0;

          messageCount++;
          inputTokens += inTok;
          outputTokens += outTok;

          // Use reported cost if non-zero, otherwise calculate from tokens
          const reportedCost = (usage.cost_usd as number) || (usage.total_cost_usd as number) || 0;
          estimatedCostUsd +=
            reportedCost > 0
              ? reportedCost
              : inTok * INPUT_COST_PER_TOKEN + outTok * OUTPUT_COST_PER_TOKEN;
        } catch {
          /* skip malformed lines */
        }
      }
    } catch {
      /* file may not exist yet */
    }

    return {
      messageCount,
      inputTokens,
      outputTokens,
      estimatedCostUsd,
      limitUsd: totalLimit,
      bonusLimitUsd: bonusLimit,
      usagePercent: totalLimit > 0 ? (estimatedCostUsd / totalLimit) * 100 : 0,
      subscription: sub
        ? {
            status: sub.status,
            cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
            cancelAt: sub.cancelAt?.toISOString() ?? null,
            currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
          }
        : null,
    };
  }

  /** Get daily usage history for a shared bot user. */
  async getUsageHistory(
    userId: string,
  ): Promise<{ date: string; cost: number; messages: number }[]> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) return [];

    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    const costsPath = join(dataDir, 'workspace', 'state', 'costs.jsonl');

    // Resolve sender aliases (same as getUsageSummary)
    const senderIds = new Set<string>([pairing.chatId]);
    try {
      const sessionsDir = join(dataDir, 'workspace', 'sessions');
      for (const f of readdirSync(sessionsDir)) {
        if (f.includes(pairing.chatId) && f.endsWith('.jsonl')) {
          const parts = f.replace('.jsonl', '').split('_');
          const chatIdIdx = parts.indexOf(pairing.chatId);
          if (chatIdIdx >= 0 && chatIdIdx + 1 < parts.length) {
            senderIds.add(parts.slice(chatIdIdx + 1).join('_'));
          }
        }
      }
    } catch {
      /* sessions dir may not exist */
    }

    const daily = new Map<string, { cost: number; messages: number }>();

    try {
      const content = readFileSync(costsPath, 'utf-8');
      const INPUT_COST = 0.8 / 1_000_000;
      const OUTPUT_COST = 4.0 / 1_000_000;

      for (const line of content.split('\n').filter(Boolean)) {
        try {
          const record = JSON.parse(line) as Record<string, unknown>;
          const usage = (record.usage ?? record) as Record<string, unknown>;
          const senderId = (record.sender_id ?? usage.sender_id) as string | undefined;
          if (!senderId || !senderIds.has(senderId)) continue;

          const ts = (usage.timestamp ?? record.timestamp) as string | undefined;
          const date = ts ? ts.slice(0, 10) : new Date().toISOString().slice(0, 10);

          const inTok = (usage.input_tokens as number) || 0;
          const outTok = (usage.output_tokens as number) || 0;
          const reportedCost = (usage.cost_usd as number) || (usage.total_cost_usd as number) || 0;
          const cost = reportedCost > 0 ? reportedCost : inTok * INPUT_COST + outTok * OUTPUT_COST;

          const entry = daily.get(date) ?? { cost: 0, messages: 0 };
          entry.cost += cost;
          entry.messages += 1;
          daily.set(date, entry);
        } catch {
          /* skip malformed lines */
        }
      }
    } catch {
      /* file may not exist yet */
    }

    return Array.from(daily.entries())
      .map(([date, data]) => ({ date, ...data }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Get cron jobs for a shared bot user (filtered by owner_id). */
  async getCronJobs(userId: string): Promise<
    {
      id: string;
      name: string | null;
      expression: string;
      schedule: string | null;
      prompt: string | null;
      enabled: boolean;
      lastRun: string | null;
      nextRun: string | null;
    }[]
  > {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) return [];

    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    const dbPath = join(dataDir, 'workspace', 'cron', 'jobs.db');
    if (!existsSync(dbPath)) return [];

    // Resolve sender aliases (username vs chat_id)
    const senderIds = this.resolveSenderAliases(dataDir, pairing.chatId);

    try {
      const Database = (await import('better-sqlite3')).default;
      const db = new Database(dbPath, { readonly: true });
      try {
        const placeholders = [...senderIds].map(() => '?').join(',');
        const rows = db
          .prepare(
            `SELECT * FROM cron_jobs WHERE owner_id IN (${placeholders}) OR owner_id IS NULL`,
          )
          .all(...senderIds) as Array<{
          id: string;
          name: string | null;
          expression: string;
          schedule: string | null;
          prompt: string | null;
          enabled: number;
          last_run: string | null;
          next_run: string | null;
          owner_id: string | null;
        }>;

        return rows.map((r) => ({
          id: r.id,
          name: r.name,
          expression: r.expression,
          schedule: r.schedule,
          prompt: r.prompt,
          enabled: r.enabled === 1,
          lastRun: r.last_run,
          nextRun: r.next_run,
        }));
      } finally {
        db.close();
      }
    } catch (e) {
      this.logger.warn(
        `Failed to read shared bot cron jobs: ${e instanceof Error ? e.message : String(e)}`,
      );
      return [];
    }
  }

  /** Resolve sender aliases — maps chat_id to usernames found in session filenames. */
  private resolveSenderAliases(dataDir: string, chatId: string): Set<string> {
    const ids = new Set<string>([chatId]);
    try {
      const sessionsDir = join(dataDir, 'workspace', 'sessions');
      for (const f of readdirSync(sessionsDir)) {
        if (f.includes(chatId) && f.endsWith('.jsonl')) {
          const parts = f.replace('.jsonl', '').split('_');
          const idx = parts.indexOf(chatId);
          if (idx >= 0 && idx + 1 < parts.length) {
            ids.add(parts.slice(idx + 1).join('_'));
          }
        }
      }
    } catch {
      /* sessions dir may not exist */
    }
    return ids;
  }

  /** Toggle a cron job's enabled status. Only allows toggling jobs owned by this user. */
  async toggleCronJob(userId: string, jobId: string, enabled: boolean): Promise<boolean> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) return false;

    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    const dbPath = join(dataDir, 'workspace', 'cron', 'jobs.db');
    if (!existsSync(dbPath)) return false;

    const senderIds = this.resolveSenderAliases(dataDir, pairing.chatId);
    const placeholders = [...senderIds].map(() => '?').join(',');

    try {
      const Database = (await import('better-sqlite3')).default;
      const db = new Database(dbPath);
      try {
        // ZeroClaw uses WAL mode — must match to avoid deleting WAL/SHM on close
        db.pragma('journal_mode = WAL');
        db.pragma('busy_timeout = 5000');
        const result = db
          .prepare(
            `UPDATE cron_jobs SET enabled = ? WHERE id = ? AND (owner_id IN (${placeholders}) OR owner_id IS NULL)`,
          )
          .run(enabled ? 1 : 0, jobId, ...senderIds);
        return result.changes > 0;
      } finally {
        db.close();
      }
    } catch (e) {
      this.logger.warn(`Failed to toggle cron job: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** Delete a cron job. Only allows deleting jobs owned by this user. */
  async deleteCronJob(userId: string, jobId: string): Promise<boolean> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) return false;

    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    const dbPath = join(dataDir, 'workspace', 'cron', 'jobs.db');
    if (!existsSync(dbPath)) return false;

    const senderIds = this.resolveSenderAliases(dataDir, pairing.chatId);
    const placeholders = [...senderIds].map(() => '?').join(',');

    try {
      const Database = (await import('better-sqlite3')).default;
      const db = new Database(dbPath);
      try {
        // ZeroClaw uses WAL mode — must match to avoid deleting WAL/SHM on close
        db.pragma('journal_mode = WAL');
        db.pragma('busy_timeout = 5000');
        const result = db
          .prepare(
            `DELETE FROM cron_jobs WHERE id = ? AND (owner_id IN (${placeholders}) OR owner_id IS NULL)`,
          )
          .run(jobId, ...senderIds);
        return result.changes > 0;
      } finally {
        db.close();
      }
    } catch (e) {
      this.logger.warn(`Failed to delete cron job: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** Get session history for a shared bot user from runtime-trace.jsonl. */
  async getSessionHistory(
    userId: string,
    offset = 0,
    limit = 50,
  ): Promise<{
    turns: {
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
    }[];
    total: number;
  }> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) return { turns: [], total: 0 };

    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    const tracePath = join(dataDir, 'workspace', 'state', 'runtime-trace.jsonl');
    if (!existsSync(tracePath)) return { turns: [], total: 0 };

    const senderIds = this.resolveSenderAliases(dataDir, pairing.chatId);

    interface TraceEvent {
      event_type: string;
      turn_id?: string;
      timestamp?: string;
      sender_id?: string;
      payload?: Record<string, unknown>;
    }

    let content: string;
    try {
      content = readFileSync(tracePath, 'utf-8');
    } catch {
      return { turns: [], total: 0 };
    }

    const events: TraceEvent[] = [];
    for (const line of content.split('\n').filter(Boolean)) {
      try {
        events.push(JSON.parse(line) as TraceEvent);
      } catch {
        continue;
      }
    }

    // Parse turns sequentially (inbound → middle events → outbound)
    interface Turn {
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

    const allTurns: Turn[] = [];
    let curInbound: TraceEvent | null = null;
    let curTurnId: string | null = null;
    const curEvents: TraceEvent[] = [];

    const flush = () => {
      if (curInbound && curTurnId && curEvents.length > 0) {
        const p = curInbound.payload ?? {};
        const sender = (p.sender as string) ?? 'unknown';

        if (senderIds.has(sender)) {
          const llmResp = curEvents.find((e) => e.event_type === 'llm_response');
          const finalResp = curEvents.find((e) => e.event_type === 'turn_final_response');
          const toolStarts = curEvents.filter((e) => e.event_type === 'tool_call_start');
          const toolResults = curEvents.filter((e) => e.event_type === 'tool_call_result');

          allTurns.push({
            turnId: curTurnId,
            timestamp: curInbound.timestamp ?? new Date().toISOString(),
            sender,
            userMessage: (p.content_preview as string) ?? '',
            botResponse:
              (finalResp?.payload?.text as string) ??
              (finalResp?.payload?.content as string) ??
              (finalResp?.payload?.raw_response as string) ??
              '',
            model: (llmResp?.payload?.model as string) ?? 'unknown',
            inputTokens: (llmResp?.payload?.input_tokens as number) ?? 0,
            outputTokens: (llmResp?.payload?.output_tokens as number) ?? 0,
            durationMs: (llmResp?.payload?.duration_ms as number) ?? 0,
            toolCalls: toolStarts.map((s, i) => ({
              tool: (s.payload?.tool as string) ?? (s.payload?.tool_name as string) ?? 'unknown',
              arguments: (s.payload?.arguments as string) ?? '',
              output: (toolResults[i]?.payload?.output as string) ?? '',
              success: toolResults[i]?.payload?.success !== false,
              durationMs: (toolResults[i]?.payload?.duration_ms as number) ?? 0,
            })),
            iterations: (llmResp?.payload?.tool_call_count as number)
              ? (llmResp!.payload!.tool_call_count as number) + 1
              : 1,
            success: finalResp?.payload?.success !== false,
          });
        }
      }
      curInbound = null;
      curTurnId = null;
      curEvents.length = 0;
    };

    for (const event of events) {
      if (event.event_type === 'channel_message_inbound') {
        flush();
        curInbound = event;
      } else if (event.event_type === 'channel_message_outbound') {
        flush();
      } else if (event.turn_id) {
        if (!curTurnId) curTurnId = event.turn_id;
        curEvents.push(event);
      }
    }
    flush();

    // Return newest first, paginated
    allTurns.reverse();
    const total = allTurns.length;
    const paginated = allTurns.slice(offset, offset + limit);

    return { turns: paginated, total };
  }
}
