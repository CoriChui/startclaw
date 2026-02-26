import { Module } from '@nestjs/common';
import { DeploymentsModule } from '../deployments/deployments.module.js';
import { AdminController } from './admin.controller.js';

@Module({
  imports: [DeploymentsModule],
  controllers: [AdminController],
})
export class AdminModule {}
