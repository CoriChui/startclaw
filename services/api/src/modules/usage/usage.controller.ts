import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { DeploymentsService } from '../deployments/deployments.service.js';
import { UsageService } from './usage.service.js';
import { TraceArchiverService } from './trace-archiver.service.js';
import { UsageResponseDto, UsageHistoryItemDto } from './dto/usage-response.dto.js';
import { ConversationStatsDto } from './dto/conversation-stats.dto.js';
import { PrismaService } from '../../prisma/prisma.service.js';

@ApiTags('usage')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('deployments')
export class UsageController {
  constructor(
    private readonly usageService: UsageService,
    private readonly deploymentsService: DeploymentsService,
    private readonly prisma: PrismaService,
    private readonly traceArchiver: TraceArchiverService,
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

    // Try persistent session_turns table first
    const [totalTurns, uniqueUsers, lastTurn] = await Promise.all([
      this.prisma.sessionTurn.count({ where: { deploymentId: id } }),
      this.prisma.sessionTurn
        .groupBy({ by: ['sender'], where: { deploymentId: id } })
        .then((groups) => groups.length),
      this.prisma.sessionTurn.findFirst({
        where: { deploymentId: id },
        orderBy: { timestamp: 'desc' },
        select: { timestamp: true },
      }),
    ]);

    // If DB has data, use it
    if (totalTurns > 0) {
      const sessionRows = await this.prisma.$queryRaw<{ cnt: bigint }[]>`
        SELECT COUNT(DISTINCT DATE(timestamp)) AS cnt
        FROM session_turns
        WHERE deployment_id = ${id}
      `;
      const sessions = Number(sessionRows[0]?.cnt ?? 0);

      return ApiResponseDto.ok({
        totalMessages: totalTurns * 2,
        userMessages: totalTurns,
        assistantMessages: totalTurns,
        uniqueUsers: Math.max(uniqueUsers, totalTurns > 0 ? 1 : 0),
        sessions,
        lastActiveAt: lastTurn?.timestamp?.toISOString() ?? null,
      });
    }

    // Fallback: read live turns from runtime-trace.jsonl
    if (deployment.volumePath) {
      const liveTurns = this.traceArchiver.readLiveTurns(deployment.volumePath, new Set());
      const senders = new Set(liveTurns.map((t) => t.sender));
      const days = new Set(liveTurns.map((t) => t.timestamp.slice(0, 10)));
      const lastActive = liveTurns.length > 0 ? liveTurns[liveTurns.length - 1].timestamp : null;

      return ApiResponseDto.ok({
        totalMessages: liveTurns.length * 2,
        userMessages: liveTurns.length,
        assistantMessages: liveTurns.length,
        uniqueUsers: Math.max(senders.size, liveTurns.length > 0 ? 1 : 0),
        sessions: days.size,
        lastActiveAt: lastActive,
      });
    }

    return ApiResponseDto.ok({
      totalMessages: 0,
      userMessages: 0,
      assistantMessages: 0,
      uniqueUsers: 0,
      sessions: 0,
      lastActiveAt: null,
    });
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
