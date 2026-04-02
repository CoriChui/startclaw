import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DeploymentStatus } from '@startclaw/shared';
import {
  deploymentsApi,
  modelsApi,
  billingApi,
  usageApi,
  templatesApi,
  skillsApi,
} from '@/lib/api-client';
import type { PaymentMethodInfo } from '@startclaw/shared';
import type {
  UpdateDeploymentRequest,
  UsageHistoryItem,
  ConversationStats,
  WorkspaceFiles,
  CronJob,
  WhatsAppQrResponse,
  WhatsAppStatusResponse,
  WhatsAppLinkedResponse,
  SkillInfo,
  CatalogSkillResponse,
  ToolUsageStat,
  SessionTurnResponse,
} from '@startclaw/shared';

export const DEPLOYMENTS_KEY = ['deployments'] as const;
const MODELS_KEY = ['models'] as const;
const POLL_INTERVAL = 15_000;
const FAST_POLL_INTERVAL = 3_000;

export function useDeployments() {
  const query = useQuery({
    queryKey: DEPLOYMENTS_KEY,
    queryFn: () => deploymentsApi.list(),
    refetchInterval: (query) => {
      const hasTransient = query.state.data?.some(
        (d) =>
          d.status === DeploymentStatus.DEPLOYING || d.status === DeploymentStatus.PENDING_PAYMENT,
      );
      return hasTransient ? FAST_POLL_INTERVAL : POLL_INTERVAL;
    },
  });
  return query;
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
    mutationFn: ({ amount, deploymentId }: { amount: 5 | 10 | 20; deploymentId?: string }) =>
      billingApi.createTopupSession(amount, deploymentId),
  });
}

export function usePaymentMethods() {
  return useQuery<PaymentMethodInfo[]>({
    queryKey: ['payment-methods'],
    queryFn: () => billingApi.getPaymentMethods(),
    staleTime: 5 * 60 * 1000,
  });
}

export function useInstantTopup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ amount, deploymentId }: { amount: 5 | 10 | 20; deploymentId?: string }) =>
      billingApi.instantTopup(amount, deploymentId),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['usage', variables.deploymentId] });
      void queryClient.invalidateQueries({
        queryKey: ['usage-history', variables.deploymentId],
      });
      void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
    },
  });
}

export function useCreateCheckoutSession() {
  return useMutation({
    mutationFn: ({
      priceId,
      deploymentId,
      type,
    }: {
      priceId: string;
      deploymentId?: string;
      type?: 'pool' | 'standard' | 'shared';
    }) => billingApi.createCheckoutSession(priceId, deploymentId, type),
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

export function useSkills(deploymentId: string | undefined) {
  return useQuery<SkillInfo[]>({
    queryKey: ['skills', deploymentId],
    queryFn: () => deploymentsApi.listSkills(deploymentId!),
    enabled: !!deploymentId,
    refetchInterval: 30_000,
  });
}

export function useInstallSkill() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, source }: { id: string; source: string }) =>
      deploymentsApi.installSkill(id, source),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['skills', variables.id] });
    },
  });
}

export function useRemoveSkill() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      deploymentsApi.removeSkill(id, name),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['skills', variables.id] });
    },
  });
}

export function useSkillsCatalog() {
  return useQuery<CatalogSkillResponse[]>({
    queryKey: ['skills-catalog'],
    queryFn: () => skillsApi.getCatalog(),
    staleTime: 5 * 60 * 1000,
  });
}

export function useSessionHistory(deploymentId: string | undefined, limit = 50, offset = 0) {
  const query = useQuery<SessionTurnResponse[]>({
    queryKey: ['session-history', deploymentId, limit, offset],
    queryFn: () => deploymentsApi.getSessionHistory(deploymentId!, { limit, offset }),
    enabled: !!deploymentId,
    refetchInterval: (query) => {
      const hasInProgress = query.state.data?.some((t) => t.inProgress);
      return hasInProgress ? FAST_POLL_INTERVAL : POLL_INTERVAL;
    },
  });
  return query;
}

export function useToolStats(deploymentId: string | undefined) {
  return useQuery<ToolUsageStat[]>({
    queryKey: ['tool-stats', deploymentId],
    queryFn: () => deploymentsApi.getToolStats(deploymentId!),
    enabled: !!deploymentId,
    staleTime: 60_000,
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: ['templates'],
    queryFn: () => templatesApi.list(),
    staleTime: Infinity,
  });
}
