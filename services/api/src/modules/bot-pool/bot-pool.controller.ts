import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  HttpCode,
  Logger,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { BotPoolService } from './bot-pool.service.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import type { User } from '@prisma/client';

@ApiTags('bot-pool')
@Controller('bot-pool')
export class BotPoolController {
  private readonly logger = new Logger(BotPoolController.name);

  constructor(private readonly poolService: BotPoolService) {}

  /**
   * Telegram webhook for pool bots.
   * Each pool bot has a unique webhook: /api/bot-pool/webhook/:poolBotId
   *
   * Handles:
   * - /start claim_<deploymentId> → claim the bot, start container
   * - Regular messages → forward to ZeroClaw container via gateway API
   */
  @Post('webhook/:poolBotId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Telegram webhook for a specific pool bot' })
  @ApiResponse({ status: 200 })
  async telegramWebhook(
    @Param('poolBotId') poolBotId: string,
    @Body() body: Record<string, unknown>,
  ): Promise<{ ok: boolean }> {
    const message = body.message as Record<string, unknown> | undefined;
    if (!message) return { ok: true };

    const text = message.text as string | undefined;
    const chatObj = message.chat as Record<string, unknown> | undefined;
    const rawChatId = chatObj?.id;
    const chatId =
      typeof rawChatId === 'number' || typeof rawChatId === 'string' ? String(rawChatId) : '';

    // Handle /start claim_<deploymentId>
    if (text?.startsWith('/start claim_')) {
      const deploymentId = text.replace('/start claim_', '').trim();
      this.logger.log(
        `Pool bot ${poolBotId}: /start claim for deployment ${deploymentId} from chat ${chatId}`,
      );

      try {
        await this.poolService.handleStartClaim(poolBotId, deploymentId, chatId);
      } catch (e) {
        this.logger.error(`Claim failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      return { ok: true };
    }

    // Regular message — forward to ZeroClaw container
    if (text) {
      await this.poolService.forwardToContainer(poolBotId, body);
    }

    return { ok: true };
  }

  /** Get the user's assigned pool bot (if any) — returns deep link. */
  @Get('my-bot')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get assigned pool bot for current user' })
  @ApiResponse({ status: 200 })
  async getMyBot(@CurrentUser() user: User): Promise<ApiResponseDto<unknown>> {
    const bot = await this.poolService.findReservedForUser(user.id);
    if (!bot) {
      return ApiResponseDto.ok(null);
    }
    return ApiResponseDto.ok({
      username: bot.username,
      deepLink: `https://t.me/${bot.username}?start=claim_${bot.deploymentId}`,
    });
  }

  /** Pool stats (admin). */
  @Get('stats')
  @ApiOperation({ summary: 'Get bot pool statistics' })
  @ApiResponse({ status: 200 })
  async getStats(): Promise<ApiResponseDto<unknown>> {
    const stats = await this.poolService.getStats();
    return ApiResponseDto.ok(stats);
  }

  /** Add a bot to the pool (admin). */
  @Post('add')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Add a bot to the pool (admin)' })
  @ApiResponse({ status: 200 })
  async addBot(
    @Body() body: { username: string; token: string },
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<unknown>> {
    if (user.role !== 'ADMIN') {
      throw new BadRequestException('Admin access required');
    }
    if (!body.username || !body.token) {
      throw new BadRequestException('username and token are required');
    }
    const result = await this.poolService.addBot(body.username, body.token);
    return ApiResponseDto.ok(result);
  }

  /** Bulk add bots (admin). */
  @Post('add-bulk')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Bulk add bots to the pool (admin)' })
  @ApiResponse({ status: 200 })
  async addBotsBulk(
    @Body() body: { bots: Array<{ username: string; token: string }> },
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<unknown>> {
    if (user.role !== 'ADMIN') {
      throw new BadRequestException('Admin access required');
    }
    if (!body.bots?.length) {
      throw new BadRequestException('bots array is required');
    }
    const count = await this.poolService.addBots(body.bots);
    return ApiResponseDto.ok({ added: count });
  }
}
