import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ClawHubController } from './clawhub.controller.js';
import { ClawHubCronService } from './clawhub-cron.service.js';
import { ClawHubService } from './clawhub.service.js';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [ClawHubController],
  providers: [ClawHubService, ClawHubCronService],
})
export class ClawHubModule {}
