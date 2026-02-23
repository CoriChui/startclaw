import type {
  ApiError,
  AuthResponse,
  AuthUser,
  Deployment,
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
  ClawHubSkill,
  ClawHubSkillsResponse,
} from '@startclaw/shared';

export type {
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
  ClawHubSkillsResponse,
};

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

const TOKEN_KEY = 'startclaw_token';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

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

  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...rest,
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

  const json = (await response.json()) as { data: T };
  return json.data;
}

export const authApi = {
  register(email: string, password: string, name?: string): Promise<AuthResponse> {
    return apiClient<AuthResponse>('/auth/register', {
      method: 'POST',
      body: { email, password, name },
    });
  },

  login(email: string, password: string): Promise<AuthResponse> {
    return apiClient<AuthResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
  },

  loginWithGoogle(idToken: string): Promise<AuthResponse> {
    return apiClient<AuthResponse>('/auth/google', {
      method: 'POST',
      body: { idToken },
    });
  },

  getMe(): Promise<AuthUser> {
    return apiClient<AuthUser>('/auth/me');
  },
};

export const deploymentsApi = {
  list(offset = 0, limit = 50): Promise<Deployment[]> {
    return apiClient<Deployment[]>(`/deployments?offset=${offset}&limit=${limit}`);
  },
  create(input: CreateDeploymentRequest): Promise<Deployment> {
    return apiClient<Deployment>('/deployments', { method: 'POST', body: input });
  },
  register(input: CreateDeploymentRequest): Promise<Deployment> {
    return apiClient<Deployment>('/deployments/register', { method: 'POST', body: input });
  },
  restart(id: string): Promise<Deployment> {
    return apiClient<Deployment>(`/deployments/${id}/restart`, { method: 'POST' });
  },
  update(id: string, input: UpdateDeploymentRequest): Promise<Deployment> {
    return apiClient<Deployment>(`/deployments/${id}`, { method: 'PATCH', body: input });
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
  startWhatsAppQr(id: string): Promise<WhatsAppQrResponse> {
    return apiClient<WhatsAppQrResponse>(`/deployments/${id}/whatsapp/qr`, { method: 'POST' });
  },
  getWhatsAppStatus(id: string): Promise<WhatsAppStatusResponse> {
    return apiClient<WhatsAppStatusResponse>(`/deployments/${id}/whatsapp/status`);
  },
  getWhatsAppLinked(id: string): Promise<WhatsAppLinkedResponse> {
    return apiClient<WhatsAppLinkedResponse>(`/deployments/${id}/whatsapp/linked`);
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
  createCheckoutSession(priceId: string, deploymentId?: string): Promise<{ url: string }> {
    return apiClient<{ url: string }>('/billing/checkout', {
      method: 'POST',
      body: { priceId, ...(deploymentId ? { deploymentId } : {}) },
    });
  },
  createPortalSession(): Promise<{ url: string }> {
    return apiClient<{ url: string }>('/billing/portal', { method: 'POST' });
  },
  createTopupSession(amount: 5 | 10 | 20, deploymentId: string): Promise<{ url: string }> {
    return apiClient<{ url: string }>('/billing/topup', {
      method: 'POST',
      body: { amount, deploymentId },
    });
  },
};

export const usageApi = {
  getDeploymentUsage(deploymentId: string): Promise<UsageInfo> {
    return apiClient<UsageInfo>(`/deployments/${deploymentId}/usage`);
  },
  getUsageHistory(deploymentId: string): Promise<UsageHistoryItem[]> {
    return apiClient<UsageHistoryItem[]>(`/deployments/${deploymentId}/usage/history`);
  },
  getConversationStats(deploymentId: string): Promise<ConversationStats> {
    return apiClient<ConversationStats>(`/deployments/${deploymentId}/stats`);
  },
};

export const userSkillsApi = {
  get(): Promise<ClawHubSkill[]> {
    return apiClient<ClawHubSkill[]>('/users/me/skills');
  },
  save(slugs: string[]): Promise<ClawHubSkill[]> {
    return apiClient<ClawHubSkill[]>('/users/me/skills', { method: 'PUT', body: { slugs } });
  },
};

export const clawHubApi = {
  listSkills(params?: {
    offset?: number;
    limit?: number;
    category?: string;
  }): Promise<ClawHubSkillsResponse> {
    const searchParams = new URLSearchParams();
    if (params?.offset != null) searchParams.set('offset', String(params.offset));
    if (params?.limit != null) searchParams.set('limit', String(params.limit));
    if (params?.category) searchParams.set('category', params.category);
    const qs = searchParams.toString();
    return apiClient<ClawHubSkillsResponse>(`/clawhub/skills${qs ? `?${qs}` : ''}`);
  },
};
