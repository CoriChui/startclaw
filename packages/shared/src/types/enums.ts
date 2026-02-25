import { z } from 'zod';

export const DeploymentStatus = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  DEPLOYING: 'DEPLOYING',
  RUNNING: 'RUNNING',
  STOPPED: 'STOPPED',
  FAILED: 'FAILED',
} as const;

export type DeploymentStatus = (typeof DeploymentStatus)[keyof typeof DeploymentStatus];

export const DeploymentStatusSchema = z.enum([
  'PENDING_PAYMENT',
  'DEPLOYING',
  'RUNNING',
  'STOPPED',
  'FAILED',
]);

export const Platform = {
  TELEGRAM: 'TELEGRAM',
  DISCORD: 'DISCORD',
  WHATSAPP: 'WHATSAPP',
  SLACK: 'SLACK',
} as const;

export type Platform = (typeof Platform)[keyof typeof Platform];

export const PlatformSchema = z.enum(['TELEGRAM', 'DISCORD', 'WHATSAPP', 'SLACK']);

export const UserRole = {
  USER: 'USER',
  ADMIN: 'ADMIN',
} as const;

export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const DeploymentEventType = {
  DEPLOYED: 'DEPLOYED',
  RESTARTED: 'RESTARTED',
  STOPPED: 'STOPPED',
  FAILED: 'FAILED',
  UPDATED: 'UPDATED',
  TOPUP: 'TOPUP',
  USAGE_WARNING: 'USAGE_WARNING',
  USAGE_LIMIT: 'USAGE_LIMIT',
} as const;

export type DeploymentEventType = (typeof DeploymentEventType)[keyof typeof DeploymentEventType];
