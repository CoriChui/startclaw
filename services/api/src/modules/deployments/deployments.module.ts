import { Module } from '@nestjs/common';
import { DeploymentsController } from './deployments.controller.js';
import { DeploymentsService } from './deployments.service.js';
import { DockerService } from './docker.service.js';
import { TelegramService } from './telegram.service.js';

@Module({
  controllers: [DeploymentsController],
  providers: [DeploymentsService, DockerService, TelegramService],
})
export class DeploymentsModule {}
