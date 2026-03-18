import { Injectable, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCodes } from '@startclaw/shared';
import type { AppConfig } from '../../config/configuration.js';

@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  /** Register a Telegram webhook for a bot. */
  async setWebhook(botToken: string, webhookUrl: string): Promise<void> {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: webhookUrl, allowed_updates: ['message', 'callback_query'] }),
    });

    const result = (await response.json()) as { ok: boolean; description?: string };

    if (!result.ok) {
      this.logger.error(`Telegram setWebhook failed: ${result.description}`);
      throw new HttpException(
        {
          errors: [
            {
              code: ErrorCodes.DEPLOY.WEBHOOK_FAILED,
              message: result.description ?? 'Webhook registration failed',
            },
          ],
        },
        HttpStatus.BAD_GATEWAY,
      );
    }

    this.logger.log(`Webhook set for ${webhookUrl}`);
  }

  /** Delete a Telegram webhook. Best-effort — errors are swallowed. */
  async deleteWebhook(botToken: string): Promise<void> {
    try {
      await fetch(`https://api.telegram.org/bot${botToken}/deleteWebhook`, { method: 'POST' });
    } catch (error) {
      this.logger.warn(
        `Failed to delete webhook: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Set the Mini App menu button for a Telegram bot. Best-effort — errors are logged. */
  async setMenuButton(botToken: string, text: string, webAppUrl: string): Promise<void> {
    try {
      const response = await fetch(`https://api.telegram.org/bot${botToken}/setChatMenuButton`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          menu_button: {
            type: 'web_app',
            text,
            web_app: { url: webAppUrl },
          },
        }),
      });

      const result = (await response.json()) as { ok: boolean; description?: string };

      if (!result.ok) {
        this.logger.warn(`setChatMenuButton failed: ${result.description}`);
      } else {
        this.logger.log(`Menu button set: "${text}" → ${webAppUrl}`);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to set menu button: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Build the webhook URL for a deployment. */
  buildWebhookUrl(deploymentId: string): string {
    const baseUrl = this.configService.get('telegramWebhookBaseUrl', { infer: true });
    return `${baseUrl}/api/webhooks/telegram/${deploymentId}`;
  }
}
