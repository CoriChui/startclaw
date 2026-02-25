import { Module } from '@nestjs/common';
import { AdminBotController } from './admin-bot.controller.js';
import { AdminBotService } from './admin-bot.service.js';

@Module({
  controllers: [AdminBotController],
  providers: [AdminBotService],
  exports: [AdminBotService],
})
export class AdminBotModule {}
