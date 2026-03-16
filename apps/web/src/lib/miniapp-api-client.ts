import type { SessionTurnResponse } from '@startclaw/shared';

// Always use relative /api path — works via Vite dev proxy and Nginx in production.
// The mini app runs inside Telegram's webview which can't reach localhost.
const BASE_URL = '/api';

interface PaginatedResponse<T> {
  data: T;
  meta?: {
    pagination?: {
      total: number;
      offset: number;
      limit: number;
    };
  };
}

interface DataResponse<T> {
  data: T;
}

function getInitData(): string {
  return window.Telegram?.WebApp.initData ?? '';
}

async function miniappFetch<T>(path: string): Promise<PaginatedResponse<T>> {
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': getInitData(),
    },
  });

  if (!response.ok) {
    throw new Error(`Mini App API error: ${response.status}`);
  }

  return (await response.json()) as PaginatedResponse<T>;
}

async function miniappPost<T>(path: string, body: unknown): Promise<DataResponse<T>> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': getInitData(),
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`Mini App API error: ${response.status}`);
  }

  return (await response.json()) as DataResponse<T>;
}

export interface AssistScreenshot {
  title: string;
  url: string;
  screenshot: string;
  viewport: { width: number; height: number };
  focusedInput?: { tag: string; type: string; placeholder: string; value: string } | null;
}

export const miniappApi = {
  async getHistory(
    deploymentId: string,
    params: { offset: number; limit: number },
  ): Promise<{ turns: SessionTurnResponse[]; total: number }> {
    const res = await miniappFetch<SessionTurnResponse[]>(
      `/miniapp/${deploymentId}/history?offset=${params.offset}&limit=${params.limit}`,
    );
    return {
      turns: res.data,
      total: res.meta?.pagination?.total ?? res.data.length,
    };
  },

  async assistScreenshot(deploymentId: string, sessionId?: string): Promise<AssistScreenshot> {
    const res = await miniappPost<AssistScreenshot>(`/miniapp/${deploymentId}/assist/screenshot`, {
      sessionId,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight - 90,
    });
    return res.data;
  },

  async assistClick(
    deploymentId: string,
    x: number,
    y: number,
    sessionId?: string,
  ): Promise<AssistScreenshot> {
    const res = await miniappPost<AssistScreenshot>(`/miniapp/${deploymentId}/assist/click`, {
      x,
      y,
      sessionId,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight - 90,
    });
    return res.data;
  },

  async assistType(
    deploymentId: string,
    text: string,
    pressEnter?: boolean,
    sessionId?: string,
  ): Promise<AssistScreenshot> {
    const res = await miniappPost<AssistScreenshot>(`/miniapp/${deploymentId}/assist/type`, {
      text,
      pressEnter,
      sessionId,
    });
    return res.data;
  },

  async assistSetValue(
    deploymentId: string,
    value: string,
    pressEnter?: boolean,
    sessionId?: string,
  ): Promise<AssistScreenshot> {
    const res = await miniappPost<AssistScreenshot>(`/miniapp/${deploymentId}/assist/set-value`, {
      value,
      pressEnter,
      sessionId,
    });
    return res.data;
  },

  async assistNavigate(
    deploymentId: string,
    url: string,
    sessionId?: string,
  ): Promise<AssistScreenshot> {
    const res = await miniappPost<AssistScreenshot>(`/miniapp/${deploymentId}/assist/navigate`, {
      url,
      sessionId,
    });
    return res.data;
  },
};
