import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '@/lib/api-client';

const ADMIN_DEPLOYMENTS_KEY = ['admin', 'deployments'] as const;
const POLL_INTERVAL = 15_000;

export function useAdminDeployments() {
  return useQuery({
    queryKey: ADMIN_DEPLOYMENTS_KEY,
    queryFn: () => adminApi.listDeployments(),
    refetchInterval: POLL_INTERVAL,
  });
}

export function useAdminRestartDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminApi.restartDeployment(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_DEPLOYMENTS_KEY });
    },
  });
}

export function useAdminStopDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminApi.stopDeployment(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_DEPLOYMENTS_KEY });
    },
  });
}

export function useAdminDeleteDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminApi.deleteDeployment(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_DEPLOYMENTS_KEY });
    },
  });
}

export function useAdminRefreshAllConfigs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => adminApi.refreshAllConfigs(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_DEPLOYMENTS_KEY });
    },
  });
}
