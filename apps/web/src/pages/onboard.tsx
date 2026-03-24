import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DeployForm } from '@/components/dashboard/deploy-form';
import { useAuth } from '@/lib/auth-context';
import { useOnboarding } from '@/lib/hooks/use-onboarding';
import { useCreateCheckoutSession, DEPLOYMENTS_KEY } from '@/lib/hooks/use-deployments';
import { deploymentsApi } from '@/lib/api-client';
import { CONVERSION_LABELS } from '@/lib/tracking';
import type { DeployFormValues } from '@/components/dashboard/deploy-form';
import { useQueryClient } from '@tanstack/react-query';

const PRO_PRICE_ID = import.meta.env.VITE_STRIPE_PRO_PRICE_ID ?? '';

export default function OnboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isLoading: isAuthLoading, isAuthenticated, logout, isAdmin } = useAuth();
  const { showOnboarding, isLoading } = useOnboarding();
  const checkoutMutation = useCreateCheckoutSession();

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      navigate('/login', { replace: true });
    }
  }, [isAuthLoading, isAuthenticated, navigate]);

  // Redirect to dashboard if already has bots (not a new user)
  useEffect(() => {
    if (!isLoading && !showOnboarding) {
      navigate('/dashboard', { replace: true });
    }
  }, [isLoading, showOnboarding, navigate]);

  async function handleSubmit(values: DeployFormValues) {
    const deployment = await deploymentsApi.register(values);

    if (isAdmin) {
      void queryClient.invalidateQueries({ queryKey: DEPLOYMENTS_KEY });
      navigate('/dashboard', { replace: true });
      return;
    }

    fbq('track', 'InitiateCheckout', {
      currency: 'USD',
      value: 49.0,
      content_name: 'Pro',
      content_type: 'product',
      num_items: 1,
    });
    gtag('event', 'conversion', {
      send_to: CONVERSION_LABELS.BEGIN_CHECKOUT,
      value: 5.0,
      currency: 'USD',
    });
    const result = await checkoutMutation.mutateAsync({
      priceId: PRO_PRICE_ID,
      deploymentId: deployment.id,
    });
    window.location.href = result.url;
  }

  if (isLoading || isAuthLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between px-6 py-4 shrink-0">
        <div className="text-lg font-semibold tracking-tight">StartClaw</div>
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={logout}>
          <LogOut className="mr-2 h-4 w-4" />
          Sign out
        </Button>
      </header>

      {/* Main content — centered */}
      <div className="flex-1 flex items-start sm:items-center justify-center px-4 pb-8 pt-4 sm:pt-0">
        <div className="w-full max-w-lg">
          {/* Welcome */}
          <div className="mb-8 text-center sm:text-left">
            <h1 className="text-2xl font-bold tracking-tight">
              {user?.name ? `Welcome, ${user.name.split(' ')[0]}` : 'Deploy Your First Bot'}
            </h1>
            <p className="text-muted-foreground mt-1.5">
              {isAdmin
                ? 'Configure your bot below. It will deploy immediately.'
                : "Set up your AI bot in 3 steps. You'll complete payment at the end."}
            </p>
          </div>

          {/* Form */}
          <div className="rounded-xl border bg-card p-6">
            <DeployForm mode="onboarding" onOnboardingSubmit={handleSubmit} />
          </div>
        </div>
      </div>
    </div>
  );
}
