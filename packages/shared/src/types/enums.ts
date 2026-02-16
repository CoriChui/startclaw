import { z } from 'zod';

export const Plan = {
  FREE: 'FREE',
  PRO: 'PRO',
  ENTERPRISE: 'ENTERPRISE',
} as const;

export type Plan = (typeof Plan)[keyof typeof Plan];

export const PlanSchema = z.enum(['FREE', 'PRO', 'ENTERPRISE']);

export const DeploymentStatus = {
  RUNNING: 'RUNNING',
  STOPPED: 'STOPPED',
  FAILED: 'FAILED',
} as const;

export type DeploymentStatus = (typeof DeploymentStatus)[keyof typeof DeploymentStatus];

export const DeploymentStatusSchema = z.enum(['RUNNING', 'STOPPED', 'FAILED']);
