import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { UsageService } from './usage.service.js';
import { UsageCronService } from './usage-cron.service.js';
import { UsageController } from './usage.controller.js';
import { NotificationService } from './notification.service.js';
import { PricingService } from './pricing.service.js';
import { PricingCronService } from './pricing-cron.service.js';
import { DeploymentsModule } from '../deployments/deployments.module.js';

@Module({
  imports: [ScheduleModule.forRoot(), DeploymentsModule],
  controllers: [UsageController],
  providers: [
    UsageService,
    UsageCronService,
    NotificationService,
    PricingService,
    PricingCronService,
  ],
  exports: [UsageService, PricingService],
})
export class UsageModule {}
