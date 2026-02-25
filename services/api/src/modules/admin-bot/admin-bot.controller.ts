import { Body, Controller, Post } from '@nestjs/common';
import { AdminBotService } from './admin-bot.service.js';

@Controller('admin-bot')
export class AdminBotController {
  constructor(private readonly adminBotService: AdminBotService) {}

  @Post('webhook')
  async webhook(@Body() body: Record<string, unknown>): Promise<void> {
    await this.adminBotService.handleUpdate(body as never);
  }
}
