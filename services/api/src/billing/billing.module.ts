import { Module, forwardRef } from '@nestjs/common';
import { BillingService } from './billing.service.js';
import { BillingController } from './billing.controller.js';
import { DeploymentsModule } from '../modules/deployments/deployments.module.js';
import { AdminBotModule } from '../modules/admin-bot/admin-bot.module.js';
import { MetaConversionsModule } from '../modules/meta/meta-conversions.module.js';
import { VibefollowModule } from '../modules/vibefollow/vibefollow.module.js';
import { GA4Module } from '../modules/ga4/ga4.module.js';
import { GoogleAdsModule } from '../modules/google-ads/google-ads.module.js';
import { BotPoolModule } from '../modules/bot-pool/bot-pool.module.js';
import { SharedBotModule } from '../modules/shared-bot/shared-bot.module.js';

@Module({
  imports: [
    forwardRef(() => DeploymentsModule),
    AdminBotModule,
    MetaConversionsModule,
    VibefollowModule,
    GA4Module,
    GoogleAdsModule,
    BotPoolModule,
    SharedBotModule,
  ],
  providers: [BillingService],
  controllers: [BillingController],
  exports: [BillingService],
})
export class BillingModule {}
