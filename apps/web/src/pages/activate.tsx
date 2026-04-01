import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2, LogOut, Rocket, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';
import { useDeployments, useCreateCheckoutSession } from '@/lib/hooks/use-deployments';
import { CONVERSION_LABELS, GA4_ID } from '@/lib/tracking';

const PRO_PRICE_ID = import.meta.env.VITE_STRIPE_PRO_PRICE_ID ?? '';

export default function ActivatePage() {
  const navigate = useNavigate();
  const { user, isLoading: isAuthLoading, isAuthenticated, logout } = useAuth();
  const { data: deployments, isLoading: isDeploymentsLoading } = useDeployments();
  const checkoutMutation = useCreateCheckoutSession();
  const [isRedirecting, setIsRedirecting] = useState(false);

  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      navigate('/login', { replace: true });
    }
  }, [isAuthLoading, isAuthenticated, navigate]);

  // If user already has active bots, go to dashboard
  const activeBots = deployments?.filter((d) => d.status !== 'PENDING_PAYMENT') ?? [];
  useEffect(() => {
    if (!isDeploymentsLoading && activeBots.length > 0) {
      navigate('/dashboard', { replace: true });
    }
  }, [isDeploymentsLoading, activeBots.length, navigate]);

  async function handleActivate() {
    setIsRedirecting(true);
    gtag('event', 'pool_activate_click', { send_to: GA4_ID });
    fbq('track', 'InitiateCheckout', {
      currency: 'USD',
      value: 15.0,
      content_name: 'Pool Bot',
      content_type: 'product',
      num_items: 1,
    });
    gtag('event', 'conversion', {
      send_to: CONVERSION_LABELS.BEGIN_CHECKOUT,
      value: 15.0,
      currency: 'USD',
    });
    try {
      const result = await checkoutMutation.mutateAsync({
        priceId: PRO_PRICE_ID,
        type: 'shared',
      });
      window.location.href = result.url;
    } catch {
      setIsRedirecting(false);
    }
  }

  if (isAuthLoading || isDeploymentsLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
      </div>
    );
  }

  const firstName = user?.name?.split(' ')[0];

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between px-6 h-14 shrink-0">
        <span className="text-[15px] font-semibold tracking-tight">StartClaw</span>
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
          {/* Welcome */}
          <div className="mb-8">
            <h1 className="text-[24px] sm:text-[28px] font-semibold tracking-tight leading-tight">
              {firstName ? `Welcome, ${firstName}` : 'Activate your AI bot'}
            </h1>
            <p className="text-[14px] text-muted-foreground mt-2 leading-relaxed">
              Get your personal AI assistant on Telegram in under 60 seconds
            </p>
          </div>

          {/* Activation card */}
          <div className="rounded-2xl border border-border/60 bg-card shadow-sm overflow-hidden">
            <div className="h-1 bg-gradient-to-r from-primary/80 via-primary to-primary/80" />

            <div className="p-6 sm:p-8">
              <div className="flex items-start gap-4 mb-6">
                <div className="flex items-center justify-center h-12 w-12 rounded-xl bg-primary/10 shrink-0">
                  <Rocket className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">Quick setup</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    One click &mdash; we handle everything
                  </p>
                </div>
              </div>

              <div className="space-y-3 mb-8">
                {[
                  'Personal AI assistant powered by Claude',
                  'Web browsing, file analysis, image generation',
                  'App integrations (Gmail, Google Drive, Slack, etc.)',
                  'Works instantly — no setup required',
                ].map((feature) => (
                  <div key={feature} className="flex items-center gap-3">
                    <Sparkles className="h-4 w-4 text-primary/70 shrink-0" />
                    <span className="text-sm text-muted-foreground">{feature}</span>
                  </div>
                ))}
              </div>

              <Button
                size="lg"
                className="w-full h-12 text-[15px] font-medium"
                disabled={isRedirecting}
                onClick={() => void handleActivate()}
              >
                {isRedirecting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Redirecting to checkout...
                  </>
                ) : (
                  <>
                    Activate &mdash; $15/mo
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Advanced setup link */}
          <div className="text-center mt-6">
            <button
              type="button"
              className="text-sm text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-1.5"
              onClick={() => navigate('/onboard?advanced')}
            >
              Have your own bot token?
              <span className="underline underline-offset-2">Advanced setup</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
