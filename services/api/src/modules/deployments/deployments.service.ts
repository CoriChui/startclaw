import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ErrorCodes } from '@startclaw/shared';
import { encrypt, decrypt } from '../../common/crypto.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DockerService } from './docker.service.js';
import { GatewayService } from './gateway.service.js';
import { ActivityService } from './activity.service.js';
import { TelegramService } from './telegram.service.js';
import { ZeroClawConfigService } from './zeroclaw-config.service.js';
import { VibefollowService } from '../vibefollow/vibefollow.service.js';
import type { SkillInfo } from '@startclaw/shared';
import type { SessionTurn } from '@prisma/client';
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
    private readonly telegramService: TelegramService,
    private readonly zeroClawConfigService: ZeroClawConfigService,
    private readonly vibefollow: VibefollowService,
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

  /** Generate and ensure the volume path for a deployment. */
  private ensureVolumePath(deploymentId: string): string {
    const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true });
    const volumePath = resolve(join(dataDir, deploymentId));
    mkdirSync(volumePath, { recursive: true });
    return volumePath;
  }

  /** Clean up the volume directory for a deployment. */
  private cleanupVolume(deploymentId: string): void {
    const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true });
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

  /** Generate ZeroClaw config and save the gateway token in the DB. */
  private async generateAndSaveConfig(deployment: Deployment): Promise<void> {
    const { nodeControlToken } = this.zeroClawConfigService.generateConfig({
      deploymentId: deployment.id,
      botName: deployment.botName,
      model: deployment.model,
      platform: deployment.platform,
      platformToken: this.decryptToken(deployment.platformToken),
      slackAppToken: deployment.slackAppToken ? this.decryptToken(deployment.slackAppToken) : null,
      systemPrompt: deployment.systemPrompt,
      soulMd: deployment.soulMd,
      userMd: deployment.userMd,
      ownerChatId: deployment.ownerChatId,
    });

    await this.prisma.deployment.update({
      where: { id: deployment.id },
      data: { gatewayToken: this.encryptToken(nodeControlToken) },
    });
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

  /** Deploy a new bot: generate config, create container, save record. */
  async deploy(userId: string, dto: CreateDeploymentDto): Promise<Deployment> {
    const model = dto.model ?? DeploymentsService.DEFAULT_MODEL;
    await this.validateModel(model);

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
        soulMd: dto.soulMd ?? null,
        userMd: dto.userMd ?? null,
        ownerChatId: dto.ownerChatId ?? null,
        status: 'DEPLOYING',
      },
    });

    // Create volume directory for persistent storage
    const volumePath = this.ensureVolumePath(deployment.id);

    // Generate ZeroClaw TOML config and save gateway token
    await this.generateAndSaveConfig(deployment);

    // Clean up any stale container with the expected name
    const containerName = `bot_${deployment.id}`;
    await this.dockerService.removeContainerByName(containerName);

    // Ensure shared internal network exists
    await this.dockerService.ensureInternalNetwork();

    // Create isolated network for this bot
    const netName = this.networkName(deployment.id);
    await this.dockerService.createNetwork(netName);

    // Create Docker container
    let containerId: string;
    try {
      const botImage = this.configService.get('zeroclaw.botImage', { infer: true });
      const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true });
      const result = await this.dockerService.createContainer({
        imageName: botImage,
        name: `bot_${deployment.id}`,
        dataDir,
        deploymentId: deployment.id,
        networkName: netName,
      });
      containerId = result.containerId;
    } catch (error) {
      // Container creation failed — mark as FAILED
      await this.prisma.deployment.update({
        where: { id: deployment.id },
        data: { status: 'FAILED' },
      });
      await this.activityService.logEvent(deployment.id, 'FAILED', 'Container creation failed');
      this.logger.error(
        `Container creation failed for deployment ${deployment.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Failed to create container' },
        ],
      });
    }

    // Register platform-specific commands (e.g. Telegram slash commands)
    await this.registerPlatformCommands(deployment);

    // Set Telegram Mini App menu button (best-effort)
    if (dto.platform.toUpperCase() === 'TELEGRAM') {
      const miniAppUrl = `${this.configService.get('frontendUrl', { infer: true })}/miniapp/${deployment.id}`;
      void this.telegramService.setMenuButton(dto.platformToken, 'Sessions', miniAppUrl);
    }

    // Container created — stay in DEPLOYING; health cron will flip to RUNNING once bot initializes
    const updated = await this.prisma.deployment.update({
      where: { id: deployment.id },
      data: {
        containerId,
        volumePath,
      },
    });

    // Fire feature_used so Vibefollow knows this founder reached an
    // activation moment (first paid bot deployed). Used by the autopilot
    // to skip the "you haven't deployed yet" reminder sequence and instead
    // route them into the "what's next" follow-up.
    const owner = await this.prisma.user.findUnique({ where: { id: userId } });
    if (owner) {
      const deployCount = await this.prisma.deployment.count({ where: { userId } });
      void this.vibefollow.sendFeatureUsed(owner.id, owner.email, {
        feature: 'deployment_created',
        count: deployCount,
      });
    }

    return updated;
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

    let needsRestart =
      (dto.model !== undefined && dto.model !== deployment.model) ||
      (dto.systemPrompt !== undefined && dto.systemPrompt !== deployment.systemPrompt);

    // Build update data from provided fields
    const updateData: Record<string, unknown> = {};
    if (dto.botName !== undefined) updateData.botName = dto.botName;
    if (dto.model !== undefined) updateData.model = dto.model;
    if (dto.systemPrompt !== undefined) updateData.systemPrompt = dto.systemPrompt;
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

    // soulMd and userMd: persist to DB and trigger restart
    if (dto.soulMd !== undefined) {
      updateData.soulMd = dto.soulMd || null;
      needsRestart = true;
    }
    if (dto.userMd !== undefined) {
      updateData.userMd = dto.userMd || null;
      needsRestart = true;
    }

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
    if (dto.soulMd !== undefined) changes.push('personality');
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

  /** Get paginated session history (archived DB turns + live unarchived turns). */
  async getSessionHistory(
    userId: string,
    deploymentId: string,
    offset: number,
    limit: number,
  ): Promise<{ turns: SessionTurn[]; total: number }> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    // Read live turns from trace file
    const liveTurns = this.readLiveTraceTurns(deployment.volumePath);

    // Get archived turn IDs to deduplicate
    const archivedTurnIds = new Set<string>();
    if (liveTurns.length > 0) {
      const existing = await this.prisma.sessionTurn.findMany({
        where: {
          deploymentId,
          turnId: { in: liveTurns.map((t) => t.turnId) },
        },
        select: { turnId: true },
      });
      for (const e of existing) archivedTurnIds.add(e.turnId);
    }

    // Filter out already-archived live turns
    const newLiveTurns = liveTurns.filter((t) => !archivedTurnIds.has(t.turnId));

    // Get total count from DB
    const dbTotal = await this.prisma.sessionTurn.count({ where: { deploymentId } });
    const total = dbTotal + newLiveTurns.length;

    // If offset is within live turns range, include them
    if (offset < newLiveTurns.length) {
      newLiveTurns.sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );

      const liveSlice = newLiveTurns.slice(offset, offset + limit);
      const remaining = limit - liveSlice.length;

      const liveMapped: SessionTurn[] = liveSlice.map((t) => ({
        id: t.turnId,
        deploymentId,
        turnId: t.turnId,
        timestamp: new Date(t.timestamp),
        sender: t.sender,
        userMessage: t.userMessage,
        botResponse: t.botResponse,
        model: t.model,
        inputTokens: t.inputTokens,
        outputTokens: t.outputTokens,
        durationMs: t.durationMs,
        toolCalls: t.toolCalls,
        iterations: t.iterations,
        success: t.success,
      }));

      if (remaining > 0) {
        const dbTurns = await this.prisma.sessionTurn.findMany({
          where: { deploymentId },
          orderBy: { timestamp: 'desc' },
          skip: 0,
          take: remaining,
        });
        return { turns: [...liveMapped, ...dbTurns], total };
      }

      return { turns: liveMapped, total };
    }

    const dbOffset = offset - newLiveTurns.length;
    const dbTurns = await this.prisma.sessionTurn.findMany({
      where: { deploymentId },
      orderBy: { timestamp: 'desc' },
      skip: dbOffset,
      take: limit,
    });

    return { turns: dbTurns, total };
  }

  /** Read unarchived turns from runtime-trace.jsonl. */
  readLiveTraceTurns(volumePath: string | null): {
    turnId: string;
    timestamp: string;
    sender: string;
    userMessage: string;
    botResponse: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
    durationMs: number;
    toolCalls: {
      tool: string;
      arguments: string;
      output: string;
      success: boolean;
      durationMs: number;
    }[];
    iterations: number;
    success: boolean;
    inProgress?: boolean;
  }[] {
    if (!volumePath) return [];

    const tracePath = join(volumePath, 'workspace', 'state', 'runtime-trace.jsonl');
    if (!existsSync(tracePath)) return [];

    let content: string;
    try {
      content = readFileSync(tracePath, 'utf-8');
    } catch {
      return [];
    }

    const lines = content.split('\n').filter(Boolean);
    if (lines.length === 0) return [];

    interface TraceEvent {
      id: string;
      event_type: string;
      turn_id?: string;
      timestamp: string;
      channel?: string;
      model?: string;
      success?: boolean;
      payload: Record<string, unknown>;
    }

    const events: TraceEvent[] = [];
    for (const line of lines) {
      try {
        events.push(JSON.parse(line) as TraceEvent);
      } catch {
        continue;
      }
    }

    // channel_message_inbound events don't have turn_id — associate them
    // with the next event's turn_id by matching sequential order.
    // Build a list of inbound events indexed by position for later linking.
    const inboundByIndex = new Map<number, TraceEvent>();
    for (let i = 0; i < events.length; i++) {
      if (events[i].event_type === 'channel_message_inbound') {
        inboundByIndex.set(i, events[i]);
      }
    }

    // Group events by turn_id (skip events without one)
    const turnEvents = new Map<string, TraceEvent[]>();
    for (const event of events) {
      if (!event.turn_id) continue;
      const existing = turnEvents.get(event.turn_id);
      if (existing) {
        existing.push(event);
      } else {
        turnEvents.set(event.turn_id, [event]);
      }
    }

    // Link inbound events to turns: find the first event after each inbound
    // that has a turn_id, and attach the inbound to that turn.
    for (const [idx, inbound] of inboundByIndex) {
      if (inbound.turn_id) {
        // Already has a turn_id, add to that turn
        const existing = turnEvents.get(inbound.turn_id);
        if (existing && !existing.includes(inbound)) existing.push(inbound);
        continue;
      }
      // Search forward for the next event with a turn_id
      for (let j = idx + 1; j < events.length; j++) {
        if (events[j].turn_id) {
          const turnId = events[j].turn_id!;
          const existing = turnEvents.get(turnId);
          if (existing) {
            existing.unshift(inbound); // prepend inbound at the start
          }
          break;
        }
      }
    }

    const result: ReturnType<typeof this.readLiveTraceTurns> = [];
    for (const [turnId, turnEvts] of turnEvents) {
      const inbound = turnEvts.find((e) => e.event_type === 'channel_message_inbound');
      const finalResp = turnEvts.find((e) => e.event_type === 'turn_final_response');
      const outbound = turnEvts.find((e) => e.event_type === 'channel_message_outbound');
      const isComplete = !!(finalResp || outbound);
      // Include in-progress turns if they have at least an LLM request (turn has started)
      const hasStarted = turnEvts.some(
        (e) => e.event_type === 'llm_request' || e.event_type === 'tool_call_start',
      );
      // Also include turns that errored out (tool_loop_exhausted / channel_message_error)
      const hasError = turnEvts.some(
        (e) => e.event_type === 'tool_loop_exhausted' || e.event_type === 'channel_message_error',
      );
      if (!isComplete && !hasStarted && !hasError) continue;

      const llmResponses = turnEvts.filter((e) => e.event_type === 'llm_response');
      const toolStarts = turnEvts.filter((e) => e.event_type === 'tool_call_start');
      const toolResults = turnEvts.filter((e) => e.event_type === 'tool_call_result');

      // Aggregate tokens across all LLM iterations
      let inputTokens = 0;
      let outputTokens = 0;
      let cachedInputTokens = 0;
      let model = 'unknown';
      for (const llm of llmResponses) {
        inputTokens += (llm.payload.input_tokens as number) ?? 0;
        outputTokens += (llm.payload.output_tokens as number) ?? 0;
        cachedInputTokens += (llm.payload.cached_input_tokens as number) ?? 0;
        model = (llm.model as string) ?? model;
      }

      const toolCalls = toolStarts.map((start, i) => {
        const toolResult = toolResults[i];
        return {
          tool: (start.payload.tool as string) ?? 'unknown',
          arguments: (start.payload.arguments as string) ?? '',
          output: (toolResult?.payload.output as string) ?? '',
          success: toolResult?.success ?? true,
          durationMs: (toolResult?.payload.duration_ms as number) ?? 0,
        };
      });

      const responseEvent = finalResp ?? outbound;
      const botResponse =
        (finalResp?.payload.text as string) ?? (outbound?.payload.response as string) ?? '';

      result.push({
        turnId,
        timestamp:
          inbound?.timestamp ??
          responseEvent?.timestamp ??
          turnEvts[0]?.timestamp ??
          new Date().toISOString(),
        sender: (inbound?.payload.sender as string) ?? 'unknown',
        userMessage: (inbound?.payload.content_preview as string) ?? '',
        botResponse,
        model,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        durationMs:
          (outbound?.payload.elapsed_ms as number) ??
          (llmResponses[0]?.payload.duration_ms as number) ??
          0,
        toolCalls,
        iterations: llmResponses.length || 1,
        success: hasError ? false : responseEvent?.success !== false,
        ...(isComplete ? {} : { inProgress: true }),
      });
    }

    return result;
  }

  /** Get tool usage stats from runtime-trace.jsonl. */
  async getToolStats(
    userId: string,
    deploymentId: string,
  ): Promise<{ tool: string; count: number; lastUsedAt: string }[]> {
    const deployment = await this.findOneByUser(userId, deploymentId);
    if (!deployment.volumePath) return [];

    const tracePath = join(deployment.volumePath, 'workspace', 'state', 'runtime-trace.jsonl');
    if (!existsSync(tracePath)) return [];

    let content: string;
    try {
      content = readFileSync(tracePath, 'utf-8');
    } catch {
      return [];
    }

    const lines = content.split('\n').filter(Boolean);
    const stats = new Map<string, { count: number; lastUsedAt: string }>();

    for (const line of lines) {
      try {
        const event = JSON.parse(line) as {
          event_type: string;
          timestamp: string;
          payload: Record<string, unknown>;
        };
        if (event.event_type !== 'tool_call_start') continue;

        const tool = (event.payload.tool as string) ?? 'unknown';
        const existing = stats.get(tool);
        if (existing) {
          existing.count++;
          if (event.timestamp > existing.lastUsedAt) {
            existing.lastUsedAt = event.timestamp;
          }
        } else {
          stats.set(tool, { count: 1, lastUsedAt: event.timestamp });
        }
      } catch {
        continue;
      }
    }

    return Array.from(stats.entries())
      .map(([tool, s]) => ({ tool, count: s.count, lastUsedAt: s.lastUsedAt }))
      .sort((a, b) => b.count - a.count);
  }

  /** Get workspace files for a deployment (reads from DB fields). */
  async getWorkspaceFiles(userId: string, deploymentId: string): Promise<Record<string, string>> {
    const deployment = await this.findOneByUser(userId, deploymentId);
    return {
      soulMd: deployment.soulMd ?? '',
      agentsMd: '',
      toolsMd: '',
      userMd: deployment.userMd ?? '',
      systemPrompt: deployment.systemPrompt ?? '',
    };
  }

  /** Recreate a deployment's container: stop old, generate fresh config, create new. */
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
    this.ensureVolumePath(deployment.id);

    // Regenerate ZeroClaw config with fresh tokens
    await this.generateAndSaveConfig(deployment);

    // Ensure shared internal network exists
    await this.dockerService.ensureInternalNetwork();

    // Ensure isolated network exists (may have been removed when bot was stopped)
    const netName = this.networkName(deployment.id);
    await this.dockerService.createNetwork(netName);

    // Create new container
    let containerId: string;
    try {
      const botImage = this.configService.get('zeroclaw.botImage', { infer: true });
      const dataDir = this.configService.get('zeroclaw.dataDir', { infer: true });
      const { apiKey, provider, model } = this.zeroClawConfigService.resolveProviderConfig(
        deployment.model,
      );
      const result = await this.dockerService.createContainer({
        imageName: botImage,
        name: containerName,
        dataDir,
        deploymentId: deployment.id,
        networkName: netName,
        apiKey,
        provider,
        model,
      });
      containerId = result.containerId;
    } catch (error) {
      await this.prisma.deployment.update({
        where: { id: deployment.id },
        data: { status: 'FAILED' },
      });
      await this.activityService.logEvent(
        deployment.id,
        'FAILED',
        'Restart failed — container creation error',
      );
      this.logger.error(
        `Container creation failed for deployment ${deployment.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Failed to create container' },
        ],
      });
    }

    const volumePath = join(
      this.configService.get('zeroclaw.dataDir', { infer: true }),
      deployment.id,
    );

    // Set Telegram Mini App menu button on restart (best-effort)
    // Also delete any webhook set while the bot was stopped (so polling can resume)
    if (deployment.platform === 'TELEGRAM') {
      const plainToken = this.decryptToken(deployment.platformToken);
      const miniAppUrl = `${this.configService.get('frontendUrl', { infer: true })}/miniapp/${deployment.id}`;
      void this.telegramService.setMenuButton(plainToken, 'Sessions', miniAppUrl);
      void this.telegramService.deleteWebhook(plainToken);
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

  /** Restart a deployment: stop old container, create new one. */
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

  /** Read cron jobs from a running container via ZeroClaw HTTP API. */
  private async readCronJobsFromContainer(
    deploymentId: string,
    _containerId: string,
  ): Promise<CronJobDto[]> {
    // Read directly from ZeroClaw's cron SQLite DB on the shared volume.
    // This is more reliable than the gateway API which doesn't return all fields.
    try {
      const volumePath = this.ensureVolumePath(deploymentId);
      const dbPath = join(volumePath, 'workspace', 'cron', 'jobs.db');
      if (!existsSync(dbPath)) return [];

      const Database = (await import('better-sqlite3')).default;
      const db = new Database(dbPath, { readonly: true });
      try {
        const rows = db.prepare('SELECT * FROM cron_jobs').all() as Array<{
          id: string;
          name: string | null;
          expression: string;
          schedule: string | null;
          job_type: string;
          prompt: string | null;
          command: string;
          enabled: number;
          delivery: string | null;
        }>;

        return rows.map((row) => {
          // Parse the schedule JSON if present, otherwise derive from expression
          let schedule: CronJobDto['schedule'];
          if (row.schedule) {
            try {
              const parsed = JSON.parse(row.schedule) as Record<string, unknown>;
              const cron = parsed.Cron as Record<string, unknown> | undefined;
              const every = parsed.Every as Record<string, unknown> | undefined;
              schedule = {
                kind: every ? 'every' : 'cron',
                expr: (cron?.expr as string | undefined) ?? row.expression,
                everyMs: every?.interval_ms as number | undefined,
                tz: cron?.tz as string | undefined,
              };
            } catch {
              schedule = { kind: 'cron', expr: row.expression };
            }
          } else {
            schedule = { kind: 'cron', expr: row.expression };
          }

          return {
            jobId: row.id,
            name: row.name ?? row.id,
            enabled: row.enabled === 1,
            schedule,
            message: row.prompt ?? row.command,
          };
        });
      } finally {
        db.close();
      }
    } catch (error) {
      this.logger.warn(
        `Failed to read cron jobs from volume for ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  /** Sync desired cron jobs to a running container via ZeroClaw HTTP API. */
  private async syncCronJobsToContainer(
    deploymentId: string,
    containerId: string,
    desired: CronJobDto[],
  ): Promise<void> {
    // 1. Get current jobs from the container
    const current = await this.readCronJobsFromContainer(deploymentId, containerId);
    const currentIds = new Set(current.map((j) => j.jobId));
    const desiredIds = new Set(desired.map((j) => j.jobId));

    // 2. Remove jobs that are no longer in the desired list
    for (const job of current) {
      if (!desiredIds.has(job.jobId)) {
        await this.gatewayService.removeCronJob(deploymentId, job.jobId);
      }
    }

    // 3. Add new jobs / update existing ones
    for (const job of desired) {
      if (currentIds.has(job.jobId)) {
        // Update existing: remove + re-add
        await this.gatewayService.removeCronJob(deploymentId, job.jobId);
      }

      await this.gatewayService.addCronJob(deploymentId, {
        name: job.name,
        enabled: job.enabled,
        schedule: job.schedule,
        message: job.message,
      });
    }
  }

  /** Get cron jobs for a deployment. */
  async getCronJobs(userId: string, deploymentId: string): Promise<CronJobDto[]> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    // Read from running container via HTTP API
    if (deployment.containerId && deployment.status === 'RUNNING') {
      return this.readCronJobsFromContainer(deployment.id, deployment.containerId);
    }

    return [];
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
      await this.syncCronJobsToContainer(deployment.id, deployment.containerId, dto.jobs);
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

    return this.readCronJobsFromContainer(deployment.id, deployment.containerId);
  }

  /** Start WhatsApp QR pairing via ZeroClaw HTTP gateway. */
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

    if (!deployment.containerId) {
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Container not available' }],
      });
    }

    try {
      return await this.gatewayService.getWhatsAppQr(deployment.id, deployment.containerId, force);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`WhatsApp QR start failed for ${deploymentId}: ${errorMsg}`);
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.DEPLOY.GATEWAY_UNREACHABLE,
            message: errorMsg.includes('ECONNREFUSED')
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

    if (!deployment.containerId) {
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.DEPLOY.CONTAINER_FAILED, message: 'Container not available' }],
      });
    }

    try {
      const status = await this.gatewayService.getWhatsAppStatus(
        deployment.id,
        deployment.containerId,
      );

      if (status.connected) {
        this.logger.log(
          `WhatsApp paired for ${deploymentId}, restarting container to start provider`,
        );
        await this.dockerService.restartContainer(deployment.containerId);
      }

      return {
        connected: status.connected,
        message: status.message,
      };
    } catch (error) {
      this.logger.warn(
        `WhatsApp status check failed for ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { connected: false, message: '' };
    }
  }

  /** Lightweight check whether WhatsApp is linked and running. */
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
      const status = await this.gatewayService.getWhatsAppStatus(
        deployment.id,
        deployment.containerId,
      );
      return { linked: status.linked, running: status.running };
    } catch {
      return { linked: false, running: false };
    }
  }

  /** Ensure a deployment is running and has a container, then return its container ID. */
  private async requireRunningContainer(
    userId: string,
    deploymentId: string,
  ): Promise<{ deployment: Deployment; containerId: string }> {
    const deployment = await this.findOneByUser(userId, deploymentId);

    if (deployment.status !== 'RUNNING' || !deployment.containerId) {
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.DEPLOY.NOT_RUNNING, message: 'Bot must be running to manage skills' },
        ],
      });
    }

    return { deployment, containerId: deployment.containerId };
  }

  /** Strip ANSI escape codes and ZeroClaw log prefixes from exec output. */
  private cleanExecOutput(output: string): string {
    return (
      output
        // Strip ANSI escape sequences
        // eslint-disable-next-line no-control-regex
        .replace(/\x1b\[[0-9;]*m/g, '')
        // Strip ZeroClaw log lines (timestamp + level + module)
        .replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s+(TRACE|DEBUG|INFO|WARN|ERROR)\s+\S+.*$/gm, '')
        .trim()
    );
  }

  /** Parse `zeroclaw skills list` output into SkillInfo objects. */
  private parseSkillsList(output: string): SkillInfo[] {
    const cleaned = this.cleanExecOutput(output);
    const skills: SkillInfo[] = [];
    for (const line of cleaned.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('No skills') || trimmed.startsWith('Installed')) continue;

      // Expected format: "name vX.Y.Z — Description text"
      // or tab-separated: "name\tv1.0.0\tDescription text"
      // or minimal:       "name"
      const dashMatch = trimmed.match(/^(\S+)\s+v([\d.]+)\s+[—-]+\s+(.*)$/);
      if (dashMatch) {
        skills.push({
          name: dashMatch[1],
          version: dashMatch[2],
          description: dashMatch[3] || null,
        });
        continue;
      }

      const parts = trimmed.split(/\s{2,}|\t+/);
      const name = parts[0];
      if (!name) continue;

      const version = parts[1]?.startsWith('v') ? parts[1].slice(1) : (parts[1] ?? null);
      const description = parts.slice(2).join('  ') || null;
      skills.push({ name, version, description });
    }
    return skills;
  }

  /** List installed skills in a running bot container. */
  async listSkills(userId: string, deploymentId: string): Promise<SkillInfo[]> {
    const { containerId } = await this.requireRunningContainer(userId, deploymentId);

    try {
      const output = await this.dockerService.execInContainer(containerId, [
        'zeroclaw',
        'skills',
        'list',
      ]);
      return this.parseSkillsList(output);
    } catch (error) {
      this.logger.error(
        `Failed to list skills for ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.DEPLOY.SKILL_EXEC_FAILED, message: 'Failed to list skills' }],
      });
    }
  }

  /**
   * Convert a GitHub tree URL to a raw content URL for SKILL.md.
   * e.g. https://github.com/zeroclaw/skills/tree/main/skills/author/name/SKILL.md
   *    → https://raw.githubusercontent.com/zeroclaw/skills/main/skills/author/name/SKILL.md
   */
  private toRawSkillUrl(source: string): string | null {
    // GitHub tree URL → raw.githubusercontent.com
    const ghMatch = source.match(
      /^https:\/\/github\.com\/([^/]+\/[^/]+)\/tree\/([^/]+)\/(.+?)(?:\/SKILL\.md)?$/,
    );
    if (ghMatch) {
      const [, repo, branch, path] = ghMatch;
      return `https://raw.githubusercontent.com/${repo}/${branch}/${path}/SKILL.md`;
    }

    // clawskills.sh URLs are not parseable by slug alone (author/name split is ambiguous).
    // Handled separately in installSkill() via resolveClawSkillsUrl().
    return null;
  }

  /** Resolve a clawskills.sh URL to a raw GitHub SKILL.md URL and skill name. */
  private async resolveClawSkillsUrl(
    source: string,
  ): Promise<{ rawUrl: string; name: string } | null> {
    if (!source.startsWith('https://clawskills.sh/skills/')) return null;

    try {
      const res = await fetch(source);
      if (!res.ok) return null;
      const html = await res.text();

      // Extract GitHub path from the page HTML: openclaw/skills/tree/main/skills/{author}/{name}
      const ghMatch = html.match(
        /github\.com\/openclaw\/skills\/tree\/main\/skills\/([^/"]+)\/([^/"]+)/,
      );
      if (!ghMatch) return null;

      const [, author, name] = ghMatch;
      return {
        rawUrl: `https://raw.githubusercontent.com/openclaw/skills/main/skills/${author}/${name}/SKILL.md`,
        name,
      };
    } catch {
      return null;
    }
  }

  /** Download an entire GitHub directory recursively to a local path. */
  private async downloadGitHubDirectory(
    repo: string,
    branch: string,
    dirPath: string,
    localDir: string,
  ): Promise<void> {
    const apiUrl = `https://api.github.com/repos/${repo}/contents/${dirPath}?ref=${branch}`;
    const headers: Record<string, string> = { Accept: 'application/vnd.github.v3+json' };
    const ghToken = this.configService.get('githubToken', { infer: true });
    if (ghToken) headers.Authorization = `token ${ghToken}`;

    const res = await fetch(apiUrl, { headers });
    if (!res.ok) throw new Error(`GitHub API ${res.status} for ${apiUrl}`);

    const items = (await res.json()) as Array<{ name: string; type: string; download_url: string }>;
    for (const item of items) {
      if (item.type === 'file' && item.download_url) {
        const fileRes = await fetch(item.download_url);
        if (fileRes.ok) {
          writeFileSync(join(localDir, item.name), await fileRes.text(), 'utf-8');
        }
      } else if (item.type === 'dir') {
        const subDir = join(localDir, item.name);
        mkdirSync(subDir, { recursive: true });
        await this.downloadGitHubDirectory(repo, branch, `${dirPath}/${item.name}`, subDir);
      }
    }
  }

  /** Extract skill name from a GitHub catalog URL (e.g. .../tree/main/skills/author/skillname/SKILL.md). */
  private extractSkillName(source: string): string | null {
    const match = source.match(/\/tree\/[^/]+\/skills\/[^/]+\/([^/]+)/);
    return match?.[1] ?? null;
  }

  /** Install a skill in a running bot container. */
  async installSkill(userId: string, deploymentId: string, source: string): Promise<SkillInfo[]> {
    const { containerId } = await this.requireRunningContainer(userId, deploymentId);

    // Resolve source URL to a raw SKILL.md URL and skill name
    let rawUrl = this.toRawSkillUrl(source);
    let skillName = rawUrl ? this.extractSkillName(source) : null;

    // Try clawskills.sh resolution if GitHub URL didn't match
    if (!rawUrl) {
      const resolved = await this.resolveClawSkillsUrl(source);
      if (resolved) {
        rawUrl = resolved.rawUrl;
        skillName = resolved.name;
      }
    }

    if (rawUrl && skillName) {
      // Download the entire skill directory (SKILL.md + referenced files) to the volume.
      // ZeroClaw's security audit rejects skills with dangling markdown links,
      // so we must download all files, not just SKILL.md.
      try {
        const volumePath = this.ensureVolumePath(deploymentId);
        const skillDir = join(volumePath, 'workspace', 'skills', skillName);
        mkdirSync(skillDir, { recursive: true });

        // Derive the GitHub API path from the raw URL
        // raw.githubusercontent.com/{repo}/{branch}/{path}/SKILL.md → repos/{repo}/contents/{path}
        const rawMatch = rawUrl.match(
          /raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)\/SKILL\.md$/,
        );
        if (rawMatch) {
          const [, repo, branch, dirPath] = rawMatch;
          await this.downloadGitHubDirectory(repo, branch, dirPath, skillDir);
        } else {
          // Fallback: just download SKILL.md
          const res = await fetch(rawUrl);
          if (!res.ok) throw new Error(`Failed to fetch SKILL.md: ${res.status}`);
          writeFileSync(join(skillDir, 'SKILL.md'), await res.text(), 'utf-8');
        }
      } catch (error) {
        this.logger.error(
          `Failed to install skill "${source}" for ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw new BadRequestException({
          errors: [
            { code: ErrorCodes.DEPLOY.SKILL_EXEC_FAILED, message: 'Failed to install skill' },
          ],
        });
      }
    } else {
      // Local path or other source — use zeroclaw CLI
      try {
        await this.dockerService.execInContainer(
          containerId,
          ['zeroclaw', 'skills', 'install', source],
          30_000,
        );
      } catch (error) {
        this.logger.error(
          `Failed to install skill "${source}" for ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw new BadRequestException({
          errors: [
            { code: ErrorCodes.DEPLOY.SKILL_EXEC_FAILED, message: 'Failed to install skill' },
          ],
        });
      }
    }

    await this.activityService.logEvent(deploymentId, 'UPDATED', `Skill installed: ${source}`);

    // Restart container so the daemon picks up the new skill
    await this.dockerService.restartContainer(containerId);

    // Return updated list — verify the skill was actually loaded
    const output = await this.dockerService.execInContainer(containerId, [
      'zeroclaw',
      'skills',
      'list',
    ]);
    const skills = this.parseSkillsList(output);

    // If the skill we just installed isn't in the list, it was rejected by ZeroClaw's security audit.
    // Clean up the broken skill directory so it doesn't linger on disk.
    if (skillName && !skills.some((s) => s.name === skillName)) {
      const volumePath = this.ensureVolumePath(deploymentId);
      const skillDir = join(volumePath, 'workspace', 'skills', skillName);
      rmSync(skillDir, { recursive: true, force: true });

      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.DEPLOY.SKILL_EXEC_FAILED,
            message: `Skill "${skillName}" has broken file references and cannot be loaded. This is a bug in the skill.`,
          },
        ],
      });
    }

    return skills;
  }

  /** Remove a skill from a running bot container. */
  async removeSkill(userId: string, deploymentId: string, name: string): Promise<SkillInfo[]> {
    const { containerId } = await this.requireRunningContainer(userId, deploymentId);

    try {
      await this.dockerService.execInContainer(containerId, ['zeroclaw', 'skills', 'remove', name]);
    } catch (error) {
      this.logger.error(
        `Failed to remove skill "${name}" for ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.DEPLOY.SKILL_EXEC_FAILED, message: 'Failed to remove skill' }],
      });
    }

    await this.activityService.logEvent(deploymentId, 'UPDATED', `Skill removed: ${name}`);

    // Restart container so the daemon drops the removed skill
    await this.dockerService.restartContainer(containerId);

    // Return updated list
    const output = await this.dockerService.execInContainer(containerId, [
      'zeroclaw',
      'skills',
      'list',
    ]);
    return this.parseSkillsList(output);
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

  /** ZeroClaw slash commands to register with Telegram. */
  private static readonly ZEROCLAW_COMMANDS = [
    { command: 'new', description: 'Start a fresh conversation' },
    { command: 'model', description: 'Show or switch current model' },
    { command: 'models', description: 'List available models' },
    { command: 'approve', description: 'Approve a tool for use' },
    { command: 'unapprove', description: 'Revoke tool approval' },
    { command: 'approvals', description: 'Show current approvals' },
  ];

  /** Register platform-specific bot commands (e.g. Telegram slash command autocomplete). */
  private async registerPlatformCommands(deployment: Deployment): Promise<void> {
    if (deployment.platform !== 'TELEGRAM') return;

    try {
      const token = this.decryptToken(deployment.platformToken);
      const res = await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commands: DeploymentsService.ZEROCLAW_COMMANDS }),
      });
      if (!res.ok) {
        this.logger.warn(`Failed to register Telegram commands: ${res.status}`);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to register Telegram commands for ${deployment.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
