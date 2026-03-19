import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CONVERSION_LABELS, GA4_ID } from '@/lib/tracking';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { DeployDialog } from '@/components/dashboard/deploy-dialog';
import DeploymentList from '@/components/dashboard/deployment-list';
import { OnboardingModal } from '@/components/dashboard/onboarding-modal';
import { useOnboarding } from '@/lib/hooks/use-onboarding';
import {
  useCreateCheckoutSession,
  useDeployments,
  DEPLOYMENTS_KEY,
} from '@/lib/hooks/use-deployments';
import { useAuth } from '@/lib/auth-context';
import { deploymentsApi } from '@/lib/api-client';
import type { DeployFormValues } from '@/components/dashboard/deploy-form';

const PRO_PRICE_ID = import.meta.env.VITE_STRIPE_PRO_PRICE_ID ?? '';

export default function BotsPage() {
  const { showOnboarding, isLoading } = useOnboarding();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  useEffect(() => {
    const checkout = searchParams.get('checkout');

    if (checkout === 'success' || checkout === 'topup_success') {
      // Conversion tracking already fired in main.tsx (trackCheckoutReturn) before auth guard.
      // Here we just clean up params and refetch data.
      if (checkout === 'success') {
        void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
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
  }, [searchParams, setSearchParams]);

  const dashboardViewFired = useRef(false);
  useEffect(() => {
    if (!dashboardViewFired.current) {
      dashboardViewFired.current = true;
      gtag('event', 'dashboard_view', { send_to: GA4_ID });
    }
  }, []);

  const { isAdmin } = useAuth();
  const checkoutMutation = useCreateCheckoutSession();
  const { data: deployments } = useDeployments();

  async function handleOnboardingSubmit(values: DeployFormValues) {
    // 1. Register deployment record (admin: deploys directly, normal: PENDING_PAYMENT)
    const deployment = await deploymentsApi.register(values);

    if (isAdmin) return; // Admin: bot is already deploying, no payment needed

    // 2. Redirect to Stripe checkout with deploymentId
    fbq('track', 'InitiateCheckout', {
      currency: 'USD',
      value: 49.0,
      content_name: 'Pro',
      content_type: 'product',
      num_items: 1,
    });
    gtag('event', 'begin_checkout', { send_to: GA4_ID, currency: 'USD', value: 49.0 });
    gtag('event', 'conversion', {
      send_to: CONVERSION_LABELS.BEGIN_CHECKOUT,
      value: 49.0,
      currency: 'USD',
    });
    const result = await checkoutMutation.mutateAsync({
      priceId: PRO_PRICE_ID,
      deploymentId: deployment.id,
    });
    window.location.href = result.url;
  }

  return (
    <>
      <DashboardHeader title="Bots" />
      <div className="p-4 sm:p-6">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">Bots</h1>
            {deployments && deployments.length > 0 && (
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-medium text-muted-foreground">
                {deployments.length}
              </span>
            )}
          </div>
          <DeployDialog />
        </div>

        <DeploymentList />
      </div>

      {!isLoading && showOnboarding && <OnboardingModal onSubmit={handleOnboardingSubmit} />}
    </>
  );
}
