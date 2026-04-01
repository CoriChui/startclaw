import { Module, forwardRef } from '@nestjs/common';
import { SharedBotService } from './shared-bot.service.js';
import { SharedBotController } from './shared-bot.controller.js';
import { DeploymentsModule } from '../deployments/deployments.module.js';

@Module({
  imports: [forwardRef(() => DeploymentsModule)],
  providers: [SharedBotService],
  controllers: [SharedBotController],
  exports: [SharedBotService],
})
export class SharedBotModule {}
