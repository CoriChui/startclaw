import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decrypt } from '../../common/crypto.js';
import type { AppConfig } from '../../config/configuration.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { parseSessionsFile } from './session-parser.js';
import { PricingService, MONTHLY_LIMIT_USD, WARNING_THRESHOLD } from './pricing.service.js';
import { NotificationService } from './notification.service.js';
import { DockerService } from '../deployments/docker.service.js';
import { ActivityService } from '../deployments/activity.service.js';

interface MonthlyUsage {
  deploymentId: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  estimatedCostUsd: number;
  limitUsd: number;
  bonusLimitUsd: number;
  usagePercent: number;
}

@Injectable()
export class UsageService {
  private readonly logger = new Logger(UsageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly pricingService: PricingService,
    private readonly notificationService: NotificationService,
    private readonly dockerService: DockerService,
    private readonly activityService: ActivityService,
  ) {}

  /** Collect usage for a single deployment by reading its sessions file. */
  async collectUsageForDeployment(deploymentId: string): Promise<void> {
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: { user: { select: { role: true } } },
    });

    if (!deployment?.volumePath || deployment.status !== 'RUNNING') return;

    const usage = parseSessionsFile(deployment.volumePath);
    if (!usage) return;

    // Get the last recorded total to compute delta
    const lastRecord = await this.prisma.usageRecord.findFirst({
      where: { deploymentId },
      orderBy: { collectedAt: 'desc' },
    });

    // If current totals are lower than last record, session files were reset
    // (container restart). Treat current totals as the delta from zero.
    const wasReset =
      lastRecord &&
      (usage.inputTokens < lastRecord.inputTokens || usage.outputTokens < lastRecord.outputTokens);

    const deltaInput = wasReset
      ? usage.inputTokens
      : Math.max(0, usage.inputTokens - (lastRecord?.inputTokens ?? 0));
    const deltaOutput = wasReset
      ? usage.outputTokens
      : Math.max(0, usage.outputTokens - (lastRecord?.outputTokens ?? 0));
    const deltaCacheRead = wasReset
      ? usage.cacheReadTokens
      : Math.max(0, usage.cacheReadTokens - (lastRecord?.cacheReadTokens ?? 0));

    // No new usage since last collection
    if (deltaInput === 0 && deltaOutput === 0 && deltaCacheRead === 0) return;

    const cost = await this.pricingService.calculateCost(
      deployment.model,
      deltaInput,
      deltaOutput,
      deltaCacheRead,
    );

    await this.prisma.usageRecord.create({
      data: {
        deploymentId,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cacheReadTokens: usage.cacheReadTokens,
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

      // Send notification
      const encKey = this.configService.get('encryptionKey', { infer: true });
      const plainToken = decrypt(deployment.platformToken, encKey);
      const message = `Your bot has been stopped because it exceeded the monthly AI usage limit of $${effectiveLimit}. Current usage: $${monthlyUsage.estimatedCostUsd.toFixed(2)}. The limit resets at the start of your next billing period. You can purchase top-up credits to resume.`;
      await this.sendNotification(deployment.platform, plainToken, deployment.volumePath, message);
    } else if (monthlyUsage.estimatedCostUsd >= warningAmount) {
      // Send warning
      await this.activityService.logEvent(
        deploymentId,
        'USAGE_WARNING',
        `Usage at ${monthlyUsage.usagePercent.toFixed(0)}% ($${monthlyUsage.estimatedCostUsd.toFixed(2)} / $${effectiveLimit})`,
      );
      const encKey = this.configService.get('encryptionKey', { infer: true });
      const plainToken = decrypt(deployment.platformToken, encKey);
      const message = `Warning: Your bot has used $${monthlyUsage.estimatedCostUsd.toFixed(2)} of the $${effectiveLimit} monthly AI usage limit (${monthlyUsage.usagePercent.toFixed(0)}%). Consider monitoring your usage to avoid service interruption.`;
      await this.sendNotification(deployment.platform, plainToken, deployment.volumePath, message);
    }
  }

  /** Get monthly usage summary for a deployment. */
  async getMonthlyUsage(deploymentId: string): Promise<MonthlyUsage> {
    // Get current billing period from linked subscription
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: { user: { select: { role: true } } },
    });

    const subscription = await this.prisma.subscription.findUnique({
      where: { deploymentId },
    });

    const isAdmin = deployment?.user?.role === 'ADMIN';

    const periodStart =
      subscription?.currentPeriodStart ??
      new Date(new Date().getFullYear(), new Date().getMonth(), 1);

    const records = await this.prisma.usageRecord.findMany({
      where: {
        deploymentId,
        collectedAt: { gte: periodStart },
      },
    });

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCacheReadTokens = 0;
    let totalCost = 0;

    // Sort by collected_at to compute deltas between consecutive records.
    // Each record stores cumulative file totals — after a container restart
    // these can reset to a lower value, so we detect resets and sum deltas.
    const sorted = [...records].sort((a, b) => a.collectedAt.getTime() - b.collectedAt.getTime());

    for (let i = 0; i < sorted.length; i++) {
      totalCost += sorted[i].estimatedCostUsd;

      if (i === 0) {
        // First record in period: its stored tokens are cumulative from file start,
        // but the delta cost already accounts for only the new tokens.
        // We need to add the delta tokens (same logic as collection).
        totalInputTokens += sorted[i].inputTokens;
        totalOutputTokens += sorted[i].outputTokens;
        totalCacheReadTokens += sorted[i].cacheReadTokens;
      } else {
        const prev = sorted[i - 1];
        const cur = sorted[i];
        // Detect reset: current cumulative < previous means files were cleared
        const wasReset = cur.inputTokens < prev.inputTokens || cur.outputTokens < prev.outputTokens;
        if (wasReset) {
          totalInputTokens += cur.inputTokens;
          totalOutputTokens += cur.outputTokens;
          totalCacheReadTokens += cur.cacheReadTokens;
        } else {
          totalInputTokens += Math.max(0, cur.inputTokens - prev.inputTokens);
          totalOutputTokens += Math.max(0, cur.outputTokens - prev.outputTokens);
          totalCacheReadTokens += Math.max(0, cur.cacheReadTokens - prev.cacheReadTokens);
        }
      }
    }

    const bonusLimitUsd = subscription?.bonusLimitUsd ?? 0;
    const effectiveLimit = isAdmin ? 0 : MONTHLY_LIMIT_USD + bonusLimitUsd;
    const usagePercent = isAdmin ? 0 : (totalCost / effectiveLimit) * 100;

    return {
      deploymentId,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      cacheReadTokens: totalCacheReadTokens,
      estimatedCostUsd: totalCost,
      limitUsd: effectiveLimit,
      bonusLimitUsd: isAdmin ? 0 : bonusLimitUsd,
      usagePercent: Math.min(usagePercent, 100),
    };
  }

  /** Get daily usage history for a deployment in the current billing period. */
  async getUsageHistory(deploymentId: string): Promise<{ date: string; cost: number }[]> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { deploymentId },
    });

    const periodStart =
      subscription?.currentPeriodStart ??
      new Date(new Date().getFullYear(), new Date().getMonth(), 1);

    const records = await this.prisma.usageRecord.findMany({
      where: {
        deploymentId,
        collectedAt: { gte: periodStart },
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
    volumePath: string,
    message: string,
  ): Promise<void> {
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
