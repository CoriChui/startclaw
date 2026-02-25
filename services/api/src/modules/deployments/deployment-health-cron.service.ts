import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DockerService } from './docker.service.js';
import { ActivityService } from './activity.service.js';

/** How long a deployment can stay in DEPLOYING before we mark it FAILED. */
const DEPLOYING_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

/** How long a PENDING_PAYMENT deployment can exist before being cleaned up. */
const PENDING_PAYMENT_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24 hours

@Injectable()
export class DeploymentHealthCronService {
  private readonly logger = new Logger(DeploymentHealthCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dockerService: DockerService,
    private readonly activityService: ActivityService,
  ) {}

  /** Clean up abandoned PENDING_PAYMENT deployments every hour. */
  @Cron('0 */1 * * *')
  async cleanupAbandonedDeployments(): Promise<void> {
    const cutoff = new Date(Date.now() - PENDING_PAYMENT_TIMEOUT_MS);
    const { count } = await this.prisma.deployment.deleteMany({
      where: {
        status: 'PENDING_PAYMENT',
        createdAt: { lt: cutoff },
      },
    });
    if (count > 0) {
      this.logger.log(`Cleaned up ${count} abandoned PENDING_PAYMENT deployment(s)`);
    }
  }

  /** Check health of all active deployments every 15 seconds. */
  @Cron('*/15 * * * * *')
  async checkHealth(): Promise<void> {
    const deployments = await this.prisma.deployment.findMany({
      where: {
        status: { in: ['DEPLOYING', 'RUNNING', 'FAILED'] },
      },
    });

    if (deployments.length === 0) return;

    for (const deployment of deployments) {
      try {
        await this.checkDeployment(
          deployment.id,
          deployment.containerId,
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
    containerId: string | null,
    status: string,
    updatedAt: Date,
  ): Promise<void> {
    // Try looking up by container ID first, then fall back to deterministic name
    let state = containerId ? await this.dockerService.getContainerState(containerId) : null;

    // Fallback: look up by deterministic container name
    if (!state) {
      const containerName = `bot_${deploymentId.slice(0, 8)}`;
      const nameResult = await this.dockerService.getContainerStateByName(containerName);

      if (nameResult) {
        this.logger.log(
          `Container found by name ${containerName} (ID: ${nameResult.containerId}) for deployment ${deploymentId}`,
        );
        // Update the stale containerId in the database
        await this.prisma.deployment.update({
          where: { id: deploymentId },
          data: { containerId: nameResult.containerId },
        });
        state = nameResult;
      }
    }

    // Container not found by ID or name
    if (!state) {
      // DEPLOYING without a containerId means the deployment is waiting for payment
      // (registered via /register, container starts after checkout.session.completed).
      // Only fail it if the deploying timeout has elapsed.
      if (status === 'DEPLOYING' && !containerId) {
        const elapsed = Date.now() - updatedAt.getTime();
        if (elapsed > DEPLOYING_TIMEOUT_MS) {
          this.logger.warn(
            `Deployment ${deploymentId} timed out waiting for container (${Math.round(elapsed / 1000)}s)`,
          );
          await this.prisma.deployment.update({
            where: { id: deploymentId },
            data: { status: 'FAILED' },
          });
          await this.activityService.logEvent(
            deploymentId,
            'FAILED',
            'Deployment timed out — container was never created',
          );
        }
        return;
      }

      if (status !== 'FAILED') {
        this.logger.warn(`Container not found for deployment ${deploymentId}`);
        await this.prisma.deployment.update({
          where: { id: deploymentId },
          data: { status: 'FAILED' },
        });
        await this.activityService.logEvent(deploymentId, 'FAILED', 'Container not found');
      }
      return;
    }

    // Container not running
    if (!state.running) {
      if (status === 'RUNNING' || status === 'DEPLOYING') {
        this.logger.warn(
          `Container stopped for deployment ${deploymentId} (exit code: ${state.exitCode})`,
        );
        await this.prisma.deployment.update({
          where: { id: deploymentId },
          data: { status: 'FAILED' },
        });
        await this.activityService.logEvent(
          deploymentId,
          'FAILED',
          `Bot stopped unexpectedly (exit code ${state.exitCode})`,
        );
      }
      return;
    }

    // Container is running — use Docker HEALTHCHECK status as the source of truth
    // health values: "healthy", "unhealthy", "starting", "none" (no healthcheck configured)
    const isHealthy = state.health === 'healthy' || state.health === 'none';

    if (status === 'DEPLOYING') {
      if (isHealthy) {
        this.logger.log(`Deployment ${deploymentId} is ready (health: ${state.health})`);
        await this.prisma.deployment.update({
          where: { id: deploymentId },
          data: { status: 'RUNNING' },
        });
        await this.activityService.logEvent(deploymentId, 'DEPLOYED', 'Bot initialized and ready');
        return;
      }

      // Still starting — check timeout
      const elapsed = Date.now() - updatedAt.getTime();
      if (elapsed > DEPLOYING_TIMEOUT_MS) {
        this.logger.warn(
          `Deployment ${deploymentId} timed out after ${Math.round(elapsed / 1000)}s (health: ${state.health})`,
        );
        await this.prisma.deployment.update({
          where: { id: deploymentId },
          data: { status: 'FAILED' },
        });
        await this.activityService.logEvent(deploymentId, 'FAILED', 'Bot initialization timed out');
      }
      return;
    }

    if (status === 'RUNNING' && state.health === 'unhealthy') {
      this.logger.warn(`Deployment ${deploymentId} became unhealthy`);
      await this.prisma.deployment.update({
        where: { id: deploymentId },
        data: { status: 'FAILED' },
      });
      await this.activityService.logEvent(
        deploymentId,
        'FAILED',
        'Bot became unhealthy (gateway probe failed)',
      );
      return;
    }

    // Recover FAILED → RUNNING if container is healthy again
    if (status === 'FAILED' && isHealthy) {
      this.logger.log(`Deployment ${deploymentId} recovered (health: ${state.health})`);
      await this.prisma.deployment.update({
        where: { id: deploymentId },
        data: { status: 'RUNNING' },
      });
      await this.activityService.logEvent(
        deploymentId,
        'DEPLOYED',
        'Bot recovered — gateway is healthy',
      );
    }
  }
}
