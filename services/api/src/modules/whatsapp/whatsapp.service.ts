import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';

interface FacebookTokenResponse {
  access_token: string;
  token_type: string;
}

interface FacebookErrorResponse {
  error: {
    message: string;
    type: string;
    code: number;
  };
}

@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  /** Exchange an authorization code from Embedded Signup for a long-lived access token. */
  async exchangeToken(code: string): Promise<string> {
    const appId = this.configService.get('whatsapp.appId', { infer: true });
    const appSecret = this.configService.get('whatsapp.appSecret', { infer: true });

    if (!appId || !appSecret) {
      throw new BadRequestException('WhatsApp Embedded Signup is not configured');
    }

    const url = new URL('https://graph.facebook.com/v22.0/oauth/access_token');
    url.searchParams.set('client_id', appId);
    url.searchParams.set('client_secret', appSecret);
    url.searchParams.set('code', code);

    const response = await fetch(url.toString());
    const body = (await response.json()) as FacebookTokenResponse | FacebookErrorResponse;

    if (!response.ok || 'error' in body) {
      const errorBody = body as FacebookErrorResponse;
      this.logger.warn(`Facebook token exchange failed: ${errorBody.error?.message}`);
      throw new BadRequestException('Failed to exchange WhatsApp authorization code');
    }

    const tokenBody = body;
    return tokenBody.access_token;
  }
}
