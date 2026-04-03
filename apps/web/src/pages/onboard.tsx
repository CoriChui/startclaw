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
  const { user, isLoading: isAuthLoading, isAuthenticated, logout, isAdmin } = useAuth();
  const { showOnboarding, isLoading } = useOnboarding();
  const checkoutMutation = useCreateCheckoutSession();

  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      navigate('/login', { replace: true });
    }
  }, [isAuthLoading, isAuthenticated, navigate]);

  // Allow access via "Advanced setup" link even if user has a pending pool bot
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
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between px-6 h-14 shrink-0">
        <span className="text-[15px] font-display font-semibold tracking-tight">StartClaw</span>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground/60 hover:text-foreground text-[13px]"
          onClick={logout}
        >
          <LogOut className="mr-1.5 h-3.5 w-3.5" />
          Sign out
        </Button>
      </header>

      {/* Main */}
      <div className="flex-1 flex items-start sm:items-center justify-center px-4 pb-12 pt-8 sm:pt-0">
        <div className="w-full max-w-[480px]">
          {/* Back to quick setup */}
          <button
            onClick={() => navigate('/dashboard')}
            className="flex items-center text-sm text-muted-foreground hover:text-foreground mb-4 transition-colors"
          >
            <ArrowLeft className="mr-1 h-3.5 w-3.5" />
            Back to quick setup
          </button>

          {/* Welcome */}
          <div className="mb-8">
            <h1 className="text-[24px] sm:text-[28px] font-display font-semibold tracking-tight leading-tight">
              {user?.name ? `Hey, ${user.name.split(' ')[0]}` : 'Deploy your first bot'}
            </h1>
            <p className="text-[14px] text-muted-foreground mt-2 leading-relaxed">
              {isAdmin
                ? 'Configure your bot below. It will deploy immediately.'
                : 'Three steps to a live AI bot. Payment at the end.'}
            </p>
          </div>

          {/* Try playground */}
          <Link
            to="/playground"
            className="flex items-center justify-between mb-6 px-4 py-3.5 rounded-xl border border-primary/30 bg-primary/[0.05] hover:bg-primary/[0.08] hover:border-primary/40 shadow-[0_0_20px_-5px_rgba(99,102,241,0.2)] transition-all duration-150 group"
          >
            <div className="flex items-center gap-3">
              <div className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-[14px] font-medium text-foreground/90">Try now in the web</span>
            </div>
            <ArrowRight className="h-4 w-4 text-primary/60 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
          </Link>

          {/* Form */}
          <div className="rounded-xl border border-border/50 bg-card p-6">
            <DeployForm mode="onboarding" onOnboardingSubmit={handleSubmit} />
          </div>
        </div>
      </div>
    </div>
  );
}
