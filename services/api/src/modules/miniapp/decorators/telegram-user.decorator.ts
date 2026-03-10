import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { TelegramUserPayload } from '../guards/telegram-init-data.guard.js';

export const TelegramUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TelegramUserPayload => {
    const request = ctx
      .switchToHttp()
      .getRequest<Request & { telegramUser: TelegramUserPayload }>();
    return request.telegramUser;
  },
);
