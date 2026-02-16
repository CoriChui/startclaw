import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module.js';
import { HealthModule } from './health/health.module.js';
import { UsersModule } from './users/users.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DeploymentsModule } from './modules/deployments/deployments.module.js';
import { ModelsModule } from './modules/models/models.module.js';
import { BillingModule } from './billing/billing.module.js';
import { configuration } from './config/configuration.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    PrismaModule,
    HealthModule,
    UsersModule,
    AuthModule,
    DeploymentsModule,
    ModelsModule,
    BillingModule,
  ],
})
export class AppModule {}
