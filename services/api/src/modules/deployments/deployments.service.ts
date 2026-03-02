import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
  existsSync,
  chownSync,
  statSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ErrorCodes } from '@startclaw/shared';
import { encrypt, decrypt } from '../../common/crypto.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DockerService } from './docker.service.js';
import { GatewayService } from './gateway.service.js';
import { ActivityService } from './activity.service.js';
import type { CreateDeploymentDto } from './dto/create-deployment.dto.js';
import type { UpdateDeploymentDto } from './dto/update-deployment.dto.js';
import type { CronJobDto, UpdateCronJobsDto } from './dto/cron-job.dto.js';
import type { AppConfig } from '../../config/configuration.js';
import type { Deployment } from '@prisma/client';

@Injectable()
export class DeploymentsService {
  private readonly logger = new Logger(DeploymentsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly dockerService: DockerService,
    private readonly gatewayService: GatewayService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly activityService: ActivityService,
  ) {}

  private networkName(deploymentId: string): string {
    return `net_${deploymentId}`;
  }

  private encryptToken(token: string): string {
    return encrypt(token, this.configService.get('encryptionKey', { infer: true }));
  }

  private decryptToken(token: string): string {
    return decrypt(token, this.configService.get('encryptionKey', { infer: true }));
  }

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
        return { GEMINI_API_KEY: apiKey };
      default:
        return {};
    }
  }

  /** Build optional env vars for bot containers (web search, etc.). */
  private getPlatformEnvVars(): Record<string, string> {
    const vars: Record<string, string> = {};
    const braveKey = this.configService.get('openclaw.braveApiKey', { infer: true });
    if (braveKey) {
      vars['BRAVE_API_KEY'] = braveKey;
    }
    return vars;
  }

  /** Generate and ensure the volume path for a deployment. */
  private ensureVolumePath(deploymentId: string): string {
    const dataDir = this.configService.get('openclaw.dataDir', { infer: true });
    const volumePath = resolve(join(dataDir, deploymentId, 'openclaw'));
    mkdirSync(volumePath, { recursive: true });
    // Bot container runs as botuser (uid 1001) — ensure it can write to the volume
    try {
      chownSync(volumePath, 1001, 1001);
    } catch {
      // chown requires root — safe to skip in local dev (container runs as current user)
    }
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

  /** Workspace file names mapped to DTO field names. */
  private static readonly WORKSPACE_FILES: Record<string, string> = {
    soulMd: 'SOUL.md',
    agentsMd: 'AGENTS.md',
    toolsMd: 'TOOLS.md',
    userMd: 'USER.md',
  };

  /** Read workspace files from a deployment's volume. */
  readWorkspaceFiles(volumePath: string | null): Record<string, string> {
    const result: Record<string, string> = { soulMd: '', agentsMd: '', toolsMd: '', userMd: '' };
    if (!volumePath) return result;

    const workspaceDir = join(volumePath, 'workspace');
    for (const [field, filename] of Object.entries(DeploymentsService.WORKSPACE_FILES)) {
      const filePath = join(workspaceDir, filename);
      try {
        if (existsSync(filePath)) {
          result[field] = readFileSync(filePath, 'utf-8');
        }
      } catch {
        this.logger.warn(`Failed to read workspace file ${filePath}`);
      }
    }
    return result;
  }

  /** Write workspace files to a deployment's volume. Returns true if any file changed. */
  private writeWorkspaceFiles(
    volumePath: string,
    files: Record<string, string | null | undefined>,
  ): boolean {
    const workspaceDir = join(volumePath, 'workspace');
    mkdirSync(workspaceDir, { recursive: true });

    let changed = false;
    for (const [field, filename] of Object.entries(DeploymentsService.WORKSPACE_FILES)) {
      const value = files[field];
      if (value === undefined) continue;

      const filePath = join(workspaceDir, filename);
      const current = existsSync(filePath) ? readFileSync(filePath, 'utf-8') : '';
      const newContent = value ?? '';

      if (current !== newContent) {
        writeFileSync(filePath, newContent, 'utf-8');
        changed = true;
      }
    }
    return changed;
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

  private static readonly SKILLS_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour

  /** Validate that all skill slugs exist in the ClawHub skills catalog. */
  private async validateSkills(slugs: string[]): Promise<void> {
    if (slugs.length === 0) return;
    const existing = await this.prisma.clawHubSkill.findMany({
      where: { slug: { in: slugs } },
      select: { slug: true },
    });
    const found = new Set(existing.map((s) => s.slug));
    const invalid = slugs.filter((s) => !found.has(s));
    if (invalid.length > 0) {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.DEPLOY.INVALID_SKILL,
            message: `Unknown skills: ${invalid.join(', ')}`,
          },
        ],
      });
    }
  }

  private static readonly DEFAULT_MODEL = 'gpt';

  /** Register a new deployment record without starting a container (awaits payment). */
  async register(userId: string, dto: CreateDeploymentDto): Promise<Deployment> {
    const model = dto.model ?? DeploymentsService.DEFAULT_MODEL;
    await this.validateModel(model);

    return this.prisma.deployment.create({
      data: {
        userId,
        botName: dto.botName,
        platform: dto.platform.toUpperCase() as 'TELEGRAM' | 'DISCORD' | 'WHATSAPP' | 'SLACK',
        platformToken: this.encryptToken(dto.platformToken),
        slackAppToken: dto.slackAppToken ? this.encryptToken(dto.slackAppToken) : null,
        model,
        systemPrompt: dto.systemPrompt ?? null,
        skills: dto.skills ?? [],
        ownerChatId: dto.ownerChatId ?? null,
        status: 'PENDING_PAYMENT',
      },
    });
  }

  /** Cancel a PENDING_PAYMENT deployment (no container to clean up). */
  async cancelPending(userId: string, deploymentId: string): Promise<void> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (deployment.status !== 'PENDING_PAYMENT') {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.DEPLOY.CONTAINER_FAILED,
            message: 'Only pending-payment deployments can be cancelled',
          },
        ],
      });
    }

    await this.prisma.deployment.delete({ where: { id: deploymentId } });
  }

  /** Deploy a new bot: create container, register webhook, save record. */
  async deploy(userId: string, dto: CreateDeploymentDto): Promise<Deployment> {
    const model = dto.model ?? DeploymentsService.DEFAULT_MODEL;
    await this.validateModel(model);
    await this.validateSkills(dto.skills ?? []);

    const aiApiKey = this.getAiApiKey(model);

    // Create DB record with DEPLOYING status
    const deployment = await this.prisma.deployment.create({
      data: {
        userId,
        botName: dto.botName,
        platform: dto.platform.toUpperCase() as 'TELEGRAM' | 'DISCORD' | 'WHATSAPP' | 'SLACK',
        platformToken: this.encryptToken(dto.platformToken),
        slackAppToken: dto.slackAppToken ? this.encryptToken(dto.slackAppToken) : null,
        model,
        systemPrompt: dto.systemPrompt ?? null,
        skills: dto.skills ?? [],
        ownerChatId: dto.ownerChatId ?? null,
        status: 'DEPLOYING',
      },
    });

    const skillSlugs = deployment.skills;

    // Create volume directory for persistent storage
    const volumePath = this.ensureVolumePath(deployment.id);

    // Clean up any stale container with the expected name
    const containerName = `bot_${deployment.id}`;
    await this.dockerService.removeContainerByName(containerName);

    // Create isolated network for this bot
    const netName = this.networkName(deployment.id);
    await this.dockerService.createNetwork(netName);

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
          AI_MODEL: model,
          AI_API_KEY: aiApiKey,
          ...this.getProviderApiKeyEnv(model, aiApiKey),
          ...this.getPlatformEnvVars(),
          ...(dto.systemPrompt ? { SYSTEM_PROMPT: dto.systemPrompt } : {}),
          ...(dto.slackAppToken ? { SLACK_APP_TOKEN: dto.slackAppToken } : {}),
          ...(skillSlugs.length > 0 ? { SKILLS: skillSlugs.join(',') } : {}),
          ...(deployment.ownerChatId ? { OWNER_CHAT_ID: deployment.ownerChatId } : {}),
        },
        name: `bot_${deployment.id}`,
        networkName: netName,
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

    if (dto.skills !== undefined) {
      await this.validateSkills(dto.skills);
    }

    const skillsChanged =
      dto.skills !== undefined &&
      (dto.skills.length !== deployment.skills.length ||
        dto.skills.some((s, i) => s !== deployment.skills[i]));

    // Enforce 1-hour cooldown between skill changes
    if (skillsChanged && deployment.lastSkillsChangedAt) {
      const elapsed = Date.now() - deployment.lastSkillsChangedAt.getTime();
      if (elapsed < DeploymentsService.SKILLS_COOLDOWN_MS) {
        const remainingMin = Math.ceil((DeploymentsService.SKILLS_COOLDOWN_MS - elapsed) / 60_000);
        throw new BadRequestException({
          errors: [
            {
              code: ErrorCodes.DEPLOY.SKILLS_COOLDOWN,
              message: `Skills can be changed in ${remainingMin} minute${remainingMin === 1 ? '' : 's'}`,
            },
          ],
        });
      }
    }

    let needsRestart =
      (dto.model !== undefined && dto.model !== deployment.model) ||
      (dto.systemPrompt !== undefined && dto.systemPrompt !== deployment.systemPrompt);

    // Build update data from provided fields
    const updateData: Record<string, unknown> = {};
    if (dto.botName !== undefined) updateData.botName = dto.botName;
    if (dto.model !== undefined) updateData.model = dto.model;
    if (dto.systemPrompt !== undefined) updateData.systemPrompt = dto.systemPrompt;
    if (dto.skills !== undefined) updateData.skills = dto.skills;
    if (skillsChanged) updateData.lastSkillsChangedAt = new Date();
    if (dto.platformToken !== undefined) {
      updateData.platformToken = this.encryptToken(dto.platformToken);
      needsRestart = true;
    }
    if (dto.slackAppToken !== undefined && deployment.platform === 'SLACK') {
      updateData.slackAppToken = this.encryptToken(dto.slackAppToken);
      needsRestart = true;
    }
    if (dto.ownerChatId !== undefined) {
      updateData.ownerChatId = dto.ownerChatId || null;
      needsRestart = true;
    }

    const updated = await this.prisma.deployment.update({
      where: { id: deployment.id },
      data: updateData,
    });

    // Write workspace files to volume if provided
    if (deployment.volumePath) {
      const workspaceFields: Record<string, string | null | undefined> = {};
      if (dto.soulMd !== undefined) workspaceFields.soulMd = dto.soulMd;
      if (dto.agentsMd !== undefined) workspaceFields.agentsMd = dto.agentsMd;
      if (dto.toolsMd !== undefined) workspaceFields.toolsMd = dto.toolsMd;
      if (dto.userMd !== undefined) workspaceFields.userMd = dto.userMd;

      if (Object.keys(workspaceFields).length > 0) {
        const filesChanged = this.writeWorkspaceFiles(deployment.volumePath, workspaceFields);
        if (filesChanged) needsRestart = true;
      }
    }

    // Build activity message
    const changes: string[] = [];
    if (dto.botName !== undefined && dto.botName !== deployment.botName) changes.push('name');
    if (dto.model !== undefined && dto.model !== deployment.model) changes.push('model');
    if (dto.systemPrompt !== undefined && dto.systemPrompt !== deployment.systemPrompt)
      changes.push('system prompt');
    if (skillsChanged) changes.push('skills');
    if (dto.soulMd !== undefined) changes.push('personality');
    if (dto.agentsMd !== undefined) changes.push('agent instructions');
    if (dto.toolsMd !== undefined) changes.push('tool guidance');
    if (dto.userMd !== undefined) changes.push('user profile');
    if (dto.platformToken !== undefined) changes.push('platform token');
    if (dto.slackAppToken !== undefined && deployment.platform === 'SLACK')
      changes.push('app token');
    if (dto.ownerChatId !== undefined) changes.push('owner chat ID');

    if (changes.length > 0) {
      await this.activityService.logEvent(
        deployment.id,
        'UPDATED',
        `Bot config updated: ${changes.join(', ')}`,
      );
    }

    // Skills changes always trigger a full container recreate (env vars must change)
    if (skillsChanged && deployment.containerId) {
      return this.recreateContainer(updated, 'Bot restarting (skills changed)...');
    }

    // Restart container if config changed and bot is active
    if (needsRestart && (deployment.status === 'RUNNING' || deployment.status === 'DEPLOYING')) {
      return this.recreateContainer(updated, 'Bot restarting...');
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

  /** Find a single deployment by ID (no user filter — admin use). */
  async findOneById(deploymentId: string): Promise<Deployment> {
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
    });

    if (!deployment) {
      throw new NotFoundException({
        errors: [{ code: ErrorCodes.DEPLOY.NOT_FOUND, message: 'Deployment not found' }],
      });
    }

    return deployment;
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

  /** Get workspace files for a deployment. */
  async getWorkspaceFiles(userId: string, deploymentId: string): Promise<Record<string, string>> {
    const deployment = await this.findOneByUser(userId, deploymentId);
    return this.readWorkspaceFiles(deployment.volumePath);
  }

  /** Recreate a deployment's container: stop old, create new with current DB state. */
  private async recreateContainer(
    deployment: Deployment,
    activityMessage: string,
  ): Promise<Deployment> {
    // Clean up old container by ID
    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }

    // Also clean up any stale container with the expected name
    const containerName = `bot_${deployment.id}`;
    await this.dockerService.removeContainerByName(containerName);

    // Ensure volume path exists
    const volumePath = deployment.volumePath ?? this.ensureVolumePath(deployment.id);

    const skillSlugs = deployment.skills;
    const aiApiKey = this.getAiApiKey(deployment.model);

    // Ensure isolated network exists (may have been removed when bot was stopped)
    const netName = this.networkName(deployment.id);
    await this.dockerService.createNetwork(netName);

    // Create new container
    let containerId: string;
    try {
      const botImage = this.configService.get('openclaw.botImage', { infer: true });
      const result = await this.dockerService.createContainer({
        imageName: botImage,
        envVars: {
          NODE_OPTIONS: '--max-old-space-size=3072',
          PLATFORM_TYPE: deployment.platform.toLowerCase(),
          PLATFORM_TOKEN: this.decryptToken(deployment.platformToken),
          AI_MODEL: deployment.model,
          AI_API_KEY: aiApiKey,
          ...this.getProviderApiKeyEnv(deployment.model, aiApiKey),
          ...this.getPlatformEnvVars(),
          ...(deployment.systemPrompt ? { SYSTEM_PROMPT: deployment.systemPrompt } : {}),
          ...(deployment.slackAppToken
            ? { SLACK_APP_TOKEN: this.decryptToken(deployment.slackAppToken) }
            : {}),
          ...(skillSlugs.length > 0 ? { SKILLS: skillSlugs.join(',') } : {}),
          ...(deployment.ownerChatId ? { OWNER_CHAT_ID: deployment.ownerChatId } : {}),
        },
        name: containerName,
        networkName: netName,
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
        lastRestartedAt: new Date(),
      },
    });
    await this.activityService.logEvent(deployment.id, 'RESTARTED', activityMessage);
    return updated;
  }

  /** Restart a deployment: stop old container, create new one, re-register webhook. */
  async restart(userId: string, deploymentId: string): Promise<Deployment> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    // Block restart only while a deploy is in progress
    if (deployment.status === 'DEPLOYING') {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.DEPLOY.ALREADY_RUNNING,
            message: 'Bot is currently deploying, please wait',
          },
        ],
      });
    }

    // Require an active subscription (or admin role) before restarting
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.role !== 'ADMIN') {
      const subscription = await this.prisma.subscription.findUnique({
        where: { deploymentId },
      });
      if (!subscription || subscription.status !== 'active') {
        throw new ForbiddenException({
          errors: [
            {
              code: ErrorCodes.DEPLOY.PAYMENT_REQUIRED,
              message: 'An active subscription is required to restart this bot',
            },
          ],
        });
      }
    }

    return this.recreateContainer(deployment, 'Bot restarting...');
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

    // Clean up container and its isolated network
    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }
    await this.dockerService.removeNetwork(this.networkName(deployment.id));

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
      await this.dockerService.removeNetwork(this.networkName(deployment.id));
      this.cleanupVolume(deployment.id);
    }

    const { count } = await this.prisma.deployment.deleteMany({
      where: { userId },
    });

    this.logger.log(`Removed ${count} deployment(s) for user ${userId}`);
    return count;
  }

  /** Parse OpenClaw cron list JSON into our DTO format. */
  private parseOpenclawCronJobs(raw: string): CronJobDto[] {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const jobs =
        (Array.isArray(parsed) ? parsed : (parsed['jobs'] as Record<string, unknown>[])) ?? [];
      return jobs.map((entry: Record<string, unknown>) => {
        const schedule = entry['schedule'] as Record<string, unknown> | undefined;
        const payload = entry['payload'] as Record<string, unknown> | undefined;
        return {
          jobId: String((entry['id'] as string | undefined) ?? ''),
          name: String((entry['name'] as string | undefined) ?? ''),
          enabled: entry['enabled'] !== false,
          schedule: {
            kind: (schedule?.['kind'] as 'cron' | 'every') ?? 'cron',
            expr: schedule?.['expr'] as string | undefined,
            everyMs: schedule?.['everyMs'] as number | undefined,
            tz: schedule?.['tz'] as string | undefined,
          },
          message: String((payload?.['message'] as string | undefined) ?? ''),
        };
      });
    } catch {
      return [];
    }
  }

  /** Read cron jobs from a running container via `openclaw cron list`. */
  private async readCronJobsFromContainer(containerId: string): Promise<CronJobDto[]> {
    try {
      const output = await this.dockerService.execInContainer(containerId, [
        'openclaw',
        'cron',
        'list',
        '--json',
      ]);
      return this.parseOpenclawCronJobs(output);
    } catch (error) {
      this.logger.warn(
        `Failed to read cron jobs from container ${containerId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  /** Read cron jobs from a deployment's volume (fallback when container is not running). */
  readCronJobs(volumePath: string | null): CronJobDto[] {
    if (!volumePath) return [];

    const filePath = join(volumePath, 'cron', 'jobs.json');
    try {
      if (!existsSync(filePath)) return [];
      const raw = readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const jobs = (parsed['jobs'] ?? parsed) as Record<string, unknown>[];
      if (!Array.isArray(jobs)) return [];
      return jobs.map((entry) => {
        const schedule = entry['schedule'] as Record<string, unknown> | undefined;
        const payload = entry['payload'] as Record<string, unknown> | undefined;
        return {
          jobId: String(
            (entry['id'] as string | undefined) ?? (entry['jobId'] as string | undefined) ?? '',
          ),
          name: String((entry['name'] as string | undefined) ?? ''),
          enabled: entry['enabled'] !== false,
          schedule: {
            kind: (schedule?.['kind'] as 'cron' | 'every') ?? 'cron',
            expr: schedule?.['expr'] as string | undefined,
            everyMs: schedule?.['everyMs'] as number | undefined,
            tz: schedule?.['tz'] as string | undefined,
          },
          message: String((payload?.['message'] as string | undefined) ?? ''),
        };
      });
    } catch {
      this.logger.warn(`Failed to read cron jobs from ${filePath}`);
      return [];
    }
  }

  /** Sync desired cron jobs to a running container via `openclaw cron` CLI. */
  private async syncCronJobsToContainer(containerId: string, desired: CronJobDto[]): Promise<void> {
    // 1. Get current jobs from the container
    const current = await this.readCronJobsFromContainer(containerId);
    const currentIds = new Set(current.map((j) => j.jobId));
    const desiredIds = new Set(desired.map((j) => j.jobId));

    // 2. Remove jobs that are no longer in the desired list
    for (const job of current) {
      if (!desiredIds.has(job.jobId)) {
        await this.dockerService.execInContainer(containerId, [
          'openclaw',
          'cron',
          'remove',
          job.jobId,
        ]);
      }
    }

    // 3. Add new jobs / update existing ones
    for (const job of desired) {
      if (currentIds.has(job.jobId)) {
        // Update existing: remove + re-add (openclaw cron edit has limited options)
        await this.dockerService.execInContainer(containerId, [
          'openclaw',
          'cron',
          'remove',
          job.jobId,
        ]);
      }

      const cmd = [
        'openclaw',
        'cron',
        'add',
        '--name',
        job.name,
        '--message',
        job.message,
        '--announce',
        '--best-effort-deliver',
      ];

      if (job.schedule.kind === 'cron' && job.schedule.expr) {
        cmd.push('--cron', job.schedule.expr);
      } else if (job.schedule.kind === 'every' && job.schedule.everyMs) {
        cmd.push('--every', `${job.schedule.everyMs / 60_000}m`);
      }

      if (job.schedule.tz) {
        cmd.push('--tz', job.schedule.tz);
      }

      if (!job.enabled) {
        cmd.push('--disabled');
      }

      await this.dockerService.execInContainer(containerId, cmd);
    }
  }

  /** Get cron jobs for a deployment. */
  async getCronJobs(userId: string, deploymentId: string): Promise<CronJobDto[]> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    // Prefer reading from running container for accurate state
    if (deployment.containerId && deployment.status === 'RUNNING') {
      return this.readCronJobsFromContainer(deployment.containerId);
    }

    return this.readCronJobs(deployment.volumePath);
  }

  /** Update cron jobs for a deployment. */
  async updateCronJobs(
    userId: string,
    deploymentId: string,
    dto: UpdateCronJobsDto,
  ): Promise<CronJobDto[]> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (!deployment.containerId || deployment.status !== 'RUNNING') {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.DEPLOY.NOT_RUNNING,
            message: 'Bot must be running to update cron jobs',
          },
        ],
      });
    }

    try {
      await this.syncCronJobsToContainer(deployment.containerId, dto.jobs);
    } catch (error) {
      this.logger.error(
        `Failed to sync cron jobs to container: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.CRON_WRITE_FAILED, message: 'Failed to update cron jobs' },
        ],
      });
    }

    await this.activityService.logEvent(
      deployment.id,
      'UPDATED',
      `Cron jobs updated (${dto.jobs.length} job${dto.jobs.length === 1 ? '' : 's'})`,
    );

    return this.readCronJobsFromContainer(deployment.containerId);
  }

  /** Initiate WhatsApp QR pairing for a deployment. */
  /** Start WhatsApp QR pairing. Pass force=true to clear stale credentials first. */
  async startWhatsAppQr(
    userId: string,
    deploymentId: string,
    force = false,
  ): Promise<{ qrDataUrl: string; alreadyLinked: boolean; message: string }> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (deployment.platform !== 'WHATSAPP') {
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.WHATSAPP_NOT_APPLICABLE, message: 'Not a WhatsApp deployment' },
        ],
      });
    }

    if (deployment.status !== 'RUNNING') {
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.NOT_RUNNING, message: 'Bot must be running to pair WhatsApp' },
        ],
      });
    }

    if (!deployment.containerId || !deployment.volumePath) {
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Container not available' }],
      });
    }

    try {
      // Check channels.status to determine if WhatsApp is actively connected.
      let isConnected = false;
      try {
        const status = (await this.gatewayService.rpcCall(
          deployment.containerId,
          'channels.status',
          {},
        )) as {
          channels?: { whatsapp?: { connected?: boolean } };
        };
        isConnected = status?.channels?.whatsapp?.connected === true;
      } catch {
        // channels.status may fail if gateway is busy — assume not connected
      }

      if (isConnected) {
        return { qrDataUrl: '', alreadyLinked: true, message: 'WhatsApp is already linked.' };
      }

      // When force=true (first click), clear stale credentials so Baileys doesn't
      // loop on 401 reconnects. Auto-refreshes pass force=false to avoid destroying
      // credentials that were just saved after a successful QR scan.
      if (force) {
        const credsPath = join(deployment.volumePath, 'credentials', 'whatsapp');
        if (existsSync(credsPath)) {
          this.logger.log(`Clearing stale WhatsApp credentials for ${deploymentId}`);
          rmSync(credsPath, { recursive: true, force: true });
        }
        // Recreate the directory so Baileys can save fresh credentials after QR scan.
        // Must chown to botuser (uid 1001) — mkdirSync creates as root (the API process user),
        // but the bot container writes credentials as uid 1001.
        const defaultPath = join(credsPath, 'default');
        mkdirSync(defaultPath, { recursive: true });
        try {
          chownSync(credsPath, 1001, 1001);
          chownSync(defaultPath, 1001, 1001);
        } catch {
          // chown requires root — safe to skip in local dev
        }
      }

      // When force=true the container may be mid-401-retry with exponential backoff,
      // so web.login.start can take 20-30s to respond. Use a longer timeout.
      const payload = (await this.gatewayService.rpcCall(
        deployment.containerId,
        'web.login.start',
        { force },
        force ? 45_000 : 15_000,
      )) as {
        qrDataUrl?: string;
        alreadyLinked?: boolean;
        message?: string;
      };

      return {
        qrDataUrl: payload?.qrDataUrl ?? '',
        alreadyLinked: payload?.alreadyLinked === true,
        message: payload?.alreadyLinked === true ? (payload?.message ?? '') : '',
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`WhatsApp QR start failed for ${deploymentId}: ${errorMsg}`);
      const isStarting =
        errorMsg.includes('non-101') ||
        errorMsg.includes('ECONNREFUSED') ||
        errorMsg.includes('ws closed');
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.DEPLOY.GATEWAY_UNREACHABLE,
            message: isStarting
              ? 'Bot is still starting up. Please wait a moment and try again.'
              : 'Failed to start WhatsApp pairing',
          },
        ],
      });
    }
  }

  /** Check WhatsApp pairing status for a deployment. */
  async getWhatsAppStatus(
    userId: string,
    deploymentId: string,
  ): Promise<{ connected: boolean; message: string }> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (deployment.platform !== 'WHATSAPP') {
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.WHATSAPP_NOT_APPLICABLE, message: 'Not a WhatsApp deployment' },
        ],
      });
    }

    if (deployment.status !== 'RUNNING') {
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.NOT_RUNNING, message: 'Bot must be running to check status' },
        ],
      });
    }

    if (!deployment.containerId || !deployment.volumePath) {
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Container not available' }],
      });
    }

    try {
      const payload = (await this.gatewayService.rpcCall(
        deployment.containerId,
        'web.login.wait',
        { timeoutMs: 5_000 },
        8_000,
      )) as { connected?: boolean; message?: string };

      let isConnected = payload?.connected ?? false;

      // web.login.wait may return connected=false after a 515 reconnect even though
      // credentials were saved. Fall back to channels.status, but only trust
      // linked=true when credentials are fresh (< 2min old) to avoid false positives
      // from stale credentials that would trigger 401 loops.
      if (!isConnected && deployment.volumePath) {
        try {
          const status = (await this.gatewayService.rpcCall(
            deployment.containerId,
            'channels.status',
            {},
          )) as { channels?: { whatsapp?: { linked?: boolean } } };
          if (status?.channels?.whatsapp?.linked === true) {
            const credsFile = join(
              deployment.volumePath,
              'credentials',
              'whatsapp',
              'default',
              'creds.json',
            );
            try {
              const ageMs = Date.now() - statSync(credsFile).mtimeMs;
              if (ageMs < 120_000) {
                this.logger.log(
                  `Fresh WhatsApp credentials detected for ${deploymentId} (${Math.round(ageMs / 1000)}s old)`,
                );
                isConnected = true;
              }
            } catch {
              // creds.json doesn't exist — not linked
            }
          }
        } catch {
          // channels.status may fail during 515 reconnect — ignore
        }
      }

      if (isConnected) {
        this.logger.log(
          `WhatsApp paired for ${deploymentId}, restarting container to start provider`,
        );
        await this.dockerService.restartContainer(deployment.containerId);
      }

      return {
        connected: isConnected,
        message: payload?.message ?? '',
      };
    } catch (error) {
      // Don't throw — the frontend polls this endpoint frequently.
      // Errors here usually mean the QR was refreshed or the gateway is busy.
      this.logger.warn(
        `WhatsApp status check failed for ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { connected: false, message: '' };
    }
  }

  /** Lightweight check whether WhatsApp is linked and running via channels.status. */
  async getWhatsAppLinked(
    userId: string,
    deploymentId: string,
  ): Promise<{ linked: boolean; running: boolean }> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (
      deployment.platform !== 'WHATSAPP' ||
      deployment.status !== 'RUNNING' ||
      !deployment.containerId
    ) {
      return { linked: false, running: false };
    }

    try {
      const status = (await this.gatewayService.rpcCall(
        deployment.containerId,
        'channels.status',
        {},
      )) as { channels?: { whatsapp?: { linked?: boolean; running?: boolean } } };
      const wa = status?.channels?.whatsapp;
      return { linked: wa?.linked === true, running: wa?.running === true };
    } catch {
      return { linked: false, running: false };
    }
  }

  /** Restart any deployment (admin — no userId filter, works on any status). */
  async adminRestart(deploymentId: string): Promise<Deployment> {
    const deployment = await this.findOneById(deploymentId);
    return this.recreateContainer(deployment, 'Bot restarted by admin');
  }

  /** Stop any deployment (admin — no userId filter). */
  async adminStop(deploymentId: string): Promise<Deployment> {
    const deployment = await this.findOneById(deploymentId);

    if (deployment.status === 'STOPPED') {
      throw new ConflictException({
        errors: [
          { code: ErrorCodes.DEPLOY.ALREADY_STOPPED, message: 'Deployment is already stopped' },
        ],
      });
    }

    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }
    await this.dockerService.removeNetwork(this.networkName(deployment.id));

    const updated = await this.prisma.deployment.update({
      where: { id: deployment.id },
      data: {
        status: 'STOPPED',
        containerId: null,
        webhookUrl: null,
      },
    });
    await this.activityService.logEvent(deployment.id, 'STOPPED', 'Bot stopped by admin');
    return updated;
  }

  /** Remove any deployment (admin — no userId filter). */
  async adminRemove(deploymentId: string): Promise<Deployment> {
    const deployment = await this.findOneById(deploymentId);

    const subscription = await this.prisma.subscription.findUnique({
      where: { deploymentId },
    });
    if (subscription) {
      await this.prisma.subscription.delete({ where: { id: subscription.id } });
    }

    await this.prisma.usageRecord.deleteMany({ where: { deploymentId } });

    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }
    await this.dockerService.removeNetwork(this.networkName(deployment.id));

    this.cleanupVolume(deployment.id);

    return this.prisma.deployment.delete({
      where: { id: deployment.id },
    });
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

    // Clean up container and its isolated network
    if (deployment.containerId) {
      await this.dockerService.stopContainer(deployment.containerId);
      await this.dockerService.removeContainer(deployment.containerId);
    }
    await this.dockerService.removeNetwork(this.networkName(deployment.id));

    // Clean up volume directory
    this.cleanupVolume(deployment.id);

    // Delete DB record
    return this.prisma.deployment.delete({
      where: { id: deployment.id },
    });
  }
}
