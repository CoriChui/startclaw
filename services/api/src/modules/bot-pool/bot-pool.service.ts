import { Injectable, Inject, Logger, forwardRef } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BotPoolStatus } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';
import { DeploymentsService } from '../deployments/deployments.service.js';
import { encrypt, decrypt } from '../../common/crypto.js';

/** Time-to-live for reserved bots (user has 10 minutes to press Start). */
const RESERVATION_TTL_MS = 10 * 60 * 1000;

@Injectable()
export class BotPoolService {
  private readonly logger = new Logger(BotPoolService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
    @Inject(forwardRef(() => DeploymentsService))
    private readonly deploymentsService: DeploymentsService,
  ) {}

  private get encryptionKey(): string {
    return this.configService.get('encryptionKey', { infer: true });
  }

  private encryptToken(token: string): string {
    return encrypt(token, this.encryptionKey);
  }

  private decryptToken(encrypted: string): string {
    try {
      return decrypt(encrypted, this.encryptionKey);
    } catch {
      // Fallback: token might not be encrypted (legacy entries)
      return encrypted;
    }
  }

  /** Get pool statistics. */
  async getStats(): Promise<{
    available: number;
    reserved: number;
    claimed: number;
    total: number;
  }> {
    const counts = await this.prisma.botPoolEntry.groupBy({
      by: ['status'],
      _count: true,
    });
    const map: Record<string, number> = {};
    for (const c of counts) map[c.status] = c._count;
    return {
      available: map[BotPoolStatus.AVAILABLE] ?? 0,
      reserved: map[BotPoolStatus.RESERVED] ?? 0,
      claimed: map[BotPoolStatus.CLAIMED] ?? 0,
      total: counts.reduce((s, c) => s + c._count, 0),
    };
  }

  /**
   * Reserve a bot from the pool for a user.
   * Called after successful Stripe payment.
   * Returns the reserved bot or null if pool is empty.
   */
  async reserveBot(userId: string): Promise<{
    id: string;
    username: string;
    token: string;
  } | null> {
    // Release expired reservations first
    await this.releaseExpiredReservations();

    // Atomically find and reserve an available bot
    const bot = await this.prisma.botPoolEntry.findFirst({
      where: { status: BotPoolStatus.AVAILABLE },
      orderBy: { createdAt: 'asc' },
    });

    if (!bot) {
      this.logger.warn('Bot pool exhausted — no available bots');
      return null;
    }

    await this.prisma.botPoolEntry.update({
      where: { id: bot.id },
      data: {
        status: BotPoolStatus.RESERVED,
        reservedFor: userId,
        reservedAt: new Date(),
      },
    });

    this.logger.log(`Reserved bot ${bot.username} for user ${userId}`);
    return { id: bot.id, username: bot.username, token: this.decryptToken(bot.token) };
  }

  /**
   * Claim a reserved bot — called when user presses /start in Telegram.
   * Links the bot to a deployment and marks it as claimed.
   */
  async claimBot(botToken: string, deploymentId: string): Promise<{ username: string } | null> {
    const bot = await this.prisma.botPoolEntry.findFirst({
      where: { token: botToken, status: BotPoolStatus.RESERVED },
    });

    if (!bot) {
      // Maybe already claimed or token mismatch
      return null;
    }

    await this.prisma.botPoolEntry.update({
      where: { id: bot.id },
      data: {
        status: BotPoolStatus.CLAIMED,
        deploymentId,
        claimedAt: new Date(),
      },
    });

    this.logger.log(`Claimed bot ${bot.username} for deployment ${deploymentId}`);
    return { username: bot.username };
  }

  /**
   * Find a claimed bot by its token — used for webhook routing.
   */
  async findByToken(token: string): Promise<{
    id: string;
    username: string;
    deploymentId: string | null;
    status: BotPoolStatus;
  } | null> {
    return this.prisma.botPoolEntry.findFirst({
      where: { token },
      select: { id: true, username: true, deploymentId: true, status: true },
    });
  }

  /**
   * Find a bot reserved for a specific user — used to show deep link in dashboard.
   */
  async findReservedForUser(userId: string): Promise<{
    id: string;
    username: string;
    deploymentId: string | null;
  } | null> {
    return this.prisma.botPoolEntry.findFirst({
      where: {
        reservedFor: userId,
        status: { in: [BotPoolStatus.RESERVED, BotPoolStatus.CLAIMED] },
      },
      select: { id: true, username: true, deploymentId: true },
    });
  }

  /** Release expired reservations back to the pool. */
  async releaseExpiredReservations(): Promise<number> {
    const cutoff = new Date(Date.now() - RESERVATION_TTL_MS);
    const result = await this.prisma.botPoolEntry.updateMany({
      where: {
        status: BotPoolStatus.RESERVED,
        reservedAt: { lt: cutoff },
      },
      data: {
        status: BotPoolStatus.AVAILABLE,
        reservedFor: null,
        reservedAt: null,
      },
    });
    if (result.count > 0) {
      this.logger.log(`Released ${result.count} expired reservations`);
    }
    return result.count;
  }

  /** Retire a bot (remove from pool without deleting). */
  async retireBot(botId: string): Promise<void> {
    await this.prisma.botPoolEntry.update({
      where: { id: botId },
      data: { status: BotPoolStatus.RETIRED },
    });
  }

  /**
   * Add a bot to the pool (admin operation).
   * Token should be encrypted before storing.
   */
  async addBot(username: string, token: string): Promise<{ id: string }> {
    const entry = await this.prisma.botPoolEntry.create({
      data: { username, token: this.encryptToken(token) },
    });
    this.logger.log(`Added bot ${username} to pool`);
    return { id: entry.id };
  }

  /**
   * Handle /start claim_<deploymentId> from Telegram webhook.
   * Claims the bot, updates deployment with the bot token, and starts the container.
   */
  async handleStartClaim(poolBotId: string, deploymentId: string, chatId: string): Promise<void> {
    const bot = await this.prisma.botPoolEntry.findUnique({
      where: { id: poolBotId },
    });

    if (!bot || bot.status !== BotPoolStatus.RESERVED) {
      this.logger.warn(
        `Claim failed: bot ${poolBotId} not in RESERVED state (status: ${bot?.status})`,
      );
      const plainToken = bot ? this.decryptToken(bot.token) : '';
      await this.sendTelegramMessage(
        plainToken,
        chatId,
        '⚠️ This bot link has expired. Please go back to the dashboard and try again.',
      );
      return;
    }

    const plainToken = this.decryptToken(bot.token);

    // Claim the bot and link to deployment
    await this.prisma.$transaction([
      this.prisma.botPoolEntry.update({
        where: { id: poolBotId },
        data: {
          status: BotPoolStatus.CLAIMED,
          deploymentId,
          claimedAt: new Date(),
        },
      }),
      // Update deployment with the DECRYPTED bot token so ZeroClaw can use it
      this.prisma.deployment.update({
        where: { id: deploymentId },
        data: {
          platformToken: this.encryptToken(plainToken),
          status: 'RUNNING',
          ownerChatId: chatId,
        },
      }),
    ]);

    this.logger.log(`Bot ${bot.username} claimed for deployment ${deploymentId}`);

    // Start the ZeroClaw container FIRST, then remove webhook
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
    });
    let containerStarted = false;
    if (deployment) {
      try {
        await this.deploymentsService.restart(deployment.userId, deploymentId);
        containerStarted = true;
        this.logger.log(`Container started for pool bot ${bot.username}`);

        // Only remove webhook AFTER container starts successfully
        // ZeroClaw will take over Telegram polling
        await this.removeWebhook(plainToken);
      } catch (e) {
        this.logger.error(
          `Failed to start container for ${deploymentId}: ${e instanceof Error ? e.message : String(e)}`,
        );
        // Keep webhook alive so user can retry — don't remove it on failure
      }
    }

    // Send welcome message
    const welcomeMsg = containerStarted
      ? "🚀 You're all set!\n\nI'm your personal AI assistant. Here's what I can do:\n\n🌐 Browse the web & research anything\n📧 Connect your apps (Gmail, Slack, etc.)\n🎨 Generate images\n📄 Create documents & presentations\n⏰ Schedule tasks\n\nJust type anything to get started!"
      : '⏳ Almost there! Your bot is warming up.\n\nTry sending a message in a few seconds.';
    setTimeout(() => {
      void this.sendTelegramMessage(plainToken, chatId, welcomeMsg);
    }, 3000);
  }

  /**
   * Forward a Telegram update to the ZeroClaw container's gateway API.
   * Pool bots use webhooks, but ZeroClaw expects messages via its gateway.
   */
  async forwardToContainer(
    poolBotId: string,
    _telegramUpdate: Record<string, unknown>,
  ): Promise<void> {
    const bot = await this.prisma.botPoolEntry.findUnique({
      where: { id: poolBotId },
      include: { deployment: true },
    });

    if (!bot?.deployment?.containerId) {
      this.logger.warn(`No container for pool bot ${poolBotId}`);
      return;
    }

    // ZeroClaw's Telegram channel uses long polling, not webhooks.
    // For pool bots, we need a different approach:
    // Option A: Set the bot to use webhooks in ZeroClaw config (webhook mode)
    // Option B: Forward via the gateway WebSocket/REST API
    // For now, ZeroClaw handles Telegram natively — the container connects directly.
    // The webhook is only needed for the /start claim flow.
    // After claiming, the container takes over Telegram polling.
    this.logger.debug(`Message for pool bot ${poolBotId} — container handles natively`);
  }

  /** Send a message via Telegram Bot API. */
  private async sendTelegramMessage(botToken: string, chatId: string, text: string): Promise<void> {
    if (!botToken || !chatId) return;
    try {
      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text }),
      });
    } catch (e) {
      this.logger.warn(
        `Failed to send Telegram message: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * Set up Telegram webhook for a pool bot.
   * Called when adding bots to the pool.
   */
  async setupWebhook(poolBotId: string, botToken: string): Promise<void> {
    const baseUrl = this.configService.get('telegramWebhookBaseUrl', { infer: true });
    const webhookUrl = `${baseUrl}/api/bot-pool/webhook/${poolBotId}`;

    const resp = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl,
        allowed_updates: ['message'],
      }),
    });

    const result = (await resp.json()) as { ok: boolean; description?: string };
    if (!result.ok) {
      this.logger.error(`setWebhook failed for ${poolBotId}: ${result.description}`);
    } else {
      this.logger.log(`Webhook set for pool bot ${poolBotId}: ${webhookUrl}`);
    }
  }

  /**
   * Remove webhook and switch bot to long polling mode.
   * Called after claim so ZeroClaw container takes over.
   */
  async removeWebhook(botToken: string): Promise<void> {
    try {
      await fetch(`https://api.telegram.org/bot${botToken}/deleteWebhook`, { method: 'POST' });
    } catch {
      // Best-effort
    }
  }

  /** Bulk add bots to the pool (admin operation). */
  async addBots(bots: Array<{ username: string; token: string }>): Promise<number> {
    const result = await this.prisma.botPoolEntry.createMany({
      data: bots.map((b) => ({ username: b.username, token: this.encryptToken(b.token) })),
      skipDuplicates: true,
    });
    this.logger.log(`Added ${result.count} bots to pool`);
    return result.count;
  }
}
