import { useEffect, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { GA4_ID } from '@/lib/tracking';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { DeployDialog } from '@/components/dashboard/deploy-dialog';
import DeploymentList from '@/components/dashboard/deployment-list';
import { SharedBotActivation } from '@/components/dashboard/shared-bot-activation';
import { useDeployments, DEPLOYMENTS_KEY } from '@/lib/hooks/use-deployments';
import { useAuth } from '@/lib/auth-context';
import { deploymentsApi } from '@/lib/api-client';

export default function BotsPage() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { data: deployments, isLoading: isDeploymentsLoading } = useDeployments();

  // Track whether we came back from a successful pool checkout.
  // Only shown when checkout=success AND user has no deployments (pool flow).
  // Standard deploy flow always creates a deployment before checkout, so deployments.length > 0.
  const [poolCheckoutReturned, setPoolCheckoutReturned] = useState(false);

  useEffect(() => {
    const checkout = searchParams.get('checkout');

    if (checkout === 'success' || checkout === 'topup_success') {
      // Conversion tracking already fired in main.tsx (trackCheckoutReturn) before auth guard.
      // Here we just clean up params and refetch data.
      if (checkout === 'success') {
        void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
        setPoolCheckoutReturned(true);
      }

      searchParams.delete('checkout');
      searchParams.delete('session_id');
      searchParams.delete('amount');
      setSearchParams(searchParams, { replace: true });
    }

    if (checkout === 'cancelled') {
      const deploymentId = searchParams.get('deploymentId');
      if (deploymentId) {
        void deploymentsApi.cancelPending(deploymentId).catch(() => {});
      }
      searchParams.delete('checkout');
      searchParams.delete('deploymentId');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, queryClient]);

  // A user "has bots" only if they have active/running deployments (not PENDING_PAYMENT pool bots)
  const activeBots = deployments?.filter((d) => d.status !== 'PENDING_PAYMENT') ?? [];

  // Once the bot is claimed and running, dismiss pool success screen
  useEffect(() => {
    if (poolCheckoutReturned && !isDeploymentsLoading && activeBots.length > 0) {
      setPoolCheckoutReturned(false);
    }
  }, [poolCheckoutReturned, isDeploymentsLoading, activeBots.length]);

  const dashboardViewFired = useRef(false);
  useEffect(() => {
    if (!dashboardViewFired.current) {
      dashboardViewFired.current = true;
      gtag('event', 'dashboard_view', { send_to: GA4_ID });
    }
  }, []);
  const hasNoBots = !isDeploymentsLoading && activeBots.length === 0;
  const hasPendingPoolBot = deployments?.some((d) => d.status === 'PENDING_PAYMENT') ?? false;
  const showPoolSuccess = (poolCheckoutReturned || hasPendingPoolBot) && hasNoBots;
  const showActivation = hasNoBots && !isAdmin && !poolCheckoutReturned && !hasPendingPoolBot;

  // Redirect new users (no bots, no pending pool) to activation page
  // Must be before any conditional returns to satisfy React hooks rules
  useEffect(() => {
    if (showActivation) {
      navigate('/activate', { replace: true });
    }
  }, [showActivation, navigate]);

  // Pool checkout success screen
  if (showPoolSuccess) {
    return (
      <>
        <DashboardHeader title="Bots" />
        <SharedBotActivation />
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
