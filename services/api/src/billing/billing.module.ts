import { Module } from '@nestjs/common';
import { BillingService } from './billing.service.js';
import { BillingController } from './billing.controller.js';

@Module({
  providers: [BillingService],
  controllers: [BillingController],
})
export class BillingModule {}
