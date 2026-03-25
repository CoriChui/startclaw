import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { DeploymentsService } from '../deployments/deployments.service.js';
import { UsageService } from './usage.service.js';
import { UsageResponseDto, UsageHistoryItemDto } from './dto/usage-response.dto.js';
import { ConversationStatsDto } from './dto/conversation-stats.dto.js';
import { parseConversationStats } from './session-parser.js';

@ApiTags('usage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('deployments')
export class UsageController {
  constructor(
    private readonly usageService: UsageService,
    private readonly deploymentsService: DeploymentsService,
  ) {}

  @Get(':id/usage')
  @ApiOperation({ summary: 'Get monthly usage for a deployment' })
  @ApiResponse({ status: 200, type: UsageResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getUsage(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Query('month') month?: string,
  ): Promise<ApiResponseDto<UsageResponseDto>> {
    // Admins can view any deployment's usage; regular users must own it
    if (user.role !== 'ADMIN') {
      await this.deploymentsService.findOneByUser(user.id, id);
    }

    const usage = await this.usageService.getMonthlyUsage(id, month);
    return ApiResponseDto.ok(usage);
  }

  @Get(':id/stats')
  @ApiOperation({ summary: 'Get conversation stats for a deployment' })
  @ApiResponse({ status: 200, type: ConversationStatsDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getStats(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<ConversationStatsDto>> {
    const deployment = await this.deploymentsService.findOneByUser(user.id, id);

    const stats = deployment.volumePath ? parseConversationStats(deployment.volumePath) : null;

    return ApiResponseDto.ok(
      stats ?? {
        totalMessages: 0,
        userMessages: 0,
        assistantMessages: 0,
        uniqueUsers: 0,
        sessions: 0,
        lastActiveAt: null,
      },
    );
  }

  @Get(':id/usage/history')
  @ApiOperation({ summary: 'Get daily usage history for a deployment' })
  @ApiResponse({ status: 200, type: [UsageHistoryItemDto] })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async getUsageHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Query('month') month?: string,
  ): Promise<ApiResponseDto<UsageHistoryItemDto[]>> {
    await this.deploymentsService.findOneByUser(user.id, id);

    const history = await this.usageService.getUsageHistory(id, month);
    return ApiResponseDto.ok(history);
  }
}
