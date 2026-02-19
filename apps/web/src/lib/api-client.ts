import type { ApiError, AuthResponse, AuthUser, Deployment } from '@startclaw/shared';

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
}

export interface CreateDeploymentInput {
  botName: string;
  platform: string;
  platformToken: string;
  model: string;
  systemPrompt?: string;
}

export interface UpdateDeploymentInput {
  botName?: string;
  model?: string;
  systemPrompt?: string | null;
}

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api';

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

export interface DeploymentEvent {
  id: string;
  deploymentId: string;
  type: string;
  message: string;
  createdAt: string;
}

export interface PromptTemplate {
  id: string;
  name: string;
  description: string;
  content: string;
  category: string;
  sortOrder: number;
}

export const deploymentsApi = {
  list(offset = 0, limit = 50): Promise<Deployment[]> {
    return apiClient<Deployment[]>(`/deployments?offset=${offset}&limit=${limit}`);
  },
  create(input: CreateDeploymentInput): Promise<Deployment> {
    return apiClient<Deployment>('/deployments', { method: 'POST', body: input });
  },
  register(input: CreateDeploymentInput): Promise<Deployment> {
    return apiClient<Deployment>('/deployments/register', { method: 'POST', body: input });
  },
  restart(id: string): Promise<Deployment> {
    return apiClient<Deployment>(`/deployments/${id}/restart`, { method: 'POST' });
  },
  update(id: string, input: UpdateDeploymentInput): Promise<Deployment> {
    return apiClient<Deployment>(`/deployments/${id}`, { method: 'PATCH', body: input });
  },
  getActivity(id: string): Promise<DeploymentEvent[]> {
    return apiClient<DeploymentEvent[]>(`/deployments/${id}/activity`);
  },
};

export const templatesApi = {
  list(): Promise<PromptTemplate[]> {
    return apiClient<PromptTemplate[]>('/templates');
  },
};

export const modelsApi = {
  list(): Promise<ModelInfo[]> {
    return apiClient<ModelInfo[]>('/models');
  },
};

export interface UsageInfo {
  deploymentId: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  limitUsd: number;
  bonusLimitUsd: number;
  usagePercent: number;
}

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
