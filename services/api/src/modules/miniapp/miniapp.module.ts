import { Module } from '@nestjs/common';
import { DeploymentsModule } from '../deployments/deployments.module.js';
import { MiniAppController } from './miniapp.controller.js';
import { MiniAppService } from './miniapp.service.js';

@Module({
  imports: [DeploymentsModule],
  controllers: [MiniAppController],
  providers: [MiniAppService],
})
export class MiniAppModule {}
