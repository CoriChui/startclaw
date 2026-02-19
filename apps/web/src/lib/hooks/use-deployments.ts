'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { deploymentsApi, modelsApi, billingApi, usageApi, templatesApi } from '@/lib/api-client';
import type { UpdateDeploymentInput, UsageHistoryItem, ConversationStats } from '@/lib/api-client';

const DEPLOYMENTS_KEY = ['deployments'] as const;
const MODELS_KEY = ['models'] as const;
const POLL_INTERVAL = 15_000;

export function useDeployments() {
  return useQuery({
    queryKey: DEPLOYMENTS_KEY,
    queryFn: () => deploymentsApi.list(),
    refetchInterval: POLL_INTERVAL,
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
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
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

export function useUpdateDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateDeploymentInput }) =>
      deploymentsApi.update(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
    },
  });
}

export function useCreateTopupSession() {
  return useMutation({
    mutationFn: ({ amount, deploymentId }: { amount: 5 | 10 | 20; deploymentId: string }) =>
      billingApi.createTopupSession(amount, deploymentId),
  });
}

export function useCreateCheckoutSession() {
  return useMutation({
    mutationFn: ({ priceId, deploymentId }: { priceId: string; deploymentId?: string }) =>
      billingApi.createCheckoutSession(priceId, deploymentId),
  });
}

export function useCreatePortalSession() {
  return useMutation({
    mutationFn: () => billingApi.createPortalSession(),
  });
}

export function useDeploymentUsage(deploymentId: string | undefined) {
  return useQuery({
    queryKey: ['usage', deploymentId],
    queryFn: () => usageApi.getDeploymentUsage(deploymentId!),
    enabled: !!deploymentId,
    refetchInterval: POLL_INTERVAL,
  });
}

export function useUsageHistory(deploymentId: string | undefined) {
  return useQuery<UsageHistoryItem[]>({
    queryKey: ['usage-history', deploymentId],
    queryFn: () => usageApi.getUsageHistory(deploymentId!),
    enabled: !!deploymentId,
    refetchInterval: POLL_INTERVAL,
  });
}

export function useConversationStats(deploymentId: string | undefined) {
  return useQuery<ConversationStats>({
    queryKey: ['conversation-stats', deploymentId],
    queryFn: () => usageApi.getConversationStats(deploymentId!),
    enabled: !!deploymentId,
    refetchInterval: POLL_INTERVAL,
  });
}

export function useDeploymentActivity(deploymentId: string | undefined) {
  return useQuery({
    queryKey: ['activity', deploymentId],
    queryFn: () => deploymentsApi.getActivity(deploymentId!),
    enabled: !!deploymentId,
    refetchInterval: POLL_INTERVAL,
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: ['templates'],
    queryFn: () => templatesApi.list(),
    staleTime: Infinity,
  });
}
