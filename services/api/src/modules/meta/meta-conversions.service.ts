import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'crypto';
import { AppConfig } from '../../config/configuration.js';

@Injectable()
export class MetaConversionsService {
  private readonly logger = new Logger(MetaConversionsService.name);
  private readonly pixelId: string;
  private readonly accessToken: string;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    this.pixelId = this.configService.get('meta.pixelId', { infer: true });
    this.accessToken = this.configService.get('meta.accessToken', { infer: true });
  }

  /** Send a Subscribe conversion event to Meta Conversions API. */
  async sendSubscribeEvent(params: {
    email: string;
    userId: string;
    valueCents: number;
    currency: string;
  }): Promise<void> {
    if (!this.pixelId || !this.accessToken) {
      return;
    }

    const payload = {
      data: [
        {
          event_name: 'Subscribe',
          event_time: Math.floor(Date.now() / 1000),
          event_id: randomUUID(),
          action_source: 'website',
          user_data: {
            em: [this.sha256(params.email.toLowerCase().trim())],
            external_id: [this.sha256(params.userId)],
          },
          custom_data: {
            value: params.valueCents / 100,
            currency: params.currency.toUpperCase(),
          },
        },
      ],
    };

    try {
      const url = `https://graph.facebook.com/v22.0/${this.pixelId}/events`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const body = await response.text();
        this.logger.error(`Meta CAPI error ${response.status}: ${body}`);
        return;
      }

      this.logger.log('Meta CAPI Subscribe event sent');
    } catch (error) {
      this.logger.error(
        `Meta CAPI request failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}
