import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DockerService } from './docker.service.js';
import { ActivityService } from './activity.service.js';

/** How long a deployment can stay in DEPLOYING before we mark it FAILED. */
const DEPLOYING_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes

/** Log markers that indicate the bot has finished initializing. */
const READY_MARKERS = ['starting provider', '[gateway] listening on'];

@Injectable()
export class DeploymentHealthCronService {
  private readonly logger = new Logger(DeploymentHealthCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dockerService: DockerService,
    private readonly activityService: ActivityService,
  ) {}

  /** Check health of all active deployments every 15 seconds. */
  @Cron('*/15 * * * * *')
  async checkHealth(): Promise<void> {
    const deployments = await this.prisma.deployment.findMany({
      where: {
        status: { in: ['DEPLOYING', 'RUNNING', 'FAILED'] },
        containerId: { not: null },
      },
    });

    if (deployments.length === 0) return;

    for (const deployment of deployments) {
      try {
        await this.checkDeployment(
          deployment.id,
          deployment.containerId!,
          deployment.status,
          deployment.updatedAt,
        );
      } catch (error) {
        this.logger.error(
          `Health check failed for deployment ${deployment.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async checkDeployment(
    deploymentId: string,
    containerId: string,
    status: string,
    createdAt: Date,
  ): Promise<void> {
    const state = await this.dockerService.getContainerState(containerId);

    // Container disappeared entirely
    if (!state) {
      this.logger.warn(`Container ${containerId} not found for deployment ${deploymentId}`);
      await this.prisma.deployment.update({
        where: { id: deploymentId },
        data: { status: 'FAILED', containerId: null },
      });
      await this.activityService.logEvent(deploymentId, 'FAILED', 'Container not found');
      return;
    }

    // Container stopped unexpectedly while we think it's RUNNING
    if (!state.running && status === 'RUNNING') {
      this.logger.warn(
        `Container stopped unexpectedly for deployment ${deploymentId} (exit code: ${state.exitCode})`,
      );
      await this.prisma.deployment.update({
        where: { id: deploymentId },
        data: { status: 'FAILED' },
      });
      await this.activityService.logEvent(
        deploymentId,
        'FAILED',
        `Bot crashed unexpectedly (exit code ${state.exitCode})`,
      );
      return;
    }

    // Container still starting or previously failed — check if ready or timed out
    if (status === 'DEPLOYING' || status === 'FAILED') {
      if (status === 'DEPLOYING') {
        // Check timeout first
        const elapsed = Date.now() - createdAt.getTime();
        if (elapsed > DEPLOYING_TIMEOUT_MS) {
          this.logger.warn(
            `Deployment ${deploymentId} timed out after ${Math.round(elapsed / 1000)}s`,
          );
          await this.prisma.deployment.update({
            where: { id: deploymentId },
            data: { status: 'FAILED' },
          });
          await this.activityService.logEvent(
            deploymentId,
            'FAILED',
            'Bot initialization timed out',
          );
          return;
        }
      }

      // Check logs for ready marker — recovers FAILED if container is actually running
      if (state.running) {
        const logs = await this.dockerService.getContainerLogs(containerId, 80);
        const isReady = READY_MARKERS.some((marker) => logs.includes(marker));

        if (isReady) {
          this.logger.log(
            `Deployment ${deploymentId} is ready${status === 'FAILED' ? ' (recovered)' : ''}`,
          );
          await this.prisma.deployment.update({
            where: { id: deploymentId },
            data: { status: 'RUNNING' },
          });
          await this.activityService.logEvent(
            deploymentId,
            'DEPLOYED',
            status === 'FAILED'
              ? 'Bot recovered — container is running'
              : 'Bot initialized and ready',
          );
        }
      }
    }
  }
}
