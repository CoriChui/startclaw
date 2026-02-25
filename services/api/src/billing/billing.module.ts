import { Module } from '@nestjs/common';
import { BillingService } from './billing.service.js';
import { BillingController } from './billing.controller.js';
import { DeploymentsModule } from '../modules/deployments/deployments.module.js';
import { AdminBotModule } from '../modules/admin-bot/admin-bot.module.js';
import { MetaConversionsModule } from '../modules/meta/meta-conversions.module.js';

@Module({
  imports: [DeploymentsModule, AdminBotModule, MetaConversionsModule],
  providers: [BillingService],
  controllers: [BillingController],
})
export class BillingModule {}
