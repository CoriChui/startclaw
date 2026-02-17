'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { deploymentsApi, modelsApi, billingApi } from '@/lib/api-client';

const DEPLOYMENTS_KEY = ['deployments'] as const;
const MODELS_KEY = ['models'] as const;

export function useDeployments() {
  return useQuery({
    queryKey: DEPLOYMENTS_KEY,
    queryFn: () => deploymentsApi.list(),
    refetchInterval: 5000,
  });
}

export function useModels() {
  return useQuery({
    queryKey: MODELS_KEY,
    queryFn: () => modelsApi.list(),
    staleTime: Infinity,
  });
}

export function useCreateDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deploymentsApi.create,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
    },
  });
}

export function useRestartDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deploymentsApi.restart(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
    },
  });
}

export function useDeleteDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deploymentsApi.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
    },
  });
}

export function useCreatePortalSession() {
  return useMutation({
    mutationFn: () => billingApi.createPortalSession(),
  });
}
