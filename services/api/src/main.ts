// StartClaw API — NestJS backend
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { LogLevel } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor.js';

const LOG_LEVEL_HIERARCHY: LogLevel[] = ['verbose', 'debug', 'log', 'warn', 'error'];

function getLogLevels(level: string): LogLevel[] {
  const index = LOG_LEVEL_HIERARCHY.indexOf(level as LogLevel);
  if (index === -1) return ['log', 'warn', 'error'];
  return LOG_LEVEL_HIERARCHY.slice(index);
}

async function bootstrap() {
  const logLevel = process.env.LOG_LEVEL ?? 'log';

  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    logger: getLogLevels(logLevel),
  });

  app.use(helmet());
  app.use(cookieParser());

  app.setGlobalPrefix('api');

  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      forbidUnknownValues: true,
    }),
  );

  const isProduction = process.env.NODE_ENV === 'production';

  // Trust Nginx reverse proxy (X-Forwarded-For) for correct client IP in rate limiting
  if (isProduction) {
    (app.getHttpAdapter().getInstance() as import('express').Express).set('trust proxy', 1);
  }

  app.enableCors({
    origin: isProduction ? 'https://app.startclaw.ai' : 'http://localhost:3001',
    credentials: true,
  });

  // Rate limiting
  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });

  const deployMutateLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => req.method === 'GET',
  });

  app.use('/api/auth', authLimiter);
  app.use('/api/deployments', deployMutateLimiter);

  if (!isProduction) {
    const config = new DocumentBuilder()
      .setTitle('StartClaw API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
}

void bootstrap();
