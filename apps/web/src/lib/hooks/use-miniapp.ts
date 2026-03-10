import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { miniappApi } from '@/lib/miniapp-api-client';

export function useMiniAppHistory(deploymentId: string, offset: number, limit: number) {
  return useQuery({
    queryKey: ['miniapp-history', deploymentId, offset, limit],
    queryFn: () => miniappApi.getHistory(deploymentId, { offset, limit }),
    enabled: !!deploymentId,
  });
}

export function useTelegramTheme() {
  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (!tg) return;

    const colorScheme = tg.colorScheme;
    const root = document.documentElement;

    if (colorScheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, []);
}
