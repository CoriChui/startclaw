import type { DeploymentStatus, DeploymentEventType, Platform } from './enums.js';

export interface User {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  googleId: string;
  stripeCustomerId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Deployment {
  id: string;
  userId: string;
  containerId: string | null;
  botName: string;
  platform: Platform;
  platformToken: string;
  model: string;
  systemPrompt: string | null;
  status: DeploymentStatus;
  skills: string[];
  webhookUrl: string | null;
  volumePath: string | null;
  lastRestartedAt: Date | null;
  lastSkillsChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApiKey {
  id: string;
  userId: string;
  provider: string;
  encryptedKey: string;
  label: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Subscription {
  id: string;
  userId: string;
  deploymentId: string;
  stripeSubscriptionId: string;
  stripePriceId: string;
  status: string;
  bonusLimitUsd: number;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface UsageRecord {
  id: string;
  deploymentId: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  estimatedCostUsd: number;
  model: string;
  collectedAt: Date;
}

export interface DeploymentEvent {
  id: string;
  deploymentId: string;
  type: DeploymentEventType;
  message: string;
  createdAt: Date;
}

export interface PromptTemplate {
  id: string;
  name: string;
  description: string;
  content: string;
  category: string;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}
