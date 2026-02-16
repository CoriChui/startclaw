import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCodes } from '@startclaw/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DockerService } from './docker.service.js';
import { TelegramService } from './telegram.service.js';
import { getModelById } from '../models/models.registry.js';
import type { CreateDeploymentDto } from './dto/create-deployment.dto.js';
import type { AppConfig } from '../../config/configuration.js';
import type { Deployment } from '@prisma/client';

@Injectable()
export class DeploymentsService {
  private readonly logger = new Logger(DeploymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dockerService: DockerService,
    private readonly telegramService: TelegramService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  /** Deploy a new bot: create container, register webhook, save record. */
  async deploy(userId: string, dto: CreateDeploymentDto): Promise<Deployment> {
    const model = getModelById(dto.model);
    if (!model) {
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: `Unknown model: ${dto.model}` }],
      });
    }

    // Create DB record with DEPLOYING status
    const deployment = await this.prisma.deployment.create({
      data: {
        userId,
        botName: dto.botName,
        telegramToken: dto.telegramToken,
        model: dto.model,
        systemPrompt: dto.systemPrompt ?? null,
        status: 'DEPLOYING',
      },
    });

    // Create Docker container
    let containerId: string;
    try {
      const botImage = this.configService.get('openclaw.botImage', { infer: true });
      const result = await this.dockerService.createContainer({
        imageName: botImage,
        envVars: {
          TELEGRAM_TOKEN: dto.telegramToken,
          AI_MODEL: dto.model,
          ...(dto.systemPrompt ? { SYSTEM_PROMPT: dto.systemPrompt } : {}),
        },
        name: `bot_${deployment.id.slice(0, 8)}`,
      });
      containerId = result.containerId;
    } catch (error) {
      // Container creation failed — mark as FAILED
      await this.prisma.deployment.update({
        where: { id: deployment.id },
        data: { status: 'FAILED' },
      });
      this.logger.error(`Container creation failed for deployment ${deployment.id}`);
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Failed to create container' }],
      });
    }

    // Register Telegram webhook
    const webhookUrl = this.telegramService.buildWebhookUrl(deployment.id);
    try {
      await this.telegramService.setWebhook(dto.telegramToken, webhookUrl);
    } catch (error) {
      // Webhook failed — rollback: remove container, mark as FAILED
      await this.dockerService.removeContainer(containerId);
      await this.prisma.deployment.update({
        where: { id: deployment.id },
        data: { status: 'FAILED' },
      });
      this.logger.error(`Webhook registration failed for deployment ${deployment.id}, container rolled back`);
      throw error;
    }

    // Success — update record to RUNNING
    return this.prisma.deployment.update({
      where: { id: deployment.id },
      data: {
        status: 'RUNNING',
        containerId,
        webhookUrl,
      },
    });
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

    // Clean up old container
    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }

    // Clean up old webhook
    await this.telegramService.deleteWebhook(deployment.telegramToken);

    // Create new container
    const botImage = this.configService.get('openclaw.botImage', { infer: true });
    const { containerId } = await this.dockerService.createContainer({
      imageName: botImage,
      envVars: {
        TELEGRAM_TOKEN: deployment.telegramToken,
        AI_MODEL: deployment.model,
        ...(deployment.systemPrompt ? { SYSTEM_PROMPT: deployment.systemPrompt } : {}),
      },
      name: `bot_${deployment.id.slice(0, 8)}`,
    });

    // Register new webhook
    const webhookUrl = this.telegramService.buildWebhookUrl(deployment.id);
    await this.telegramService.setWebhook(deployment.telegramToken, webhookUrl);

    // Update record
    return this.prisma.deployment.update({
      where: { id: deployment.id },
      data: {
        status: 'RUNNING',
        containerId,
        webhookUrl,
      },
    });
  }

  /** Stop a deployment: remove container, delete webhook, mark as STOPPED. */
  async stop(userId: string, deploymentId: string): Promise<Deployment> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (deployment.status === 'STOPPED') {
      throw new ConflictException({
        errors: [{ code: ErrorCodes.DEPLOY.ALREADY_STOPPED, message: 'Deployment is already stopped' }],
      });
    }

    // Clean up container
    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }

    // Clean up webhook
    await this.telegramService.deleteWebhook(deployment.telegramToken);

    // Update record
    return this.prisma.deployment.update({
      where: { id: deployment.id },
      data: {
        status: 'STOPPED',
        containerId: null,
        webhookUrl: null,
      },
    });
  }
}
