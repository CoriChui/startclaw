import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Headers,
  HttpCode,
  UseGuards,
  Logger,
  ForbiddenException,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { SharedBotService } from './shared-bot.service.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import type { AppConfig } from '../../config/configuration.js';
import type { User } from '@prisma/client';

@ApiTags('shared-bot')
@Controller('shared-bot')
export class SharedBotController {
  private readonly logger = new Logger(SharedBotController.name);

  constructor(
    private readonly sharedBotService: SharedBotService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  /** Get deep link and pairing status for the current user. */
  @Get('my-link')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get shared bot deep link and pairing status' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async getMyLink(@CurrentUser() user: User): Promise<ApiResponseDto<unknown>> {
    const status = await this.sharedBotService.getPairingStatus(user.id);
    if (status.paired) {
      return ApiResponseDto.ok({ paired: true, chatId: status.chatId });
    }
    try {
      const link = await this.sharedBotService.getDeepLink(user.id);
      return ApiResponseDto.ok({ paired: false, deepLink: link.deepLink });
    } catch (e) {
      this.logger.warn(
        `Failed to generate deep link: ${e instanceof Error ? e.message : String(e)}`,
      );
      return ApiResponseDto.ok({ paired: false, deepLink: null });
    }
  }

  /** Set Composio entity ID for the current user's shared bot chat. */
  @Post('composio-entity')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Set Composio entity for shared bot user' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async setComposioEntity(
    @CurrentUser() user: User,
    @Body() body: { entityId: string },
  ): Promise<ApiResponseDto<unknown>> {
    await this.sharedBotService.setComposioEntity(user.id, body.entityId);
    return ApiResponseDto.ok({ ok: true });
  }

  /** Get usage stats for the current user's shared bot. */
  @Get('usage')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get usage stats for shared bot user' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async getUsage(@CurrentUser() user: User): Promise<ApiResponseDto<unknown>> {
    const usage = await this.sharedBotService.getUsageSummary(user.id);
    return ApiResponseDto.ok(usage);
  }

  /** Get cron jobs for the current user's shared bot. */
  @Get('cron-jobs')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get cron jobs for shared bot user' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async getCronJobs(@CurrentUser() user: User): Promise<ApiResponseDto<unknown>> {
    const jobs = await this.sharedBotService.getCronJobs(user.id);
    return ApiResponseDto.ok(jobs);
  }

  /** Toggle a cron job's enabled status. */
  @Patch('cron-jobs/:jobId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Toggle cron job enabled status' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async toggleCronJob(
    @Param('jobId') jobId: string,
    @Body() body: { enabled: boolean },
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<unknown>> {
    const ok = await this.sharedBotService.toggleCronJob(user.id, jobId, body.enabled);
    return ApiResponseDto.ok({ ok });
  }

  /** Delete a cron job. */
  @Delete('cron-jobs/:jobId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete a cron job' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async deleteCronJob(
    @Param('jobId') jobId: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<unknown>> {
    const ok = await this.sharedBotService.deleteCronJob(user.id, jobId);
    return ApiResponseDto.ok({ ok });
  }

  /** Get session conversation history. */
  @Get('history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get session history for shared bot user' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async getHistory(
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<unknown>> {
    const clampedLimit = Math.min(limit, 100);
    const { turns, total } = await this.sharedBotService.getSessionHistory(
      user.id,
      offset,
      clampedLimit,
    );
    return ApiResponseDto.paginated(turns, total, offset, clampedLimit);
  }

  /** Get daily usage history for chart. */
  @Get('usage/history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get daily usage history for shared bot user' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async getUsageHistory(@CurrentUser() user: User): Promise<ApiResponseDto<unknown>> {
    const history = await this.sharedBotService.getUsageHistory(user.id);
    return ApiResponseDto.ok(history);
  }

  /** Callback from ZeroClaw after successful /start auth pairing. */
  @Post('paired')
  @HttpCode(200)
  @ApiOperation({ summary: 'ZeroClaw pairing callback' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 403 })
  async onPaired(
    @Headers('x-callback-secret') secret: string,
    @Body() body: { userId: string; chatId: string },
  ): Promise<{ ok: boolean }> {
    const expected = this.configService.get('sharedBotCallbackSecret', { infer: true });
    if (expected && secret !== expected) {
      throw new ForbiddenException('Invalid callback secret');
    }
    if (!body.userId || !body.chatId) {
      return { ok: false };
    }
    await this.sharedBotService.persistPairing(body.userId, body.chatId);
    return { ok: true };
  }
}
