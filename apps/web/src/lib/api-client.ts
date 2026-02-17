import type { ApiError, AuthResponse, AuthUser, Deployment } from '@startclaw/shared';

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
}

export interface CreateDeploymentInput {
  botName: string;
  telegramToken: string;
  model: string;
  systemPrompt?: string;
}

const BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api';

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
    const firstMessage = apiError.errors[0]?.message ?? 'Unknown error';
    super(firstMessage);
    this.name = 'ApiClientError';
  }
}

/** Typed fetch wrapper for the StartClaw API. */
export async function apiClient<T>(
  path: string,
  options: ApiClientOptions = {},
): Promise<T> {
  const { body, headers: customHeaders, ...rest } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...customHeaders as Record<string, string>,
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
    const errorBody = (await response.json()) as ApiError;
    throw new ApiClientError(response.status, errorBody);
  }

  const json = (await response.json()) as { data: T };
  return json.data;
}

export const authApi = {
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
  create(input: CreateDeploymentInput): Promise<Deployment> {
    return apiClient<Deployment>('/deployments', { method: 'POST', body: input });
  },
  restart(id: string): Promise<Deployment> {
    return apiClient<Deployment>(`/deployments/${id}/restart`, { method: 'POST' });
  },
  remove(id: string): Promise<Deployment> {
    return apiClient<Deployment>(`/deployments/${id}`, { method: 'DELETE' });
  },
};

export const modelsApi = {
  list(): Promise<ModelInfo[]> {
    return apiClient<ModelInfo[]>('/models');
  },
};

export const billingApi = {
  createPortalSession(): Promise<{ url: string }> {
    return apiClient<{ url: string }>('/billing/portal', { method: 'POST' });
  },
};
