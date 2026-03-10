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
};
