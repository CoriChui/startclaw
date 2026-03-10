import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { DeploymentsService } from './deployments.service.js';
import { ActivityService } from './activity.service.js';
import { CreateDeploymentDto } from './dto/create-deployment.dto.js';
import { UpdateDeploymentDto } from './dto/update-deployment.dto.js';
import { DeploymentResponseDto } from './dto/deployment-response.dto.js';
import { ActivityResponseDto } from './dto/activity-response.dto.js';
import { SessionTurnResponseDto } from './dto/session-turn-response.dto.js';
import { WorkspaceFilesDto } from './dto/workspace-files.dto.js';
import { UpdateCronJobsDto, CronJobResponseDto } from './dto/cron-job.dto.js';
import {
  WhatsAppQrResponseDto,
  WhatsAppStatusResponseDto,
  WhatsAppLinkedResponseDto,
} from './dto/whatsapp-qr.dto.js';
import { InstallSkillDto } from './dto/install-skill.dto.js';
import { SkillResponseDto } from './dto/skill-response.dto.js';
import { AdminBotService } from '../admin-bot/admin-bot.service.js';

@ApiTags('deployments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('deployments')
export class DeploymentsController {
  constructor(
    private readonly deploymentsService: DeploymentsService,
    private readonly activityService: ActivityService,
    private readonly adminBotService: AdminBotService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Deploy a new bot' })
  @ApiResponse({ status: 201, type: DeploymentResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 409 })
  async deploy(
    @Body() dto: CreateDeploymentDto,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    const result = await this.deploymentsService.deploy(user.id, dto);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }

  @Post('register')
  @ApiOperation({ summary: 'Register a deployment without starting the container' })
  @ApiResponse({ status: 201, type: DeploymentResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async register(
    @Body() dto: CreateDeploymentDto,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    // Admin users skip payment — deploy directly
    if (user.role === 'ADMIN') {
      const result = await this.deploymentsService.deploy(user.id, dto);
      void this.adminBotService.notifyNewBot(result.botName, result.platform, user.email);
      return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
    }

    const result = await this.deploymentsService.register(user.id, dto);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }

  @Get()
  @ApiOperation({ summary: 'List user deployments' })
  @ApiResponse({ status: 200, type: [DeploymentResponseDto] })
  @ApiResponse({ status: 401 })
  async list(
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto[]>> {
    const clampedLimit = Math.min(limit, 100);
    const { deployments, total } = await this.deploymentsService.findAllByUser(
      user.id,
      offset,
      clampedLimit,
    );
    const mapped = deployments.map(DeploymentResponseDto.fromEntity);
    return ApiResponseDto.paginated(mapped, total, offset, clampedLimit);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get deployment by ID' })
  @ApiResponse({ status: 200, type: DeploymentResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    const result = await this.deploymentsService.findOneByUser(user.id, id);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update deployment configuration' })
  @ApiResponse({ status: 200, type: DeploymentResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeploymentDto,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    const result = await this.deploymentsService.update(user.id, id, dto);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }

  @Get(':id/workspace-files')
  @ApiOperation({ summary: 'Get workspace files for a deployment' })
  @ApiResponse({ status: 200, type: WorkspaceFilesDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getWorkspaceFiles(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<WorkspaceFilesDto>> {
    const files = await this.deploymentsService.getWorkspaceFiles(user.id, id);
    return ApiResponseDto.ok(
      new WorkspaceFilesDto(
        files as { soulMd: string; agentsMd: string; toolsMd: string; userMd: string },
      ),
    );
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Get session conversation history' })
  @ApiResponse({ status: 200, type: [SessionTurnResponseDto] })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<SessionTurnResponseDto[]>> {
    const clampedLimit = Math.min(limit, 100);
    const { turns, total } = await this.deploymentsService.getSessionHistory(
      user.id,
      id,
      offset,
      clampedLimit,
    );
    const mapped = turns.map(SessionTurnResponseDto.fromEntity);
    return ApiResponseDto.paginated(mapped, total, offset, clampedLimit);
  }

  @Get(':id/activity')
  @ApiOperation({ summary: 'Get deployment activity log' })
  @ApiResponse({ status: 200, type: [ActivityResponseDto] })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getActivity(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<ActivityResponseDto[]>> {
    await this.deploymentsService.findOneByUser(user.id, id);
    const events = await this.activityService.getActivity(id);
    return ApiResponseDto.ok(events.map(ActivityResponseDto.fromEntity));
  }

  @Get(':id/cron-jobs')
  @ApiOperation({ summary: 'Get cron jobs for a deployment' })
  @ApiResponse({ status: 200, type: [CronJobResponseDto] })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getCronJobs(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<CronJobResponseDto[]>> {
    const jobs = await this.deploymentsService.getCronJobs(user.id, id);
    return ApiResponseDto.ok(jobs.map(CronJobResponseDto.fromInternal));
  }

  @Put(':id/cron-jobs')
  @ApiOperation({ summary: 'Update cron jobs for a deployment' })
  @ApiResponse({ status: 200, type: [CronJobResponseDto] })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async updateCronJobs(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCronJobsDto,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<CronJobResponseDto[]>> {
    const jobs = await this.deploymentsService.updateCronJobs(user.id, id, dto);
    return ApiResponseDto.ok(jobs.map(CronJobResponseDto.fromInternal));
  }

  @Post(':id/whatsapp/qr')
  @ApiOperation({ summary: 'Start WhatsApp QR pairing' })
  @ApiResponse({ status: 200, type: WhatsAppQrResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async startWhatsAppQr(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('force') force: string | undefined,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<WhatsAppQrResponseDto>> {
    const result = await this.deploymentsService.startWhatsAppQr(user.id, id, force === 'true');
    return ApiResponseDto.ok(result);
  }

  @Get(':id/whatsapp/status')
  @ApiOperation({ summary: 'Check WhatsApp pairing status' })
  @ApiResponse({ status: 200, type: WhatsAppStatusResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getWhatsAppStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<WhatsAppStatusResponseDto>> {
    const result = await this.deploymentsService.getWhatsAppStatus(user.id, id);
    return ApiResponseDto.ok(result);
  }

  @Get(':id/whatsapp/linked')
  @ApiOperation({ summary: 'Check if WhatsApp is linked and running' })
  @ApiResponse({ status: 200, type: WhatsAppLinkedResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getWhatsAppLinked(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<WhatsAppLinkedResponseDto>> {
    const result = await this.deploymentsService.getWhatsAppLinked(user.id, id);
    return ApiResponseDto.ok(result);
  }

  @Get(':id/tool-stats')
  @ApiOperation({ summary: 'Get tool usage statistics from trace' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getToolStats(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<{ tool: string; count: number; lastUsedAt: string }[]>> {
    const stats = await this.deploymentsService.getToolStats(user.id, id);
    return ApiResponseDto.ok(stats);
  }

  @Get(':id/skills')
  @ApiOperation({ summary: 'List installed skills' })
  @ApiResponse({ status: 200, type: [SkillResponseDto] })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async listSkills(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<SkillResponseDto[]>> {
    const skills = await this.deploymentsService.listSkills(user.id, id);
    return ApiResponseDto.ok(skills.map(SkillResponseDto.fromParsed));
  }

  @Post(':id/skills')
  @ApiOperation({ summary: 'Install a skill' })
  @ApiResponse({ status: 201, type: [SkillResponseDto] })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async installSkill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InstallSkillDto,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<SkillResponseDto[]>> {
    const skills = await this.deploymentsService.installSkill(user.id, id, dto.source);
    return ApiResponseDto.ok(skills.map(SkillResponseDto.fromParsed));
  }

  @Delete(':id/skills/:name')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove a skill' })
  @ApiResponse({ status: 200, type: [SkillResponseDto] })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async removeSkill(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('name') name: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<SkillResponseDto[]>> {
    const skills = await this.deploymentsService.removeSkill(user.id, id, name);
    return ApiResponseDto.ok(skills.map(SkillResponseDto.fromParsed));
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete a deployment (admin) or cancel a pending-payment deployment' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async deleteDeployment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<null>> {
    if (user.role === 'ADMIN') {
      await this.deploymentsService.remove(user.id, id);
    } else {
      await this.deploymentsService.cancelPending(user.id, id);
    }
    return ApiResponseDto.ok(null);
  }

  @Post(':id/restart')
  @ApiOperation({ summary: 'Restart a deployment' })
  @ApiResponse({ status: 200, type: DeploymentResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async restart(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    const result = await this.deploymentsService.restart(user.id, id);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }
}
