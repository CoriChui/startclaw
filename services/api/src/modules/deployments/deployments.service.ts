import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ErrorCodes } from '@startclaw/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DockerService } from './docker.service.js';
import { ActivityService } from './activity.service.js';
import type { CreateDeploymentDto } from './dto/create-deployment.dto.js';
import type { UpdateDeploymentDto } from './dto/update-deployment.dto.js';
import type { AppConfig } from '../../config/configuration.js';
import type { Deployment } from '@prisma/client';

@Injectable()
export class DeploymentsService {
  private readonly logger = new Logger(DeploymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dockerService: DockerService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly activityService: ActivityService,
  ) {}

  /** Resolve the platform AI API key for a given model. */
  private getAiApiKey(model: string): string {
    switch (model) {
      case 'claude':
        return this.configService.get('aiKeys.anthropic', { infer: true });
      case 'gpt':
        return this.configService.get('aiKeys.openai', { infer: true });
      case 'gemini':
        return this.configService.get('aiKeys.google', { infer: true });
      default:
        return '';
    }
  }

  /** Map model ID to provider-specific API key env var for OpenClaw. */
  private getProviderApiKeyEnv(model: string, apiKey: string): Record<string, string> {
    switch (model) {
      case 'claude':
        return { ANTHROPIC_API_KEY: apiKey };
      case 'gpt':
        return { OPENAI_API_KEY: apiKey };
      case 'gemini':
        return { GOOGLE_API_KEY: apiKey };
      default:
        return {};
    }
  }

  /** Generate and ensure the volume path for a deployment. */
  private ensureVolumePath(deploymentId: string): string {
    const dataDir = this.configService.get('openclaw.dataDir', { infer: true });
    const volumePath = resolve(join(dataDir, deploymentId, 'openclaw'));
    mkdirSync(volumePath, { recursive: true });
    return volumePath;
  }

  /** Clean up the volume directory for a deployment. */
  private cleanupVolume(deploymentId: string): void {
    const dataDir = this.configService.get('openclaw.dataDir', { infer: true });
    const volumeDir = join(dataDir, deploymentId);
    try {
      rmSync(volumeDir, { recursive: true, force: true });
    } catch (error) {
      this.logger.warn(
        `Failed to clean up volume for deployment ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Validate that a model ID exists in the database. */
  private async validateModel(modelId: string): Promise<void> {
    const count = await this.prisma.modelPrice.count({ where: { id: modelId } });
    if (count === 0) {
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: `Unknown model: ${modelId}` },
        ],
      });
    }
  }

  /** Register a new deployment record without starting a container. */
  async register(userId: string, dto: CreateDeploymentDto): Promise<Deployment> {
    await this.validateModel(dto.model);

    return this.prisma.deployment.create({
      data: {
        userId,
        botName: dto.botName,
        platform: dto.platform.toUpperCase() as 'TELEGRAM' | 'DISCORD',
        platformToken: dto.platformToken,
        model: dto.model,
        systemPrompt: dto.systemPrompt ?? null,
        status: 'DEPLOYING',
      },
    });
  }

  /** Deploy a new bot: create container, register webhook, save record. */
  async deploy(userId: string, dto: CreateDeploymentDto): Promise<Deployment> {
    await this.validateModel(dto.model);

    const aiApiKey = this.getAiApiKey(dto.model);

    // Create DB record with DEPLOYING status
    const deployment = await this.prisma.deployment.create({
      data: {
        userId,
        botName: dto.botName,
        platform: dto.platform.toUpperCase() as 'TELEGRAM' | 'DISCORD',
        platformToken: dto.platformToken,
        model: dto.model,
        systemPrompt: dto.systemPrompt ?? null,
        status: 'DEPLOYING',
      },
    });

    // Create volume directory for persistent storage
    const volumePath = this.ensureVolumePath(deployment.id);

    // Clean up any stale container with the expected name
    const containerName = `bot_${deployment.id.slice(0, 8)}`;
    await this.dockerService.removeContainerByName(containerName);

    // Create Docker container
    let containerId: string;
    try {
      const botImage = this.configService.get('openclaw.botImage', { infer: true });
      const result = await this.dockerService.createContainer({
        imageName: botImage,
        envVars: {
          NODE_OPTIONS: '--max-old-space-size=3072',
          PLATFORM_TYPE: dto.platform,
          PLATFORM_TOKEN: dto.platformToken,
          AI_MODEL: dto.model,
          AI_API_KEY: aiApiKey,
          ...this.getProviderApiKeyEnv(dto.model, aiApiKey),
          ...(dto.systemPrompt ? { SYSTEM_PROMPT: dto.systemPrompt } : {}),
        },
        name: `bot_${deployment.id.slice(0, 8)}`,
        volumePath,
      });
      containerId = result.containerId;
    } catch {
      // Container creation failed — mark as FAILED
      await this.prisma.deployment.update({
        where: { id: deployment.id },
        data: { status: 'FAILED' },
      });
      await this.activityService.logEvent(deployment.id, 'FAILED', 'Container creation failed');
      this.logger.error(`Container creation failed for deployment ${deployment.id}`);
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Failed to create container' },
        ],
      });
    }

    // Container created — stay in DEPLOYING; health cron will flip to RUNNING once bot initializes
    return this.prisma.deployment.update({
      where: { id: deployment.id },
      data: {
        containerId,
        volumePath,
      },
    });
  }

  /** Update deployment configuration and optionally restart the container. */
  async update(
    userId: string,
    deploymentId: string,
    dto: UpdateDeploymentDto,
  ): Promise<Deployment> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (dto.model) {
      await this.validateModel(dto.model);
    }

    const needsRestart =
      (dto.model !== undefined && dto.model !== deployment.model) ||
      (dto.systemPrompt !== undefined && dto.systemPrompt !== deployment.systemPrompt);

    // Build update data from provided fields
    const updateData: Record<string, unknown> = {};
    if (dto.botName !== undefined) updateData.botName = dto.botName;
    if (dto.model !== undefined) updateData.model = dto.model;
    if (dto.systemPrompt !== undefined) updateData.systemPrompt = dto.systemPrompt;

    const updated = await this.prisma.deployment.update({
      where: { id: deployment.id },
      data: updateData,
    });

    // Build activity message
    const changes: string[] = [];
    if (dto.botName !== undefined && dto.botName !== deployment.botName) changes.push('name');
    if (dto.model !== undefined && dto.model !== deployment.model) changes.push('model');
    if (dto.systemPrompt !== undefined && dto.systemPrompt !== deployment.systemPrompt)
      changes.push('system prompt');

    if (changes.length > 0) {
      await this.activityService.logEvent(
        deployment.id,
        'UPDATED',
        `Bot config updated: ${changes.join(', ')}`,
      );
    }

    // Restart container if model or system prompt changed and bot is active
    if (needsRestart && (deployment.status === 'RUNNING' || deployment.status === 'DEPLOYING')) {
      return this.restart(userId, deploymentId);
    }

    return updated;
  }

  /** List all deployments for a user with pagination. */
  async findAllByUser(
    userId: string,
    offset: number,
    limit: number,
  ): Promise<{ deployments: Deployment[]; total: number }> {
    const [deployments, total] = await Promise.all([
      this.prisma.deployment.findMany({
        where: { userId },
        skip: offset,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.deployment.count({ where: { userId } }),
    ]);

    return { deployments, total };
  }

  /** Find a single deployment belonging to a user. */
  async findOneByUser(userId: string, deploymentId: string): Promise<Deployment> {
    const deployment = await this.prisma.deployment.findFirst({
      where: { id: deploymentId, userId },
    });

    if (!deployment) {
      throw new NotFoundException({
        errors: [{ code: ErrorCodes.DEPLOY.NOT_FOUND, message: 'Deployment not found' }],
      });
    }

    return deployment;
  }

  /** Restart a deployment: stop old container, create new one, re-register webhook. */
  async restart(userId: string, deploymentId: string): Promise<Deployment> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    // Clean up old container by ID
    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }

    // Also clean up any stale container with the expected name (e.g. from a previous failed attempt)
    const containerName = `bot_${deployment.id.slice(0, 8)}`;
    await this.dockerService.removeContainerByName(containerName);

    // Ensure volume path exists (may have been created on initial deploy)
    const volumePath = deployment.volumePath ?? this.ensureVolumePath(deployment.id);

    const aiApiKey = this.getAiApiKey(deployment.model);

    // Create new container
    let containerId: string;
    try {
      const botImage = this.configService.get('openclaw.botImage', { infer: true });
      const result = await this.dockerService.createContainer({
        imageName: botImage,
        envVars: {
          NODE_OPTIONS: '--max-old-space-size=3072',
          PLATFORM_TYPE: deployment.platform.toLowerCase(),
          PLATFORM_TOKEN: deployment.platformToken,
          AI_MODEL: deployment.model,
          AI_API_KEY: aiApiKey,
          ...this.getProviderApiKeyEnv(deployment.model, aiApiKey),
          ...(deployment.systemPrompt ? { SYSTEM_PROMPT: deployment.systemPrompt } : {}),
        },
        name: `bot_${deployment.id.slice(0, 8)}`,
        volumePath,
      });
      containerId = result.containerId;
    } catch {
      await this.prisma.deployment.update({
        where: { id: deployment.id },
        data: { status: 'FAILED' },
      });
      await this.activityService.logEvent(
        deployment.id,
        'FAILED',
        'Restart failed — container creation error',
      );
      this.logger.error(`Container creation failed for deployment ${deployment.id}`);
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Failed to create container' },
        ],
      });
    }

    // Container created — stay in DEPLOYING; health cron will flip to RUNNING once bot initializes
    const updated = await this.prisma.deployment.update({
      where: { id: deployment.id },
      data: {
        status: 'DEPLOYING',
        containerId,
        volumePath,
      },
    });
    await this.activityService.logEvent(deployment.id, 'RESTARTED', 'Bot restarting...');
    return updated;
  }

  /** Stop a deployment: remove container, mark as STOPPED. */
  async stop(userId: string, deploymentId: string): Promise<Deployment> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (deployment.status === 'STOPPED') {
      throw new ConflictException({
        errors: [
          { code: ErrorCodes.DEPLOY.ALREADY_STOPPED, message: 'Deployment is already stopped' },
        ],
      });
    }

    // Clean up container
    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }

    // Update record
    const updated = await this.prisma.deployment.update({
      where: { id: deployment.id },
      data: {
        status: 'STOPPED',
        containerId: null,
        webhookUrl: null,
      },
    });
    await this.activityService.logEvent(deployment.id, 'STOPPED', 'Bot stopped by user');
    return updated;
  }

  /** Remove all deployments for a user: stop containers and delete DB records. */
  async removeAllByUser(userId: string): Promise<number> {
    const deployments = await this.prisma.deployment.findMany({
      where: { userId },
    });

    for (const deployment of deployments) {
      if (deployment.containerId) {
        try {
          await this.dockerService.stopContainer(deployment.containerId);
          await this.dockerService.removeContainer(deployment.containerId);
        } catch {
          this.logger.error(
            `Failed to remove container ${deployment.containerId} for deployment ${deployment.id}`,
          );
        }
      }
      this.cleanupVolume(deployment.id);
    }

    const { count } = await this.prisma.deployment.deleteMany({
      where: { userId },
    });

    this.logger.log(`Removed ${count} deployment(s) for user ${userId}`);
    return count;
  }

  /** Remove a deployment: stop container, clean up data, delete DB record. Called by billing webhook on subscription cancel. */
  async remove(userId: string, deploymentId: string): Promise<Deployment> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    // Clean up linked subscription record
    const subscription = await this.prisma.subscription.findUnique({
      where: { deploymentId },
    });
    if (subscription) {
      await this.prisma.subscription.delete({ where: { id: subscription.id } });
    }

    // Clean up usage records
    await this.prisma.usageRecord.deleteMany({ where: { deploymentId } });

    // Clean up container if still running
    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }

    // Clean up volume directory
    this.cleanupVolume(deployment.id);

    // Delete DB record
    return this.prisma.deployment.delete({
      where: { id: deployment.id },
    });
  }
}
