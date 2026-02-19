import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PricingService } from './pricing.service.js';

@Injectable()
export class PricingCronService {
  private readonly logger = new Logger(PricingCronService.name);

  constructor(private readonly pricingService: PricingService) {}

  /** Refresh model pricing daily at midnight. */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async refreshPricing(): Promise<void> {
    this.logger.log('Running daily pricing refresh');

    // Provider pricing APIs don't exist — refresh cache from DB.
    // To update prices, use `prisma studio` or re-run `prisma db seed`.
    await this.pricingService.refreshCache();

    this.logger.log('Pricing refresh complete');
  }
}
