import { Module } from '@nestjs/common';
import { UsageService } from './usage.service.js';
import { UsageCronService } from './usage-cron.service.js';
import { UsageController } from './usage.controller.js';
import { NotificationService } from './notification.service.js';
import { PricingService } from './pricing.service.js';
import { PricingCronService } from './pricing-cron.service.js';
import { ZeroClawUsageService } from './zeroclaw-usage.service.js';
import { TraceArchiverService } from './trace-archiver.service.js';
import { DeploymentsModule } from '../deployments/deployments.module.js';

@Module({
  imports: [DeploymentsModule],
  controllers: [UsageController],
  providers: [
    UsageService,
    UsageCronService,
    NotificationService,
    PricingService,
    PricingCronService,
    ZeroClawUsageService,
    TraceArchiverService,
  ],
  exports: [UsageService, PricingService, TraceArchiverService],
})
export class UsageModule {}
