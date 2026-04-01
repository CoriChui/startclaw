import { Module } from '@nestjs/common';
import { SharedBotService } from './shared-bot.service.js';
import { SharedBotController } from './shared-bot.controller.js';

@Module({
  providers: [SharedBotService],
  controllers: [SharedBotController],
  exports: [SharedBotService],
})
export class SharedBotModule {}
