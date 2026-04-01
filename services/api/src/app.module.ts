import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module.js';
import { HealthModule } from './health/health.module.js';
import { UsersModule } from './users/users.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DeploymentsModule } from './modules/deployments/deployments.module.js';
import { ModelsModule } from './modules/models/models.module.js';
import { BillingModule } from './billing/billing.module.js';
import { UsageModule } from './modules/usage/usage.module.js';
import { TemplatesModule } from './modules/templates/templates.module.js';
import { AdminBotModule } from './modules/admin-bot/admin-bot.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { MiniAppModule } from './modules/miniapp/miniapp.module.js';
import { PlaygroundModule } from './modules/playground/playground.module.js';
import { RedisModule } from './common/redis.module.js';
import { SharedBotModule } from './modules/shared-bot/shared-bot.module.js';
import { configuration } from './config/configuration.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    RedisModule,
    HealthModule,
    UsersModule,
    AuthModule,
    DeploymentsModule,
    ModelsModule,
    BillingModule,
    UsageModule,
    TemplatesModule,
    AdminBotModule,
    AdminModule,
    MiniAppModule,
    PlaygroundModule,
    SharedBotModule,
  ],
})
export class AppModule {}
