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
  ForgotPasswordRequestSchema,
  ResetPasswordRequestSchema,
} from './schemas/auth.js';
export type {
  GoogleAuthRequest,
  AuthResponse,
  RegisterRequest,
  LoginRequest,
  ForgotPasswordRequest,
  ResetPasswordRequest,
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
  PaymentMethodInfo,
  AdminUserResponse,
  AdminDeploymentResponse,
  SkillInfo,
  InstallSkillRequest,
  CatalogSkillResponse,
  ToolUsageStat,
  SessionToolCall,
  SessionTurnResponse,
} from './types/api-contracts.js';

export { ErrorCodes } from './errors/codes.js';

export const SHARED_VERSION = '1.0.0' as const;
