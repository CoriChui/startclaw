import { useEffect, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GA4_ID } from '@/lib/tracking';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { DeployDialog } from '@/components/dashboard/deploy-dialog';
import DeploymentList from '@/components/dashboard/deployment-list';
import { SharedBotActivation } from '@/components/dashboard/shared-bot-activation';
import { SharedBotDashboard } from '@/components/dashboard/shared-bot-dashboard';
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

  // Check shared bot subscription status — source of truth for whether user has paid
  const { data: sharedBotUsage, isLoading: isSharedBotUsageLoading } = useQuery({
    queryKey: ['shared-bot-usage'],
    queryFn: () => sharedBotApi.getUsage(),
  });

  useEffect(() => {
    const checkout = searchParams.get('checkout');

    if (checkout === 'success' || checkout === 'topup_success') {
      if (checkout === 'success') {
        void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
        void queryClient.invalidateQueries({ queryKey: ['shared-bot-usage'] });
        void queryClient.invalidateQueries({ queryKey: ['shared-bot-link'] });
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

  const isLoading = isDeploymentsLoading || isSharedBotLoading || isSharedBotUsageLoading;
  const hasNoBots = !isLoading && (!deployments || deployments.length === 0);
  const hasPairing = sharedBotStatus?.paired === true;
  // Source of truth: does the user have a paid shared-bot subscription?
  // Persisted in DB, so survives refresh/navigation (unlike the old `checkoutReturned` flag).
  const hasActiveSharedSubscription =
    sharedBotUsage?.subscription != null && sharedBotUsage.subscription.status === 'active';

  const dashboardViewFired = useRef(false);
  useEffect(() => {
    if (!dashboardViewFired.current) {
      dashboardViewFired.current = true;
      gtag('event', 'dashboard_view', { send_to: GA4_ID });
    }
  }, []);

  // Redirect to /activate only if the user has NOT paid yet.
  // If they have an active subscription, they should see the pairing screen (below), not the paywall.
  const showActivation =
    hasNoBots && !isLoading && !hasPairing && !hasActiveSharedSubscription && !isAdmin;

  useEffect(() => {
    if (showActivation) {
      navigate('/activate', { replace: true });
    }
  }, [showActivation, navigate]);

  // User paid but hasn't completed Telegram pairing yet → pairing screen.
  // Persists across refresh/navigation because we check the subscription in DB, not a React flag.
  if (hasActiveSharedSubscription && hasNoBots && !hasPairing) {
    return (
      <>
        <DashboardHeader title="Bots" />
        <SharedBotActivation />
      </>
    );
  }

  // Paired user with no individual bots — shared bot dashboard
  if (hasPairing && hasNoBots) {
    return (
      <>
        <DashboardHeader title="Dashboard" />
        <SharedBotDashboard botUsername="start_claw_one_bot" />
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
