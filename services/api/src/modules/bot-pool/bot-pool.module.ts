import { Module } from '@nestjs/common';
import { BotPoolService } from './bot-pool.service.js';
import { BotPoolController } from './bot-pool.controller.js';

@Module({
  providers: [BotPoolService],
  controllers: [BotPoolController],
  exports: [BotPoolService],
})
export class BotPoolModule {}
