import type {
  ApiError,
  AuthResponse,
  AuthUser,
  DeploymentResponse,
  CreateDeploymentRequest,
  UpdateDeploymentRequest,
  WorkspaceFiles,
  ActivityEvent,
  CronJob,
  CronJobSchedule,
  WhatsAppQrResponse,
  WhatsAppStatusResponse,
  WhatsAppLinkedResponse,
  UsageInfo,
  ConversationStats,
  UsageHistoryItem,
  ModelInfo,
  PromptTemplateResponse,
  AdminDeploymentResponse,
  AdminUserResponse,
  SkillInfo,
  CatalogSkillResponse,
  ToolUsageStat,
  SessionTurnResponse,
  PaymentMethodInfo,
} from '@startclaw/shared';

export type {
  DeploymentResponse,
  CreateDeploymentRequest,
  UpdateDeploymentRequest,
  WorkspaceFiles,
  ActivityEvent,
  CronJob,
  CronJobSchedule,
  WhatsAppQrResponse,
  WhatsAppStatusResponse,
  WhatsAppLinkedResponse,
  UsageInfo,
  ConversationStats,
  UsageHistoryItem,
  ModelInfo,
  PromptTemplateResponse,
  AdminDeploymentResponse,
  SkillInfo,
  CatalogSkillResponse,
  SessionTurnResponse,
  PaymentMethodInfo,
};

import { getMetaCookies } from './meta-cookies.js';
import { getUtmParams } from './utm.js';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

interface ApiClientOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly apiError: ApiError,
  ) {
    const firstMessage = apiError.errors?.[0]?.message ?? 'Unknown error';
    super(firstMessage);
    this.name = 'ApiClientError';
  }
}

/** Typed fetch wrapper for the StartClaw API. */
export async function apiClient<T>(path: string, options: ApiClientOptions = {}): Promise<T> {
  const { body, headers: customHeaders, ...rest } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(customHeaders as Record<string, string>),
  };

  const response = await fetch(`${BASE_URL}${path}`, {
    ...rest,
    credentials: 'include',
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let errorBody: ApiError;
    try {
      errorBody = (await response.json()) as ApiError;
    } catch {
      errorBody = {
        errors: [{ code: 'UNKNOWN', message: response.statusText || 'Request failed' }],
      };
    }
    throw new ApiClientError(response.status, errorBody);
  }

  const json = (await response.json()) as { data: T; meta?: ResponseMeta };
  return json.data;
}

export interface PaginationMeta {
  total: number;
  offset: number;
  limit: number;
}

interface ResponseMeta {
  pagination?: PaginationMeta;
}

export interface PaginatedResponse<T> {
  data: T;
  pagination: PaginationMeta;
}

/** Like apiClient but also returns pagination meta. */
export async function apiClientPaginated<T>(
  path: string,
  options: ApiClientOptions = {},
): Promise<PaginatedResponse<T>> {
  const { body, headers: customHeaders, ...rest } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(customHeaders as Record<string, string>),
  };

  const response = await fetch(`${BASE_URL}${path}`, {
    ...rest,
    credentials: 'include',
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let errorBody: ApiError;
    try {
      errorBody = (await response.json()) as ApiError;
    } catch {
      errorBody = {
        errors: [{ code: 'UNKNOWN', message: response.statusText || 'Request failed' }],
      };
    }
    throw new ApiClientError(response.status, errorBody);
  }

  const json = (await response.json()) as { data: T; meta?: ResponseMeta };
  return {
    data: json.data,
    pagination: json.meta?.pagination ?? { total: 0, offset: 0, limit: 0 },
  };
}

export const authApi = {
  register(
    email: string,
    password: string,
    name?: string,
    metaEventId?: string,
  ): Promise<AuthResponse> {
    return apiClient<AuthResponse>('/auth/register', {
      method: 'POST',
      body: {
        email,
        password,
        name,
        metaEventId,
        ...getMetaCookies(),
        ...getUtmParams(),
        eventSourceUrl: window.location.href,
      },
    });
  },

  login(email: string, password: string, metaEventId?: string): Promise<AuthResponse> {
    return apiClient<AuthResponse>('/auth/login', {
      method: 'POST',
      body: {
        email,
        password,
        metaEventId,
        ...getMetaCookies(),
        ...getUtmParams(),
        eventSourceUrl: window.location.href,
      },
    });
  },

  loginWithGoogle(idToken: string, metaEventId?: string): Promise<AuthResponse> {
    return apiClient<AuthResponse>('/auth/google', {
      method: 'POST',
      body: {
        idToken,
        metaEventId,
        ...getMetaCookies(),
        ...getUtmParams(),
        eventSourceUrl: window.location.href,
      },
    });
  },

  getMe(): Promise<AuthUser> {
    return apiClient<AuthUser>('/auth/me');
  },

  async logout(): Promise<void> {
    await apiClient<null>('/auth/logout', { method: 'POST' });
  },

  forgotPassword(email: string): Promise<null> {
    return apiClient<null>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  },

  resetPassword(token: string, password: string): Promise<null> {
    return apiClient<null>('/auth/reset-password', {
      method: 'POST',
      body: { token, password },
    });
  },
};

export const deploymentsApi = {
  list(offset = 0, limit = 50): Promise<DeploymentResponse[]> {
    return apiClient<DeploymentResponse[]>(`/deployments?offset=${offset}&limit=${limit}`);
  },
  create(input: CreateDeploymentRequest): Promise<DeploymentResponse> {
    return apiClient<DeploymentResponse>('/deployments', { method: 'POST', body: input });
  },
  register(input: CreateDeploymentRequest): Promise<DeploymentResponse> {
    return apiClient<DeploymentResponse>('/deployments/register', { method: 'POST', body: input });
  },
  cancelPending(id: string): Promise<void> {
    return apiClient<void>(`/deployments/${id}`, { method: 'DELETE' });
  },
  restart(id: string): Promise<DeploymentResponse> {
    return apiClient<DeploymentResponse>(`/deployments/${id}/restart`, { method: 'POST' });
  },
  update(id: string, input: UpdateDeploymentRequest): Promise<DeploymentResponse> {
    return apiClient<DeploymentResponse>(`/deployments/${id}`, { method: 'PATCH', body: input });
  },
  getActivity(id: string): Promise<ActivityEvent[]> {
    return apiClient<ActivityEvent[]>(`/deployments/${id}/activity`);
  },
  getWorkspaceFiles(id: string): Promise<WorkspaceFiles> {
    return apiClient<WorkspaceFiles>(`/deployments/${id}/workspace-files`);
  },
  getCronJobs(id: string): Promise<CronJob[]> {
    return apiClient<CronJob[]>(`/deployments/${id}/cron-jobs`);
  },
  updateCronJobs(id: string, jobs: CronJob[]): Promise<CronJob[]> {
    return apiClient<CronJob[]>(`/deployments/${id}/cron-jobs`, {
      method: 'PUT',
      body: { jobs },
    });
  },
  startWhatsAppQr(id: string, force = false): Promise<WhatsAppQrResponse> {
    const params = force ? '?force=true' : '';
    return apiClient<WhatsAppQrResponse>(`/deployments/${id}/whatsapp/qr${params}`, {
      method: 'POST',
    });
  },
  getWhatsAppStatus(id: string): Promise<WhatsAppStatusResponse> {
    return apiClient<WhatsAppStatusResponse>(`/deployments/${id}/whatsapp/status`);
  },
  getWhatsAppLinked(id: string): Promise<WhatsAppLinkedResponse> {
    return apiClient<WhatsAppLinkedResponse>(`/deployments/${id}/whatsapp/linked`);
  },
  listSkills(id: string): Promise<SkillInfo[]> {
    return apiClient<SkillInfo[]>(`/deployments/${id}/skills`);
  },
  installSkill(id: string, source: string): Promise<SkillInfo[]> {
    return apiClient<SkillInfo[]>(`/deployments/${id}/skills`, {
      method: 'POST',
      body: { source },
    });
  },
  removeSkill(id: string, name: string): Promise<SkillInfo[]> {
    return apiClient<SkillInfo[]>(`/deployments/${id}/skills/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    });
  },
  getToolStats(id: string): Promise<ToolUsageStat[]> {
    return apiClient<ToolUsageStat[]>(`/deployments/${id}/tool-stats`);
  },
  getSessionHistory(
    id: string,
    params?: { offset?: number; limit?: number },
  ): Promise<SessionTurnResponse[]> {
    const searchParams = new URLSearchParams();
    if (params?.offset != null) searchParams.set('offset', String(params.offset));
    if (params?.limit != null) searchParams.set('limit', String(params.limit));
    const qs = searchParams.toString();
    return apiClient<SessionTurnResponse[]>(`/deployments/${id}/history${qs ? `?${qs}` : ''}`);
  },
};

export const templatesApi = {
  list(): Promise<PromptTemplateResponse[]> {
    return apiClient<PromptTemplateResponse[]>('/templates');
  },
};

export const modelsApi = {
  list(): Promise<ModelInfo[]> {
    return apiClient<ModelInfo[]>('/models');
  },
};

export const billingApi = {
  createCheckoutSession(
    priceId: string,
    deploymentId?: string,
    type?: 'pool' | 'standard' | 'shared',
  ): Promise<{ url: string }> {
    return apiClient<{ url: string }>('/billing/checkout', {
      method: 'POST',
      body: {
        priceId,
        ...(deploymentId ? { deploymentId } : {}),
        ...(type ? { type } : {}),
        ...getMetaCookies(),
        ...getUtmParams(),
        eventSourceUrl: window.location.href,
      },
    });
  },
  createPortalSession(): Promise<{ url: string }> {
    return apiClient<{ url: string }>('/billing/portal', { method: 'POST' });
  },
  createTopupSession(amount: 5 | 10 | 20, deploymentId?: string): Promise<{ url: string }> {
    return apiClient<{ url: string }>('/billing/topup', {
      method: 'POST',
      body: { amount, ...(deploymentId ? { deploymentId } : {}), ...getMetaCookies() },
    });
  },
  getPaymentMethods(): Promise<PaymentMethodInfo[]> {
    return apiClient<PaymentMethodInfo[]>('/billing/payment-methods');
  },
  instantTopup(
    amount: 5 | 10 | 20,
    deploymentId?: string,
  ): Promise<{ charged: boolean; amount: number }> {
    return apiClient<{ charged: boolean; amount: number }>('/billing/topup/instant', {
      method: 'POST',
      body: { amount, ...(deploymentId ? { deploymentId } : {}) },
    });
  },
};

export const usageApi = {
  getDeploymentUsage(deploymentId: string, month?: string): Promise<UsageInfo> {
    const qs = month ? `?month=${month}` : '';
    return apiClient<UsageInfo>(`/deployments/${deploymentId}/usage${qs}`);
  },
  getUsageHistory(deploymentId: string, month?: string): Promise<UsageHistoryItem[]> {
    const qs = month ? `?month=${month}` : '';
    return apiClient<UsageHistoryItem[]>(`/deployments/${deploymentId}/usage/history${qs}`);
  },
  getConversationStats(deploymentId: string): Promise<ConversationStats> {
    return apiClient<ConversationStats>(`/deployments/${deploymentId}/stats`);
  },
};

export const skillsApi = {
  getCatalog(): Promise<CatalogSkillResponse[]> {
    return apiClient<CatalogSkillResponse[]>('/skills/catalog');
  },
};

export const whatsappApi = {
  exchangeToken(code: string): Promise<{ accessToken: string }> {
    return apiClient<{ accessToken: string }>('/whatsapp/exchange-token', {
      method: 'POST',
      body: { code },
    });
  },
};

export const poolApi = {
  getMyBot(): Promise<{ username: string; deepLink: string } | null> {
    return apiClient<{ username: string; deepLink: string } | null>('/bot-pool/my-bot');
  },
};

export const sharedBotApi = {
  getMyLink: () =>
    apiClient<{ paired: boolean; deepLink?: string; chatId?: string }>('/shared-bot/my-link'),
  getUsage: () =>
    apiClient<{
      messageCount: number;
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
      limitUsd: number;
      bonusLimitUsd: number;
      usagePercent: number;
      subscription: {
        status: string;
        cancelAtPeriodEnd: boolean;
        cancelAt: string | null;
        currentPeriodEnd: string;
      } | null;
    }>('/shared-bot/usage'),
  getUsageHistory: () =>
    apiClient<{ date: string; cost: number; messages: number }[]>('/shared-bot/usage/history'),
  getSessionHistory: (params?: { offset?: number; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.offset != null) sp.set('offset', String(params.offset));
    if (params?.limit != null) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return apiClient<SessionTurnResponse[]>(`/shared-bot/history${qs ? `?${qs}` : ''}`);
  },
  getCronJobs: () =>
    apiClient<
      {
        id: string;
        name: string | null;
        expression: string;
        schedule: string | null;
        prompt: string | null;
        enabled: boolean;
        lastRun: string | null;
        nextRun: string | null;
      }[]
    >('/shared-bot/cron-jobs'),
  toggleCronJob: (jobId: string, enabled: boolean) =>
    apiClient<{ ok: boolean }>(`/shared-bot/cron-jobs/${jobId}`, {
      method: 'PATCH',
      body: { enabled },
    }),
  deleteCronJob: (jobId: string) =>
    apiClient<{ ok: boolean }>(`/shared-bot/cron-jobs/${jobId}`, { method: 'DELETE' }),
};

export const adminApi = {
  listDeployments(offset = 0, limit = 50, search = ''): Promise<AdminDeploymentResponse[]> {
    const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
    if (search.trim()) params.set('search', search.trim());
    return apiClient<AdminDeploymentResponse[]>(`/admin/deployments?${params}`);
  },
  restartDeployment(id: string): Promise<void> {
    return apiClient<void>(`/admin/deployments/${id}/restart`, { method: 'POST' });
  },
  stopDeployment(id: string): Promise<void> {
    return apiClient<void>(`/admin/deployments/${id}/stop`, { method: 'POST' });
  },
  deleteDeployment(id: string): Promise<void> {
    return apiClient<void>(`/admin/deployments/${id}`, { method: 'DELETE' });
  },
  refreshAllConfigs(): Promise<{ refreshed: number; failed: string[] }> {
    return apiClient<{ refreshed: number; failed: string[] }>('/admin/deployments/refresh-all', {
      method: 'POST',
    });
  },
  listUsers(offset = 0, limit = 20, search = ''): Promise<PaginatedResponse<AdminUserResponse[]>> {
    const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
    if (search.trim()) params.set('search', search.trim());
    return apiClientPaginated<AdminUserResponse[]>(`/admin/users?${params}`);
  },
  setBonusCredits(deploymentId: string, bonusLimitUsd: number): Promise<{ bonusLimitUsd: number }> {
    return apiClient<{ bonusLimitUsd: number }>(
      `/admin/deployments/${deploymentId}/bonus-credits`,
      { method: 'PATCH', body: { bonusLimitUsd } },
    );
  },
  listSiteApis(): Promise<{ apis: Record<string, unknown>[] }> {
    return apiClient<{ apis: Record<string, unknown>[] }>('/admin/site-apis');
  },
  addSiteApi(api: Record<string, unknown>): Promise<{ ok: boolean; total: number }> {
    return apiClient<{ ok: boolean; total: number }>('/admin/site-apis', {
      method: 'POST',
      body: api,
    });
  },
  deleteSiteApi(domain: string): Promise<{ ok: boolean; deleted: number }> {
    return apiClient<{ ok: boolean; deleted: number }>(
      `/admin/site-apis/${encodeURIComponent(domain)}`,
      { method: 'DELETE' },
    );
  },
};
