import { z } from 'zod';

export const Plan = {
  FREE: 'FREE',
  PRO: 'PRO',
  ENTERPRISE: 'ENTERPRISE',
} as const;

export type Plan = (typeof Plan)[keyof typeof Plan];

export const PlanSchema = z.enum(['FREE', 'PRO', 'ENTERPRISE']);

export const DeploymentStatus = {
  DEPLOYING: 'DEPLOYING',
  RUNNING: 'RUNNING',
  STOPPED: 'STOPPED',
  FAILED: 'FAILED',
} as const;

export type DeploymentStatus = (typeof DeploymentStatus)[keyof typeof DeploymentStatus];

export const DeploymentStatusSchema = z.enum(['DEPLOYING', 'RUNNING', 'STOPPED', 'FAILED']);
