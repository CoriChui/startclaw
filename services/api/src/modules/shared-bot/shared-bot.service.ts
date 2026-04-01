import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service.js';
import { RedisService } from '../../common/redis.service.js';
import { ZeroClawConfigService } from '../deployments/zeroclaw-config.service.js';
import type { AppConfig } from '../../config/configuration.js';

const PAIRING_TOKEN_TTL = 600; // 10 minutes
const SHARED_BOT_DATA_DIR = '/var/lib/startclaw/shared-bot';

@Injectable()
export class SharedBotService implements OnModuleInit {
  private readonly logger = new Logger(SharedBotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly zeroClawConfig: ZeroClawConfigService,
  ) {}

  onModuleInit(): void {
    const dataDir = process.env.SHARED_BOT_DATA_DIR || SHARED_BOT_DATA_DIR;
    try {
      this.zeroClawConfig.setupSharedBot(dataDir);
    } catch (e) {
      this.logger.warn(`Shared bot setup skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private get botUsername(): string {
    return this.configService.get('sharedBotUsername', { infer: true });
  }

  /** Generate a one-time pairing token stored in Redis. */
  async generatePairingToken(userId: string): Promise<string> {
    const token = randomBytes(16).toString('hex');
    await this.redis.set(`pairing_token:${token}`, userId, PAIRING_TOKEN_TTL);
    this.logger.log(`Pairing token generated for user ${userId}`);
    return token;
  }

  /** Get deep link for a user. Generates token if needed. */
  async getDeepLink(userId: string): Promise<{ deepLink: string; token: string }> {
    const token = await this.generatePairingToken(userId);
    return {
      deepLink: `https://t.me/${this.botUsername}?start=auth_${token}`,
      token,
    };
  }

  /** Get pairing status for a user. */
  async getPairingStatus(userId: string): Promise<{
    paired: boolean;
    chatId: string | null;
  }> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    return {
      paired: !!pairing,
      chatId: pairing?.chatId ?? null,
    };
  }

  /** Persist pairing from ZeroClaw callback. */
  async persistPairing(userId: string, chatId: string): Promise<void> {
    await this.prisma.telegramPairing.upsert({
      where: { chatId },
      create: { userId, chatId },
      update: { userId, active: true, pairedAt: new Date() },
    });
    this.logger.log(`Pairing persisted: user ${userId} → chat ${chatId}`);
  }

  /** Revoke pairing — called on subscription cancellation. */
  async revokePairing(userId: string): Promise<void> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) return;

    await this.redis.del(`allowed:${pairing.chatId}`);
    await this.redis.del(`pairing:${pairing.chatId}`);
    await this.prisma.telegramPairing.update({
      where: { id: pairing.id },
      data: { active: false },
    });
    this.logger.log(`Pairing revoked for user ${userId} (chat ${pairing.chatId})`);
  }
}
