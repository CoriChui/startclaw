import { useEffect, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GA4_ID } from '@/lib/tracking';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { DeployDialog } from '@/components/dashboard/deploy-dialog';
import DeploymentList from '@/components/dashboard/deployment-list';
import { SharedBotActivation } from '@/components/dashboard/shared-bot-activation';
import { useDeployments, DEPLOYMENTS_KEY } from '@/lib/hooks/use-deployments';
import { useAuth } from '@/lib/auth-context';
import { sharedBotApi } from '@/lib/api-client';

export default function BotsPage() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { data: deployments, isLoading: isDeploymentsLoading } = useDeployments();

  // Check shared bot pairing status
  const { data: sharedBotStatus, isLoading: isSharedBotLoading } = useQuery({
    queryKey: ['shared-bot-link'],
    queryFn: () => sharedBotApi.getMyLink(),
  });

  // Track whether we came back from a successful checkout
  const [checkoutReturned, setCheckoutReturned] = useState(false);

  useEffect(() => {
    const checkout = searchParams.get('checkout');

    if (checkout === 'success' || checkout === 'topup_success') {
      if (checkout === 'success') {
        void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
        setCheckoutReturned(true);
      }

      searchParams.delete('checkout');
      searchParams.delete('session_id');
      searchParams.delete('amount');
      setSearchParams(searchParams, { replace: true });
    }

    if (checkout === 'cancelled') {
      searchParams.delete('checkout');
      searchParams.delete('deploymentId');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, queryClient]);

  const isLoading = isDeploymentsLoading || isSharedBotLoading;
  const hasNoBots = !isLoading && (!deployments || deployments.length === 0);
  const hasPairing = sharedBotStatus?.paired === true;

  const dashboardViewFired = useRef(false);
  useEffect(() => {
    if (!dashboardViewFired.current) {
      dashboardViewFired.current = true;
      gtag('event', 'dashboard_view', { send_to: GA4_ID });
    }
  }, []);

  // New users with no bots and no pairing → activate page (wait for both queries)
  const showActivation =
    hasNoBots && !isSharedBotLoading && !hasPairing && !isAdmin && !checkoutReturned;

  useEffect(() => {
    if (showActivation) {
      navigate('/activate', { replace: true });
    }
  }, [showActivation, navigate]);

  // After checkout success, show shared bot pairing screen
  if (checkoutReturned && hasNoBots && !hasPairing) {
    return (
      <>
        <DashboardHeader title="Bots" />
        <SharedBotActivation />
      </>
    );
  }

  // Shared bot usage stats
  const { data: usage } = useQuery({
    queryKey: ['shared-bot-usage'],
    queryFn: () => sharedBotApi.getUsage(),
    enabled: hasPairing && hasNoBots,
    refetchInterval: 30_000,
  });

  // Paired user with no individual bots — show shared bot connected state
  if (hasPairing && hasNoBots) {
    return (
      <>
        <DashboardHeader title="Bots" />
        <div className="mx-auto max-w-md p-8 text-center space-y-6">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-500/10">
            <span className="text-2xl">🤖</span>
          </div>
          <h2 className="text-xl font-semibold">Your bot is active</h2>
          <p className="text-muted-foreground">Open Telegram and chat with your AI assistant.</p>

          {usage && usage.messageCount > 0 && (
            <div className="grid grid-cols-2 gap-3 text-left">
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Messages</p>
                <p className="text-lg font-semibold tabular-nums">
                  {usage.messageCount.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Est. cost</p>
                <p className="text-lg font-semibold tabular-nums">
                  ${usage.estimatedCostUsd.toFixed(2)}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Input tokens</p>
                <p className="text-lg font-semibold tabular-nums">
                  {usage.inputTokens.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Output tokens</p>
                <p className="text-lg font-semibold tabular-nums">
                  {usage.outputTokens.toLocaleString()}
                </p>
              </div>
            </div>
          )}

          <a
            href={`https://t.me/${sharedBotStatus?.chatId ? '' : ''}startclaw_p3v8_bot`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Open in Telegram
          </a>
        </div>
      </>
    );
  }

  // Normal dashboard with bot list
  return (
    <>
      <DashboardHeader title="Bots" />
      <div className="p-4 sm:p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight">Your bots</h1>
            {deployments && deployments.length > 0 && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[13px] font-medium tabular-nums text-muted-foreground">
                {deployments.length}
              </span>
            )}
          </div>
          <DeployDialog />
        </div>

        <DeploymentList />
      </div>
    </>
  );
}
