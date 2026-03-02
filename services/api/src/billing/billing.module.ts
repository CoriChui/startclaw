import { Module } from '@nestjs/common';
import { BillingService } from './billing.service.js';
import { BillingController } from './billing.controller.js';
import { DeploymentsModule } from '../modules/deployments/deployments.module.js';
import { AdminBotModule } from '../modules/admin-bot/admin-bot.module.js';
import { MetaConversionsModule } from '../modules/meta/meta-conversions.module.js';
import { GA4Module } from '../modules/ga4/ga4.module.js';
import { GoogleAdsModule } from '../modules/google-ads/google-ads.module.js';

@Module({
  imports: [DeploymentsModule, AdminBotModule, MetaConversionsModule, GA4Module, GoogleAdsModule],
  providers: [BillingService],
  controllers: [BillingController],
})
export class BillingModule {}
