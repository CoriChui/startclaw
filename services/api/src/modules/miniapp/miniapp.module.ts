import { Module } from '@nestjs/common';
import { DeploymentsModule } from '../deployments/deployments.module.js';
import { MiniAppController } from './miniapp.controller.js';
import { MiniAppService } from './miniapp.service.js';
import { MiniAppAssistController } from './miniapp-assist.controller.js';
import { MiniAppAssistService } from './miniapp-assist.service.js';

@Module({
  imports: [DeploymentsModule],
  controllers: [MiniAppController, MiniAppAssistController],
  providers: [MiniAppService, MiniAppAssistService],
})
export class MiniAppModule {}
