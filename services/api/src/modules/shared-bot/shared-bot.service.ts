import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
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

  /** Get usage summary for a shared bot user. */
  async getUsageSummary(userId: string): Promise<{
    messageCount: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  }> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) {
      return { messageCount: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
    }

    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    const costsPath = join(dataDir, 'workspace', 'state', 'costs.jsonl');

    let messageCount = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let estimatedCostUsd = 0;

    try {
      const content = readFileSync(costsPath, 'utf-8');
      for (const line of content.split('\n').filter(Boolean)) {
        try {
          const record = JSON.parse(line) as Record<string, unknown>;
          if (record.sender_id === pairing.chatId) {
            messageCount++;
            inputTokens += (record.input_tokens as number) || 0;
            outputTokens += (record.output_tokens as number) || 0;
            estimatedCostUsd +=
              (record.cost_usd as number) || (record.total_cost_usd as number) || 0;
          }
        } catch {
          /* skip malformed lines */
        }
      }
    } catch {
      /* file may not exist yet */
    }

    return { messageCount, inputTokens, outputTokens, estimatedCostUsd };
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

    const daily = new Map<string, { cost: number; messages: number }>();

    try {
      const content = readFileSync(costsPath, 'utf-8');
      for (const line of content.split('\n').filter(Boolean)) {
        try {
          const record = JSON.parse(line) as Record<string, unknown>;
          if (record.sender_id !== pairing.chatId) continue;

          const ts = record.timestamp as string | undefined;
          const date = ts ? ts.slice(0, 10) : new Date().toISOString().slice(0, 10);
          const cost = (record.cost_usd as number) || (record.total_cost_usd as number) || 0;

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
}
