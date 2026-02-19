import { Module } from '@nestjs/common';
import { BillingService } from './billing.service.js';
import { BillingController } from './billing.controller.js';
import { DeploymentsModule } from '../modules/deployments/deployments.module.js';

@Module({
  imports: [DeploymentsModule],
  providers: [BillingService],
  controllers: [BillingController],
})
export class BillingModule {}
