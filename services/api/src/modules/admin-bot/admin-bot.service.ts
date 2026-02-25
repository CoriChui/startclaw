import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AppConfig } from '../../config/configuration.js';

interface TelegramUpdate {
  message?: {
    chat: { id: number };
    text?: string;
  };
}

@Injectable()
export class AdminBotService implements OnModuleInit {
  private readonly logger = new Logger(AdminBotService.name);
  private readonly token: string;
  private readonly webhookBaseUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    this.token = this.configService.get('adminBot.token', { infer: true });
    this.webhookBaseUrl = this.configService.get('telegramWebhookBaseUrl', { infer: true });
  }

  async onModuleInit(): Promise<void> {
    if (!this.token) {
      this.logger.warn('ADMIN_BOT_TOKEN not set — admin bot disabled');
      return;
    }

    if (!this.webhookBaseUrl) {
      this.logger.warn('TELEGRAM_WEBHOOK_BASE_URL not set — admin bot webhook not registered');
      return;
    }

    const webhookUrl = `${this.webhookBaseUrl}/api/admin-bot/webhook`;

    try {
      const res = await fetch(`https://api.telegram.org/bot${this.token}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: webhookUrl }),
      });
      const result = (await res.json()) as { ok: boolean; description?: string };
      if (result.ok) {
        this.logger.log(`Admin bot webhook set: ${webhookUrl}`);
      } else {
        this.logger.error(`Failed to set admin bot webhook: ${result.description}`);
      }
    } catch (error) {
      this.logger.error(
        `Failed to set admin bot webhook: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Handle an incoming Telegram update (webhook). */
  async handleUpdate(update: TelegramUpdate): Promise<void> {
    const message = update.message;
    if (!message?.text) return;

    const chatId = message.chat.id;
    const text = message.text.trim();

    if (text === '/users') {
      await this.handleUsersCommand(chatId);
    } else if (text === '/bots') {
      await this.handleBotsCommand(chatId);
    } else if (text === '/start') {
      await this.sendMessage(
        chatId,
        'StartClaw Admin Bot\n\n/users — number of users\n/bots — number of bots',
      );
    }
  }

  /** Notify all admin-bot chats about a new user signup. */
  async notifyNewUser(email: string, name: string | null): Promise<void> {
    if (!this.token) return;

    const totalUsers = await this.prisma.user.count();
    const text = `👤 New user signed up\n\n${name ? `Name: ${name}\n` : ''}Email: ${email}\n\nTotal users: ${totalUsers}`;
    await this.broadcastToAdmins(text);
  }

  /** Notify all admin-bot chats about a new bot deployment. */
  async notifyNewBot(botName: string, platform: string, userEmail: string): Promise<void> {
    if (!this.token) return;

    const totalBots = await this.prisma.deployment.count();
    const runningBots = await this.prisma.deployment.count({ where: { status: 'RUNNING' } });
    const text = `🤖 New bot deployed\n\nBot: ${botName}\nPlatform: ${platform}\nOwner: ${userEmail}\n\nTotal bots: ${totalBots} (${runningBots} running)`;
    await this.broadcastToAdmins(text);
  }

  private async handleUsersCommand(chatId: number): Promise<void> {
    const total = await this.prisma.user.count();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const newToday = await this.prisma.user.count({ where: { createdAt: { gte: today } } });

    await this.sendMessage(chatId, `👤 Users\n\nTotal: ${total}\nNew today: ${newToday}`);
  }

  private async handleBotsCommand(chatId: number): Promise<void> {
    const total = await this.prisma.deployment.count();
    const running = await this.prisma.deployment.count({ where: { status: 'RUNNING' } });
    const pending = await this.prisma.deployment.count({ where: { status: 'PENDING_PAYMENT' } });

    const byPlatform = await this.prisma.deployment.groupBy({
      by: ['platform'],
      _count: true,
    });
    const platformLines = byPlatform.map((p) => `  ${p.platform}: ${p._count}`).join('\n');

    await this.sendMessage(
      chatId,
      `🤖 Bots\n\nTotal: ${total}\nRunning: ${running}\nPending payment: ${pending}\n\nBy platform:\n${platformLines}`,
    );
  }

  private async broadcastToAdmins(text: string): Promise<void> {
    const chatIds = this.getAdminChatIds();
    for (const chatId of chatIds) {
      await this.sendMessage(chatId, text);
    }
  }

  private getAdminChatIds(): number[] {
    const chatIdsStr = process.env.ADMIN_BOT_CHAT_IDS ?? '';
    if (!chatIdsStr) return [];
    return chatIdsStr
      .split(',')
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !isNaN(n));
  }

  private async sendMessage(chatId: number, text: string): Promise<void> {
    if (!this.token) return;

    try {
      await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text }),
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send admin bot message to ${chatId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
