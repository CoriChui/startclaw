import { useEffect, useRef, useState } from 'react';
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

  // Paired user with no individual bots — shared bot dashboard
  if (hasPairing && hasNoBots) {
    return (
      <>
        <DashboardHeader title="Dashboard" />
        <SharedBotDashboard botUsername="startclaw_p3v8_bot" />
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
