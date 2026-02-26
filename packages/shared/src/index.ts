export { ApiEnvSchema, WebEnvSchema, RootEnvSchema, EnvSchema } from './schemas/env.js';
export type { ApiEnv, WebEnv, RootEnv, Env } from './schemas/env.js';

export {
  PaginationMetaSchema,
  ApiResponseSchema,
  ApiErrorItemSchema,
  ApiErrorSchema,
} from './schemas/api.js';
export type { PaginationMeta, ApiResponse, ApiErrorItem, ApiError } from './schemas/api.js';

export {
  DeploymentStatus,
  DeploymentStatusSchema,
  Platform,
  PlatformSchema,
  DeploymentEventType,
  UserRole,
} from './types/enums.js';

export type {
  User,
  Deployment,
  ApiKey,
  Subscription,
  UsageRecord,
  DeploymentEvent,
  PromptTemplate,
} from './types/models.js';

export type { JwtPayload, AuthUser, AuthUserSubscription } from './types/auth.js';

export {
  GoogleAuthRequestSchema,
  AuthUserSchema,
  AuthResponseSchema,
  RegisterRequestSchema,
  LoginRequestSchema,
} from './schemas/auth.js';
export type {
  GoogleAuthRequest,
  AuthResponse,
  RegisterRequest,
  LoginRequest,
} from './schemas/auth.js';

export type {
  CreateDeploymentRequest,
  UpdateDeploymentRequest,
  DeploymentResponse,
  ActivityEvent,
  WorkspaceFiles,
  CronJobSchedule,
  CronJob,
  WhatsAppQrResponse,
  WhatsAppStatusResponse,
  WhatsAppLinkedResponse,
  UsageInfo,
  ConversationStats,
  UsageHistoryItem,
  ModelInfo,
  PromptTemplateResponse,
  AdminDeploymentResponse,
} from './types/api-contracts.js';

export { ClawHubSkillSchema, ClawHubSkillsResponseSchema } from './schemas/skills.js';
export type { ClawHubSkill, ClawHubSkillsResponse } from './schemas/skills.js';

export { ErrorCodes } from './errors/codes.js';

export const SHARED_VERSION = '1.0.0' as const;
