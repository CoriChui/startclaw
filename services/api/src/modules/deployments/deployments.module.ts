import { Module, forwardRef } from '@nestjs/common';
import { DeploymentsController } from './deployments.controller.js';
import { ScreenshotsController } from './screenshots.controller.js';
import { WebhooksController } from './webhooks.controller.js';
import { DeploymentsService } from './deployments.service.js';
import { DockerService } from './docker.service.js';
import { GatewayService } from './gateway.service.js';
import { TelegramService } from './telegram.service.js';
import { ActivityService } from './activity.service.js';
import { DeploymentHealthCronService } from './deployment-health-cron.service.js';
import { ZeroClawConfigService } from './zeroclaw-config.service.js';
import { AdminBotModule } from '../admin-bot/admin-bot.module.js';
import { SkillsModule } from '../skills/skills.module.js';
import { BillingModule } from '../../billing/billing.module.js';
import { VibefollowModule } from '../vibefollow/vibefollow.module.js';

@Module({
  imports: [AdminBotModule, SkillsModule, forwardRef(() => BillingModule), VibefollowModule],
  controllers: [DeploymentsController, ScreenshotsController, WebhooksController],
  providers: [
    DeploymentsService,
    DockerService,
    GatewayService,
    TelegramService,
    ActivityService,
    DeploymentHealthCronService,
    ZeroClawConfigService,
  ],
  exports: [
    DeploymentsService,
    DockerService,
    ActivityService,
    TelegramService,
    ZeroClawConfigService,
  ],
})
export class DeploymentsModule {}
