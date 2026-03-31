import { Module, forwardRef } from '@nestjs/common';
import { BotPoolService } from './bot-pool.service.js';
import { BotPoolController } from './bot-pool.controller.js';
import { DeploymentsModule } from '../deployments/deployments.module.js';

@Module({
  imports: [forwardRef(() => DeploymentsModule)],
  providers: [BotPoolService],
  controllers: [BotPoolController],
  exports: [BotPoolService],
})
export class BotPoolModule {}
