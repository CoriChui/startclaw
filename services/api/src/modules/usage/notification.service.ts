import { Injectable, Logger } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface SessionsFileForChat {
  sessions?: Array<{
    chatId?: string | number;
    chat_id?: string | number;
    channelId?: string;
    channel_id?: string;
  }>;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  /** Send a usage warning or exceeded notification via Telegram. */
  async sendTelegramNotification(
    botToken: string,
    volumePath: string,
    message: string,
  ): Promise<void> {
    const chatIds = this.extractTelegramChatIds(volumePath);
    if (chatIds.length === 0) {
      this.logger.warn('No Telegram chat IDs found for notification');
      return;
    }

    for (const chatId of chatIds) {
      try {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: message }),
        });
      } catch (error) {
        this.logger.warn(
          `Failed to send Telegram notification to ${chatId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  /** Send a usage warning or exceeded notification via Discord. */
  async sendDiscordNotification(
    botToken: string,
    volumePath: string,
    message: string,
  ): Promise<void> {
    const channelIds = this.extractDiscordChannelIds(volumePath);
    if (channelIds.length === 0) {
      this.logger.warn('No Discord channel IDs found for notification');
      return;
    }

    for (const channelId of channelIds) {
      try {
        await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bot ${botToken}`,
          },
          body: JSON.stringify({ content: message }),
        });
      } catch (error) {
        this.logger.warn(
          `Failed to send Discord notification to ${channelId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private extractTelegramChatIds(volumePath: string): string[] {
    try {
      const sessionsPath = join(volumePath, 'agents', 'main', 'sessions', 'sessions.json');
      const raw = readFileSync(sessionsPath, 'utf-8');
      const data = JSON.parse(raw) as SessionsFileForChat;

      if (!data.sessions) return [];

      const ids = new Set<string>();
      for (const session of data.sessions) {
        const chatId = session.chatId ?? session.chat_id;
        if (chatId) ids.add(String(chatId));
      }
      return Array.from(ids);
    } catch {
      return [];
    }
  }

  /** Send a usage warning or exceeded notification via Slack. */
  async sendSlackNotification(
    botToken: string,
    volumePath: string,
    message: string,
  ): Promise<void> {
    const channelIds = this.extractSlackChannelIds(volumePath);
    if (channelIds.length === 0) {
      this.logger.warn('No Slack channel IDs found for notification');
      return;
    }

    for (const channelId of channelIds) {
      try {
        await fetch('https://slack.com/api/chat.postMessage', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${botToken}`,
          },
          body: JSON.stringify({ channel: channelId, text: message }),
        });
      } catch (error) {
        this.logger.warn(
          `Failed to send Slack notification to ${channelId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  /** Send a usage warning or exceeded notification via WhatsApp. */
  sendWhatsAppNotification(volumePath: string, message: string): void {
    const chatIds = this.extractWhatsAppChatIds(volumePath);
    if (chatIds.length === 0) {
      this.logger.warn('No WhatsApp chat IDs found for notification');
      return;
    }

    // WhatsApp notifications require an active Baileys session in the bot container.
    // Since we can't send messages from outside the container, we log a warning.
    this.logger.warn(
      `WhatsApp notification skipped (${chatIds.length} chat(s)) — requires active Baileys session in container: ${message}`,
    );
  }

  private extractDiscordChannelIds(volumePath: string): string[] {
    try {
      const sessionsPath = join(volumePath, 'agents', 'main', 'sessions', 'sessions.json');
      const raw = readFileSync(sessionsPath, 'utf-8');
      const data = JSON.parse(raw) as SessionsFileForChat;

      if (!data.sessions) return [];

      const ids = new Set<string>();
      for (const session of data.sessions) {
        const channelId = session.channelId ?? session.channel_id;
        if (channelId) ids.add(channelId);
      }
      return Array.from(ids);
    } catch {
      return [];
    }
  }

  private extractSlackChannelIds(volumePath: string): string[] {
    try {
      const sessionsPath = join(volumePath, 'agents', 'main', 'sessions', 'sessions.json');
      const raw = readFileSync(sessionsPath, 'utf-8');
      const data = JSON.parse(raw) as SessionsFileForChat;

      if (!data.sessions) return [];

      const ids = new Set<string>();
      for (const session of data.sessions) {
        const channelId = session.channelId ?? session.channel_id;
        if (channelId) ids.add(channelId);
      }
      return Array.from(ids);
    } catch {
      return [];
    }
  }

  private extractWhatsAppChatIds(volumePath: string): string[] {
    try {
      const sessionsPath = join(volumePath, 'agents', 'main', 'sessions', 'sessions.json');
      const raw = readFileSync(sessionsPath, 'utf-8');
      const data = JSON.parse(raw) as SessionsFileForChat;

      if (!data.sessions) return [];

      const ids = new Set<string>();
      for (const session of data.sessions) {
        const chatId = session.chatId ?? session.chat_id;
        if (chatId) ids.add(String(chatId));
      }
      return Array.from(ids);
    } catch {
      return [];
    }
  }
}
