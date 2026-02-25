import { Module } from '@nestjs/common';
import { BillingService } from './billing.service.js';
import { BillingController } from './billing.controller.js';
import { DeploymentsModule } from '../modules/deployments/deployments.module.js';
import { AdminBotModule } from '../modules/admin-bot/admin-bot.module.js';

@Module({
  imports: [DeploymentsModule, AdminBotModule],
  providers: [BillingService],
  controllers: [BillingController],
})
export class BillingModule {}
