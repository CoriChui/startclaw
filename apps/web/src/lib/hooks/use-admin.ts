import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '@/lib/api-client';

const ADMIN_DEPLOYMENTS_KEY = ['admin', 'deployments'] as const;
const ADMIN_USERS_KEY = ['admin', 'users'] as const;
const POLL_INTERVAL = 15_000;

export function useAdminDeployments(search = '') {
  return useQuery({
    queryKey: [...ADMIN_DEPLOYMENTS_KEY, search],
    queryFn: () => adminApi.listDeployments(0, 100, search),
    refetchInterval: POLL_INTERVAL,
    placeholderData: (prev) => prev,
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

export function useAdminUsers(offset: number, limit: number, search = '') {
  return useQuery({
    queryKey: [...ADMIN_USERS_KEY, offset, limit, search],
    queryFn: () => adminApi.listUsers(offset, limit, search),
    refetchInterval: POLL_INTERVAL,
    placeholderData: (prev) => prev,
  });
}

export function useAdminSetBonusCredits() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      deploymentId,
      bonusLimitUsd,
    }: {
      deploymentId: string;
      bonusLimitUsd: number;
    }) => adminApi.setBonusCredits(deploymentId, bonusLimitUsd),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_USERS_KEY });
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

// ── Site APIs ──────────────────────────────────────────────────────

const ADMIN_SITE_APIS_KEY = ['admin', 'site-apis'] as const;

export function useAdminSiteApis() {
  return useQuery({
    queryKey: ADMIN_SITE_APIS_KEY,
    queryFn: () => adminApi.listSiteApis(),
  });
}

export function useAdminAddSiteApi() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (api: Record<string, unknown>) => adminApi.addSiteApi(api),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_SITE_APIS_KEY });
    },
  });
}

export function useAdminDeleteSiteApi() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (domain: string) => adminApi.deleteSiteApi(domain),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_SITE_APIS_KEY });
    },
  });
}
