import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { deploymentsApi, modelsApi, billingApi, usageApi, templatesApi } from '@/lib/api-client';
import type {
  UpdateDeploymentRequest,
  UsageHistoryItem,
  ConversationStats,
  WorkspaceFiles,
  CronJob,
  WhatsAppQrResponse,
  WhatsAppStatusResponse,
  WhatsAppLinkedResponse,
} from '@startclaw/shared';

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
    mutationFn: ({ id, input }: { id: string; input: UpdateDeploymentRequest }) =>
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

export function useDeploymentUsage(deploymentId: string | undefined, month?: string) {
  return useQuery({
    queryKey: ['usage', deploymentId, month],
    queryFn: () => usageApi.getDeploymentUsage(deploymentId!, month),
    enabled: !!deploymentId,
    refetchInterval: POLL_INTERVAL,
  });
}

export function useUsageHistory(deploymentId: string | undefined, month?: string) {
  return useQuery<UsageHistoryItem[]>({
    queryKey: ['usage-history', deploymentId, month],
    queryFn: () => usageApi.getUsageHistory(deploymentId!, month),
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

export function useWorkspaceFiles(deploymentId: string | undefined) {
  return useQuery<WorkspaceFiles>({
    queryKey: ['workspace-files', deploymentId],
    queryFn: () => deploymentsApi.getWorkspaceFiles(deploymentId!),
    enabled: !!deploymentId,
  });
}

export function useCronJobs(deploymentId: string | undefined) {
  return useQuery<CronJob[]>({
    queryKey: ['cron-jobs', deploymentId],
    queryFn: () => deploymentsApi.getCronJobs(deploymentId!),
    enabled: !!deploymentId,
  });
}

export function useUpdateCronJobs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, jobs }: { id: string; jobs: CronJob[] }) =>
      deploymentsApi.updateCronJobs(id, jobs),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['cron-jobs', variables.id] });
    },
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

export function useWhatsAppQr() {
  return useMutation<WhatsAppQrResponse, Error, { id: string; force?: boolean }>({
    mutationFn: ({ id, force }) => deploymentsApi.startWhatsAppQr(id, force),
  });
}

export function useWhatsAppStatus(id: string | undefined, enabled: boolean) {
  return useQuery<WhatsAppStatusResponse>({
    queryKey: ['whatsapp-status', id],
    queryFn: () => deploymentsApi.getWhatsAppStatus(id!),
    enabled: !!id && enabled,
    refetchInterval: 5_000,
  });
}

export function useWhatsAppLinked(id: string | undefined, enabled: boolean) {
  return useQuery<WhatsAppLinkedResponse>({
    queryKey: ['whatsapp-linked', id],
    queryFn: () => deploymentsApi.getWhatsAppLinked(id!),
    enabled: !!id && enabled,
    refetchInterval: 15_000,
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: ['templates'],
    queryFn: () => templatesApi.list(),
    staleTime: Infinity,
  });
}
