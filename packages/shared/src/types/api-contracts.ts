import type { DeploymentStatus, Platform } from './enums.js';

// ── Request contracts ────────────────────────────────────────────────

export interface CreateDeploymentRequest {
  botName: string;
  platform: string;
  platformToken: string;
  slackAppToken?: string;
  model: string;
  systemPrompt?: string;
  ownerChatId?: string;
}

export interface UpdateDeploymentRequest {
  botName?: string;
  model?: string;
  systemPrompt?: string | null;
  soulMd?: string | null;
  agentsMd?: string | null;
  toolsMd?: string | null;
  userMd?: string | null;
  platformToken?: string;
  slackAppToken?: string;
  ownerChatId?: string;
}

// ── Response contracts ───────────────────────────────────────────────

export interface DeploymentResponse {
  id: string;
  botName: string;
  platform: Platform;
  model: string;
  status: DeploymentStatus;
  webhookUrl: string | null;
  createdAt: string;
  updatedAt: string;
  systemPrompt: string | null;
  soulMd: string | null;
  userMd: string | null;
  platformTokenHint: string | null;
  slackAppTokenHint: string | null;
  ownerChatId: string | null;
}

export interface ActivityEvent {
  id: string;
  deploymentId: string;
  type: string;
  message: string;
  createdAt: string;
}

export interface WorkspaceFiles {
  soulMd: string;
  agentsMd: string;
  toolsMd: string;
  userMd: string;
}

export interface CronJobSchedule {
  kind: 'cron' | 'every';
  expr?: string;
  everyMs?: number;
  tz?: string;
}

export interface CronJob {
  jobId: string;
  name: string;
  enabled: boolean;
  schedule: CronJobSchedule;
  message: string;
}

export interface WhatsAppQrResponse {
  qrDataUrl: string;
  alreadyLinked: boolean;
  message: string;
}

export interface WhatsAppStatusResponse {
  connected: boolean;
  message: string;
}

export interface WhatsAppLinkedResponse {
  linked: boolean;
  running: boolean;
}

export interface UsageInfo {
  deploymentId: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimatedCostUsd: number;
  limitUsd: number;
  bonusLimitUsd: number;
  usagePercent: number;
}

export interface ConversationStats {
  totalMessages: number;
  userMessages: number;
  assistantMessages: number;
  uniqueUsers: number;
  sessions: number;
  lastActiveAt: string | null;
}

export interface UsageHistoryItem {
  date: string;
  cost: number;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
}

export interface PromptTemplateResponse {
  id: string;
  name: string;
  description: string;
  content: string;
  category: string;
  sortOrder: number;
}

export interface SkillInfo {
  name: string;
  version: string | null;
  description: string | null;
}

export interface InstallSkillRequest {
  source: string;
}

export interface CatalogSkillResponse {
  name: string;
  description: string;
  author: string;
  category: string;
  url: string;
}

export interface ToolUsageStat {
  tool: string;
  count: number;
  lastUsedAt: string;
}

export interface SessionToolCall {
  tool: string;
  arguments: string;
  output: string;
  success: boolean;
  durationMs: number;
}

export interface SessionTurnResponse {
  turnId: string;
  timestamp: string;
  sender: string;
  userMessage: string;
  botResponse: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  durationMs: number;
  toolCalls: SessionToolCall[];
  iterations: number;
  success: boolean;
  inProgress?: boolean;
}

export interface PaymentMethodInfo {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}

export interface AdminUserResponse {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
  botCount: number;
  deployments: {
    id: string;
    botName: string;
    status: string;
    bonusLimitUsd: number;
  }[];
}

export interface AdminDeploymentResponse extends DeploymentResponse {
  userId: string;
  ownerEmail: string;
  ownerName: string | null;
  containerId: string | null;
}
