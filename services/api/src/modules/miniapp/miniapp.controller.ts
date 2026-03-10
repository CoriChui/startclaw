import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  TelegramInitDataGuard,
  type TelegramUserPayload,
} from './guards/telegram-init-data.guard.js';
import { TelegramUser } from './decorators/telegram-user.decorator.js';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { SessionTurnResponseDto } from '../deployments/dto/session-turn-response.dto.js';
import { MiniAppService } from './miniapp.service.js';

@ApiTags('miniapp')
@Controller('miniapp')
export class MiniAppController {
  constructor(private readonly miniAppService: MiniAppService) {}

  @Get(':deploymentId/history')
  @UseGuards(TelegramInitDataGuard)
  @ApiOperation({ summary: 'Get conversation history for Telegram Mini App user' })
  @ApiResponse({ status: 200, type: [SessionTurnResponseDto] })
  @ApiResponse({ status: 401 })
  async getHistory(
    @Param('deploymentId', ParseUUIDPipe) deploymentId: string,
    @Query() pagination: PaginationQueryDto,
    @TelegramUser() user: TelegramUserPayload,
  ) {
    const clampedLimit = Math.min(pagination.limit, 100);
    const { turns, total } = await this.miniAppService.getHistory(
      deploymentId,
      user.telegramUsername,
      pagination.offset,
      clampedLimit,
    );
    const dtos = turns.map((t) => SessionTurnResponseDto.fromEntity(t));
    return ApiResponseDto.paginated(dtos, total, pagination.offset, clampedLimit);
  }
}
