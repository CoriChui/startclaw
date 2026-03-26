import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decrypt } from '../../common/crypto.js';
import type { AppConfig } from '../../config/configuration.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ZeroClawUsageService } from './zeroclaw-usage.service.js';
import { PricingService, MONTHLY_LIMIT_USD, WARNING_THRESHOLD } from './pricing.service.js';
import { NotificationService } from './notification.service.js';
import { DockerService } from '../deployments/docker.service.js';
import { ActivityService } from '../deployments/activity.service.js';
import { TelegramService } from '../deployments/telegram.service.js';

/**
 * Compute the delta for a single token counter, handling resets independently.
 * If the current value is less than the previous, the counter was reset (e.g. container
 * restart with file loss) — treat the current value as the delta from zero.
 */
export function computeTokenDelta(current: number, previous: number | undefined): number {
  if (previous === undefined) return current;
  if (current < previous) return current; // counter reset for this specific type
  return current - previous;
}

interface MonthlyUsage {
  deploymentId: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimatedCostUsd: number;
  limitUsd: number;
  bonusLimitUsd: number;
  usagePercent: number;
}

/** Minimum interval between warning notifications per deployment (6 hours). */
const WARNING_COOLDOWN_MS = 6 * 60 * 60 * 1000;

@Injectable()
export class UsageService {
  private readonly logger = new Logger(UsageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly zeroClawUsageService: ZeroClawUsageService,
    private readonly pricingService: PricingService,
    private readonly notificationService: NotificationService,
    private readonly dockerService: DockerService,
    private readonly activityService: ActivityService,
    private readonly telegramService: TelegramService,
  ) {}

  /** Collect usage for a single deployment by reading its runtime trace. */
  async collectUsageForDeployment(deploymentId: string): Promise<void> {
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: { user: { select: { role: true } } },
    });

    if (!deployment || deployment.status !== 'RUNNING') return;

    // Purge stale daily/conversation memories (older than 24h) to prevent
    // "site X is blocked" memories from poisoning future tool call decisions.
    await this.zeroClawUsageService.purgeStaleMemories(deployment.id);

    // Read only NEW token usage since last collection (delta-based, not cumulative)
    const delta = this.zeroClawUsageService.readUsageDelta(deployment.id);
    if (!delta) return;

    // Use real cache data from ZeroClaw's runtime trace when available,
    // fall back to provider mean ratio estimates otherwise.
    let effectiveInputTokens: number;
    let cacheReadTokens: number;
    let cacheWriteTokens: number;
    if (delta.cachedInputTokens > 0 || delta.cacheWriteTokens > 0) {
      cacheReadTokens = delta.cachedInputTokens;
      cacheWriteTokens = delta.cacheWriteTokens;
      effectiveInputTokens = Math.max(
        0,
        delta.inputTokens - delta.cachedInputTokens - delta.cacheWriteTokens,
      );
    } else {
      const estimated = await this.pricingService.estimateCacheTokens(
        deployment.model,
        delta.inputTokens,
      );
      effectiveInputTokens = estimated.effectiveInputTokens;
      cacheReadTokens = estimated.estimatedCacheReadTokens;
      cacheWriteTokens = 0;
    }

    // Sanity check: cached tokens can never exceed total input tokens.
    // Prevents phantom cache accumulation from estimation errors.
    cacheReadTokens = Math.min(cacheReadTokens, delta.inputTokens);

    // Get last recorded cumulative totals so we can store updated cumulative values
    const lastRecord = await this.prisma.usageRecord.findFirst({
      where: { deploymentId },
      orderBy: { collectedAt: 'desc' },
    });

    const cumulativeInput = (lastRecord?.inputTokens ?? 0) + effectiveInputTokens;
    const cumulativeOutput = (lastRecord?.outputTokens ?? 0) + delta.outputTokens;
    const cumulativeCacheRead = (lastRecord?.cacheReadTokens ?? 0) + cacheReadTokens;

    const cost = await this.pricingService.calculateCost(
      deployment.model,
      effectiveInputTokens,
      delta.outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      delta.webRequests,
      delta.imageGenerations,
    );

    await this.prisma.usageRecord.create({
      data: {
        deploymentId,
        inputTokens: cumulativeInput,
        outputTokens: cumulativeOutput,
        cacheReadTokens: cumulativeCacheRead,
        cacheWriteTokens: 0,
        estimatedCostUsd: cost,
        model: deployment.model,
      },
    });

    // Admin users: usage is recorded but limits are not enforced
    if (deployment.user.role === 'ADMIN') return;

    // Check soft limit (base + bonus)
    const monthlyUsage = await this.getMonthlyUsage(deploymentId);
    const effectiveLimit = monthlyUsage.limitUsd;
    const warningAmount = effectiveLimit * WARNING_THRESHOLD;

    if (monthlyUsage.estimatedCostUsd >= effectiveLimit) {
      // Stop the container
      this.logger.warn(
        `Deployment ${deploymentId} exceeded $${effectiveLimit} limit ($${monthlyUsage.estimatedCostUsd.toFixed(2)}) — stopping container`,
      );

      if (deployment.containerId) {
        try {
          await this.dockerService.stopContainer(deployment.containerId);
          await this.dockerService.removeContainer(deployment.containerId);
        } catch {
          this.logger.error(`Failed to stop container for deployment ${deploymentId}`);
        }
      }

      await this.prisma.deployment.update({
        where: { id: deploymentId },
        data: { status: 'STOPPED', containerId: null },
      });

      await this.activityService.logEvent(
        deploymentId,
        'USAGE_LIMIT',
        `Usage limit reached ($${monthlyUsage.estimatedCostUsd.toFixed(2)} / $${effectiveLimit})`,
      );
      await this.activityService.logEvent(
        deploymentId,
        'STOPPED',
        'Bot stopped — usage limit exceeded',
      );

      // Set webhook so the API intercepts incoming messages and replies with a system message
      if (deployment.platform === 'TELEGRAM') {
        const encKey = this.configService.get('encryptionKey', { infer: true });
        const plainToken = decrypt(deployment.platformToken, encKey);
        const webhookUrl = this.telegramService.buildWebhookUrl(deploymentId);
        try {
          await this.telegramService.setWebhook(plainToken, webhookUrl);
          this.logger.log(`Set webhook for stopped bot ${deploymentId} to intercept messages`);
        } catch (error) {
          this.logger.warn(
            `Failed to set webhook for stopped bot ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } else if (monthlyUsage.estimatedCostUsd >= warningAmount) {
      // Debounce: skip if a warning was sent recently for this deployment (check DB, survives restarts)
      const cooldownCutoff = new Date(Date.now() - WARNING_COOLDOWN_MS);
      const recentWarning = await this.prisma.deploymentEvent.findFirst({
        where: { deploymentId, type: 'USAGE_WARNING', createdAt: { gte: cooldownCutoff } },
        select: { id: true },
      });
      if (!recentWarning) {
        await this.activityService.logEvent(
          deploymentId,
          'USAGE_WARNING',
          `Usage at ${monthlyUsage.usagePercent.toFixed(0)}% ($${monthlyUsage.estimatedCostUsd.toFixed(2)} / $${effectiveLimit})`,
        );
        const encKey = this.configService.get('encryptionKey', { infer: true });
        const plainToken = decrypt(deployment.platformToken, encKey);
        const message = `Warning: Your bot has used $${monthlyUsage.estimatedCostUsd.toFixed(2)} of the $${effectiveLimit} monthly AI usage limit (${monthlyUsage.usagePercent.toFixed(0)}%). Consider monitoring your usage to avoid service interruption.`;
        await this.sendNotification(
          deployment.platform,
          plainToken,
          deployment.volumePath,
          message,
        );
      }
    }
  }

  /** Get monthly usage summary for a deployment. Pass `month` (YYYY-MM) to query a specific calendar month. */
  async getMonthlyUsage(deploymentId: string, month?: string): Promise<MonthlyUsage> {
    // Get current billing period from linked subscription
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: { user: { select: { role: true } } },
    });

    const subscription = await this.prisma.subscription.findUnique({
      where: { deploymentId },
    });

    const isAdmin = deployment?.user?.role === 'ADMIN';

    const now = new Date();
    let periodStart: Date;
    let periodEnd: Date | undefined;

    if (month) {
      const [year, mon] = month.split('-').map(Number);
      periodStart = new Date(Date.UTC(year, mon - 1, 1));
      periodEnd = new Date(Date.UTC(year, mon, 1));
    } else {
      periodStart =
        subscription?.currentPeriodStart ??
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      periodEnd = undefined;
    }

    const records = await this.prisma.usageRecord.findMany({
      where: {
        deploymentId,
        collectedAt: { gte: periodStart, ...(periodEnd ? { lt: periodEnd } : {}) },
      },
    });

    // Fetch the last record BEFORE the period start as baseline for delta computation.
    // Without this, the first record's cumulative tokens would be added as-is,
    // overcounting tokens that belonged to the previous billing period.
    const baselineRecord = await this.prisma.usageRecord.findFirst({
      where: {
        deploymentId,
        collectedAt: { lt: periodStart },
      },
      orderBy: { collectedAt: 'desc' },
    });

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCacheReadTokens = 0;
    let totalCacheWriteTokens = 0;
    let totalCost = 0;

    // Sort by collected_at to compute deltas between consecutive records.
    // Each record stores cumulative file totals — after a container restart
    // these can reset to a lower value, so we detect resets and sum deltas.
    const sorted = [...records].sort((a, b) => a.collectedAt.getTime() - b.collectedAt.getTime());

    for (let i = 0; i < sorted.length; i++) {
      totalCost += sorted[i].estimatedCostUsd;

      // Use the baseline record (last record before period) as the predecessor
      // for the first record in the period, so we only count the delta tokens.
      // Each counter is handled independently to avoid overcounting when only
      // some counters reset (e.g. partial file loss).
      const prev = i === 0 ? baselineRecord : sorted[i - 1];
      const cur = sorted[i];

      totalInputTokens += computeTokenDelta(cur.inputTokens, prev?.inputTokens);
      totalOutputTokens += computeTokenDelta(cur.outputTokens, prev?.outputTokens);
      totalCacheReadTokens += computeTokenDelta(cur.cacheReadTokens, prev?.cacheReadTokens);
      totalCacheWriteTokens += computeTokenDelta(cur.cacheWriteTokens, prev?.cacheWriteTokens);
    }

    const bonusLimitUsd = subscription?.bonusLimitUsd ?? 0;
    const effectiveLimit = isAdmin ? 0 : MONTHLY_LIMIT_USD + bonusLimitUsd;
    const usagePercent = isAdmin || effectiveLimit === 0 ? 0 : (totalCost / effectiveLimit) * 100;

    return {
      deploymentId,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      cacheReadTokens: totalCacheReadTokens,
      cacheWriteTokens: totalCacheWriteTokens,
      estimatedCostUsd: totalCost,
      limitUsd: effectiveLimit,
      bonusLimitUsd: isAdmin ? 0 : bonusLimitUsd,
      usagePercent,
    };
  }

  /** Get daily usage history for a deployment. Pass `month` (YYYY-MM) to query a specific calendar month; omit for current billing period. */
  async getUsageHistory(
    deploymentId: string,
    month?: string,
  ): Promise<{ date: string; cost: number }[]> {
    let periodStart: Date;
    let periodEnd: Date | undefined;

    if (month) {
      const [year, mon] = month.split('-').map(Number);
      periodStart = new Date(Date.UTC(year, mon - 1, 1));
      periodEnd = new Date(Date.UTC(year, mon, 1));
    } else {
      const subscription = await this.prisma.subscription.findUnique({
        where: { deploymentId },
      });
      const now = new Date();
      periodStart =
        subscription?.currentPeriodStart ??
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      periodEnd = undefined;
    }

    const records = await this.prisma.usageRecord.findMany({
      where: {
        deploymentId,
        collectedAt: { gte: periodStart, ...(periodEnd ? { lt: periodEnd } : {}) },
      },
      orderBy: { collectedAt: 'asc' },
    });

    // Aggregate costs by day
    const dailyCosts = new Map<string, number>();
    for (const record of records) {
      const date = record.collectedAt.toISOString().split('T')[0];
      dailyCosts.set(date, (dailyCosts.get(date) ?? 0) + record.estimatedCostUsd);
    }

    return Array.from(dailyCosts.entries()).map(([date, cost]) => ({
      date,
      cost: Math.round(cost * 100) / 100,
    }));
  }

  private async sendNotification(
    platform: string,
    platformToken: string,
    volumePath: string | null,
    message: string,
  ): Promise<void> {
    if (!volumePath) return;
    try {
      if (platform === 'TELEGRAM') {
        await this.notificationService.sendTelegramNotification(platformToken, volumePath, message);
      } else if (platform === 'DISCORD') {
        await this.notificationService.sendDiscordNotification(platformToken, volumePath, message);
      } else if (platform === 'SLACK') {
        await this.notificationService.sendSlackNotification(platformToken, volumePath, message);
      } else if (platform === 'WHATSAPP') {
        this.notificationService.sendWhatsAppNotification(volumePath, message);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to send notification: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
