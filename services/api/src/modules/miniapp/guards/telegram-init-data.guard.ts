import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import type { Request } from 'express';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { decrypt } from '../../../common/crypto.js';
import type { AppConfig } from '../../../config/configuration.js';

/** Max age of initData before it's considered expired (1 hour). */
const MAX_AUTH_AGE_S = 3600;

export interface TelegramUserPayload {
  telegramUserId: number;
  telegramUsername: string | undefined;
  deploymentId: string;
}

@Injectable()
export class TelegramInitDataGuard implements CanActivate {
  private readonly logger = new Logger(TelegramInitDataGuard.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { telegramUser?: TelegramUserPayload }>();

    const rawHeader = request.headers['x-telegram-init-data'];
    const initData = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!initData) {
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.MISSING_INIT_DATA', message: 'Missing Telegram init data' }],
      });
    }

    const deploymentId = request.params['deploymentId'] as string;
    if (!deploymentId) {
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.MISSING_DEPLOYMENT', message: 'Missing deployment ID' }],
      });
    }

    // Look up deployment to get bot token
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
    });

    if (!deployment || deployment.platform !== 'TELEGRAM') {
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.INVALID_DEPLOYMENT', message: 'Invalid deployment' }],
      });
    }

    const encKey = this.configService.get('encryptionKey', { infer: true });
    const botToken = decrypt(deployment.platformToken, encKey);

    // Validate HMAC-SHA256 signature
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) {
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.INVALID_HASH', message: 'Missing hash in init data' }],
      });
    }

    // Check auth_date freshness
    const authDateStr = params.get('auth_date');
    if (!authDateStr) {
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.MISSING_AUTH_DATE', message: 'Missing auth_date' }],
      });
    }

    const authDate = parseInt(authDateStr, 10);
    const now = Math.floor(Date.now() / 1000);
    if (now - authDate > MAX_AUTH_AGE_S) {
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.EXPIRED', message: 'Init data expired' }],
      });
    }

    // Build data check string: sort remaining params alphabetically, join with \n
    params.delete('hash');
    const sortedEntries = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));
    const dataCheckString = sortedEntries.map(([key, value]) => `${key}=${value}`).join('\n');

    // secret_key = HMAC-SHA256("WebAppData", bot_token)
    const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();

    // computed = HMAC-SHA256(secret_key, data_check_string)
    const computed = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    if (computed !== hash) {
      this.logger.warn(`Invalid HMAC for deployment ${deploymentId}`);
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.INVALID_SIGNATURE', message: 'Invalid signature' }],
      });
    }

    // Parse user JSON to extract Telegram user ID
    const userJson = params.get('user');
    if (!userJson) {
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.MISSING_USER', message: 'Missing user in init data' }],
      });
    }

    let telegramUser: { id: number; first_name?: string; username?: string };
    try {
      telegramUser = JSON.parse(userJson) as { id: number; first_name?: string; username?: string };
    } catch {
      throw new UnauthorizedException({
        errors: [{ code: 'MINIAPP.INVALID_USER', message: 'Invalid user data' }],
      });
    }

    // Attach telegram user info to request
    request.telegramUser = {
      telegramUserId: telegramUser.id,
      telegramUsername: telegramUser.username,
      deploymentId,
    };

    return true;
  }
}
