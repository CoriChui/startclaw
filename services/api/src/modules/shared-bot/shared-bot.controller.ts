import { Controller, Get, Post, Body, HttpCode, UseGuards, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { SharedBotService } from './shared-bot.service.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import type { User } from '@prisma/client';

@ApiTags('shared-bot')
@Controller('shared-bot')
export class SharedBotController {
  private readonly logger = new Logger(SharedBotController.name);

  constructor(private readonly sharedBotService: SharedBotService) {}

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
    const link = await this.sharedBotService.getDeepLink(user.id);
    return ApiResponseDto.ok({ paired: false, deepLink: link.deepLink });
  }

  /** Callback from ZeroClaw after successful /start auth pairing. */
  @Post('paired')
  @HttpCode(200)
  @ApiOperation({ summary: 'ZeroClaw pairing callback' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 400 })
  async onPaired(@Body() body: { userId: string; chatId: string }): Promise<{ ok: boolean }> {
    if (!body.userId || !body.chatId) {
      return { ok: false };
    }
    await this.sharedBotService.persistPairing(body.userId, body.chatId);
    return { ok: true };
  }
}
