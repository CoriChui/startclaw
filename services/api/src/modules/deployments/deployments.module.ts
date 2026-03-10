import { Module } from '@nestjs/common';
import { DeploymentsController } from './deployments.controller.js';
import { ScreenshotsController } from './screenshots.controller.js';
import { DeploymentsService } from './deployments.service.js';
import { DockerService } from './docker.service.js';
import { GatewayService } from './gateway.service.js';
import { TelegramService } from './telegram.service.js';
import { ActivityService } from './activity.service.js';
import { DeploymentHealthCronService } from './deployment-health-cron.service.js';
import { ZeroClawConfigService } from './zeroclaw-config.service.js';
import { AdminBotModule } from '../admin-bot/admin-bot.module.js';
import { SkillsModule } from '../skills/skills.module.js';

@Module({
  imports: [AdminBotModule, SkillsModule],
  controllers: [DeploymentsController, ScreenshotsController],
  providers: [
    DeploymentsService,
    DockerService,
    GatewayService,
    TelegramService,
    ActivityService,
    DeploymentHealthCronService,
    ZeroClawConfigService,
  ],
  exports: [DeploymentsService, DockerService, ActivityService],
})
export class DeploymentsModule {}
