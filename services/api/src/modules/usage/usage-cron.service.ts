import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service.js';
import { UsageService } from './usage.service.js';

@Injectable()
export class UsageCronService {
  private readonly logger = new Logger(UsageCronService.name);
  private collecting = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly usageService: UsageService,
  ) {}

  /** Collect usage from all running containers every 30 seconds. */
  @Cron(CronExpression.EVERY_30_SECONDS)
  async collectAllUsage(): Promise<void> {
    if (this.collecting) {
      this.logger.warn('Previous usage collection still running — skipping this cycle');
      return;
    }

    this.collecting = true;
    try {
      const runningDeployments = await this.prisma.deployment.findMany({
        where: {
          status: 'RUNNING',
          volumePath: { not: null },
        },
        select: { id: true },
      });

      if (runningDeployments.length === 0) return;

      this.logger.log(`Collecting usage for ${runningDeployments.length} running deployment(s)`);

      for (const deployment of runningDeployments) {
        try {
          await this.usageService.collectUsageForDeployment(deployment.id);
        } catch (error) {
          this.logger.error(
            `Failed to collect usage for deployment ${deployment.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } finally {
      this.collecting = false;
    }
  }
}
