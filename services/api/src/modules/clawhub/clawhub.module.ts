import { Module } from '@nestjs/common';
import { ClawHubController } from './clawhub.controller.js';
import { ClawHubCronService } from './clawhub-cron.service.js';
import { ClawHubService } from './clawhub.service.js';

@Module({
  controllers: [ClawHubController],
  providers: [ClawHubService, ClawHubCronService],
})
export class ClawHubModule {}
