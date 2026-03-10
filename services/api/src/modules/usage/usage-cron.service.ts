import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service.js';
import { UsageService } from './usage.service.js';
import { TraceArchiverService } from './trace-archiver.service.js';

@Injectable()
export class UsageCronService {
  private readonly logger = new Logger(UsageCronService.name);
  private collecting = false;
  private archiving = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly usageService: UsageService,
    private readonly traceArchiver: TraceArchiverService,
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

  /** Archive session turns from runtime-trace.jsonl every hour. */
  @Cron(CronExpression.EVERY_HOUR)
  async archiveSessionTurns(): Promise<void> {
    if (this.archiving) {
      this.logger.warn('Previous trace archival still running — skipping this cycle');
      return;
    }

    this.archiving = true;
    try {
      const runningDeployments = await this.prisma.deployment.findMany({
        where: {
          status: 'RUNNING',
          volumePath: { not: null },
        },
        select: { id: true, volumePath: true },
      });

      if (runningDeployments.length === 0) return;

      for (const deployment of runningDeployments) {
        if (!deployment.volumePath) continue;
        try {
          await this.traceArchiver.archiveTurns(deployment.id, deployment.volumePath);
        } catch (error) {
          this.logger.error(
            `Failed to archive traces for deployment ${deployment.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } finally {
      this.archiving = false;
    }
  }
}
