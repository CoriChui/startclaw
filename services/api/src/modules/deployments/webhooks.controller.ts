import { Controller, HttpCode, Inject, Logger, Param, Post, Req, forwardRef } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service.js';
import { decrypt } from '../../common/crypto.js';
import { BillingService } from '../../billing/billing.service.js';
import type { AppConfig } from '../../config/configuration.js';

interface TelegramUpdate {
  message?: {
    chat?: { id: number };
  };
  callback_query?: {
    id: string;
    from?: { id: number };
    message?: { chat?: { id: number }; message_id?: number };
    data?: string;
  };
}

/**
 * Intercepts platform webhook updates for stopped bots.
 * When a bot is stopped (e.g. usage limit), replies with a system message
 * and allows the owner to top up directly from the chat.
 */
@ApiExcludeController()
@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
    @Inject(forwardRef(() => BillingService))
    private readonly billingService: BillingService,
  ) {}

  @Post('telegram/:deploymentId')
  @HttpCode(200)
  async handleTelegramWebhook(
    @Param('deploymentId') deploymentId: string,
    @Req() req: Request,
  ): Promise<{ ok: boolean }> {
    const body = req.body as TelegramUpdate;
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      select: { status: true, containerId: true, platformToken: true, userId: true },
    });

    if (!deployment) return { ok: true };

    // Only intercept when bot is stopped — running bots handle their own messages
    if (deployment.status !== 'STOPPED' && deployment.containerId) {
      return { ok: true };
    }

    const encKey = this.configService.get('encryptionKey', { infer: true });
    const token = decrypt(deployment.platformToken, encKey);

    // Handle callback query (inline button press) — only allow the bot owner
    if (body.callback_query?.data && body.callback_query.data.startsWith('topup_')) {
      const callerId = body.callback_query.from?.id;
      const ownerChatId = await this.getOwnerChatId(deploymentId);
      if (ownerChatId && callerId && String(callerId) !== ownerChatId) {
        await this.telegramApiCall(token, 'answerCallbackQuery', {
          callback_query_id: body.callback_query.id,
          text: 'Only the bot owner can add credits.',
          show_alert: true,
        });
        return { ok: true };
      }
      await this.handleTopupCallback(body.callback_query, token, deploymentId, deployment.userId);
      return { ok: true };
    }

    // Handle regular message — reply with system message + top-up buttons
    const chatId = body.message?.chat?.id;
    if (!chatId) return { ok: true };

    void this.sendUsageLimitMessage(token, chatId);

    return { ok: true };
  }

  private async handleTopupCallback(
    callback: NonNullable<TelegramUpdate['callback_query']>,
    token: string,
    deploymentId: string,
    userId: string,
  ): Promise<void> {
    const amount = parseInt(callback.data!.replace('topup_', ''), 10) as 5 | 10 | 20;
    if (![5, 10, 20].includes(amount)) return;

    const chatId = callback.message?.chat?.id;
    const messageId = callback.message?.message_id;

    // Immediately remove buttons and show processing state to prevent double-clicks
    if (chatId && messageId) {
      await this.telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: `⏳ Processing $${amount} top-up...`,
      });
    }
    await this.telegramApiCall(token, 'answerCallbackQuery', {
      callback_query_id: callback.id,
    });

    try {
      await this.billingService.createInstantTopup(userId, amount, deploymentId);

      if (chatId && messageId) {
        await this.telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: `✅ $${amount} credits added! The bot is restarting...`,
        });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Payment failed';
      this.logger.warn(`Instant topup from Telegram failed: ${errorMessage}`);

      if (chatId && messageId) {
        await this.telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: `❌ Payment failed: ${errorMessage}`,
        });
      }
    }
  }

  private async sendUsageLimitMessage(token: string, chatId: number): Promise<void> {
    try {
      await this.telegramApiCall(token, 'sendMessage', {
        chat_id: chatId,
        text: '⚠️ This bot has reached its usage limit and is temporarily paused.\n\nAdd credits to resume instantly:',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '+$5', callback_data: 'topup_5' },
              { text: '+$10', callback_data: 'topup_10' },
              { text: '+$20', callback_data: 'topup_20' },
            ],
          ],
        },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send Telegram system message: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async getOwnerChatId(deploymentId: string): Promise<string | null> {
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      select: { ownerChatId: true },
    });
    return deployment?.ownerChatId ?? null;
  }

  private async telegramApiCall(
    token: string,
    method: string,
    body: Record<string, unknown>,
  ): Promise<void> {
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as { ok: boolean; description?: string };
      if (!result.ok) {
        this.logger.warn(`Telegram ${method} failed: ${result.description}`);
      }
    } catch (error) {
      this.logger.warn(
        `Telegram ${method} error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
