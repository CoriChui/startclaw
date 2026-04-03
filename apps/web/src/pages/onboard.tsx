import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Loader2, ArrowRight, ArrowLeft } from 'lucide-react';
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
  const { isLoading: isAuthLoading, isAuthenticated, logout, isAdmin } = useAuth();
  const { showOnboarding, isLoading } = useOnboarding();
  const checkoutMutation = useCreateCheckoutSession();

  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      navigate('/login', { replace: true });
    }
  }, [isAuthLoading, isAuthenticated, navigate]);

  const isAdvancedSetup = new URLSearchParams(window.location.search).has('advanced');
  useEffect(() => {
    if (!isLoading && !showOnboarding && !isAdvancedSetup) {
      navigate('/dashboard', { replace: true });
    }
  }, [isLoading, showOnboarding, isAdvancedSetup, navigate]);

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
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      {/* Header — matches activate page */}
      <header className="flex items-center justify-between px-6 h-14 shrink-0 border-b border-border">
        <div className="flex items-center gap-2">
          <img src="/logo.png" alt="StartClaw" className="h-5 w-5" />
          <span className="text-[15px] font-display font-semibold tracking-tight">StartClaw</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground text-[13px]"
          onClick={logout}
        >
          <LogOut className="mr-1.5 h-3.5 w-3.5" />
          Sign out
        </Button>
      </header>

      {/* Main */}
      <div className="flex-1 flex items-start sm:items-center justify-center px-4 pb-12 pt-8 sm:pt-0">
        <div className="w-full max-w-[520px]">
          {/* Back link */}
          <button
            onClick={() => navigate('/activate')}
            className="flex items-center text-xs text-muted-foreground hover:text-foreground mb-6 transition-colors"
          >
            <ArrowLeft className="mr-1 h-3 w-3" />
            Back to one-click setup
          </button>

          {/* Try playground */}
          <Link
            to="/playground"
            className="flex items-center justify-between mb-6 px-4 py-3 rounded-xl border border-primary/20 bg-primary/5 hover:bg-primary/10 transition-colors group"
          >
            <div className="flex items-center gap-3">
              <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-[13px] font-medium text-foreground/80">
                Try the playground first
              </span>
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-primary/50 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
          </Link>

          {/* Form card — matches activate page card style */}
          <div className="rounded-xl border border-border bg-card shadow-lg overflow-hidden">
            <div className="h-[3px] bg-gradient-to-r from-primary to-primary/60" />
            <div className="p-6 sm:p-8">
              <DeployForm mode="onboarding" onOnboardingSubmit={handleSubmit} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
