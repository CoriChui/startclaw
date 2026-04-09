import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Loader2,
  LogOut,
  Globe,
  Zap,
  Shield,
  Puzzle,
  Server,
  Star,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';
import { useDeployments, useCreateCheckoutSession } from '@/lib/hooks/use-deployments';
import { CONVERSION_LABELS, GA4_ID } from '@/lib/tracking';
import { sharedBotApi } from '@/lib/api-client';

const PRO_PRICE_ID = import.meta.env.VITE_STRIPE_PRO_PRICE_ID ?? '';

export default function ActivatePage() {
  const navigate = useNavigate();
  const { user, isLoading: isAuthLoading, isAuthenticated, logout } = useAuth();
  const { data: deployments, isLoading: isDeploymentsLoading } = useDeployments();
  const checkoutMutation = useCreateCheckoutSession();
  const [isRedirecting, setIsRedirecting] = useState(false);

  // Guard: if user already paid for a shared subscription, don't show them the paywall again.
  // This prevents the "I already paid, why am I being charged again?" bug where users who
  // returned to /activate (via back button, old tab, bookmark) were prompted to pay a second time.
  const { data: sharedBotUsage, isLoading: isSharedBotUsageLoading } = useQuery({
    queryKey: ['shared-bot-usage'],
    queryFn: () => sharedBotApi.getUsage(),
    enabled: isAuthenticated,
  });
  const hasActiveSharedSubscription =
    sharedBotUsage?.subscription != null && sharedBotUsage.subscription.status === 'active';

  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      navigate('/login', { replace: true });
    }
  }, [isAuthLoading, isAuthenticated, navigate]);

  const activeBots = deployments?.filter((d) => d.status !== 'PENDING_PAYMENT') ?? [];
  useEffect(() => {
    if (!isDeploymentsLoading && activeBots.length > 0) {
      navigate('/dashboard', { replace: true });
    }
  }, [isDeploymentsLoading, activeBots.length, navigate]);

  // Already paid → dashboard will show the pairing screen instead
  useEffect(() => {
    if (!isSharedBotUsageLoading && hasActiveSharedSubscription) {
      navigate('/dashboard', { replace: true });
    }
  }, [isSharedBotUsageLoading, hasActiveSharedSubscription, navigate]);

  async function handleActivate() {
    setIsRedirecting(true);
    gtag('event', 'pool_activate_click', { send_to: GA4_ID });
    fbq('track', 'InitiateCheckout', {
      currency: 'USD',
      value: 5.0,
      content_name: 'Shared Bot',
      content_type: 'product',
      num_items: 1,
    });
    gtag('event', 'conversion', {
      send_to: CONVERSION_LABELS.BEGIN_CHECKOUT,
      value: 5.0,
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

  if (
    isAuthLoading ||
    isDeploymentsLoading ||
    isSharedBotUsageLoading ||
    hasActiveSharedSubscription
  ) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const firstName = user?.name?.split(' ')[0];

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      {/* Header */}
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
          {/* Welcome */}
          <div className="mb-8 text-center">
            <h1 className="text-[26px] sm:text-[32px] font-display font-bold tracking-tight leading-tight text-foreground">
              {firstName ? `Welcome, ${firstName}` : 'Your AI assistant awaits'}
            </h1>
            <p className="text-[15px] text-muted-foreground mt-2 leading-relaxed">
              Get OpenClaw live in Telegram — no setup, no servers, no API keys.
            </p>
          </div>

          {/* Card */}
          <div className="rounded-xl border border-border bg-card shadow-lg overflow-hidden">
            <div className="h-[3px] bg-gradient-to-r from-primary to-primary/60" />

            <div className="p-6 sm:p-8">
              {/* Headline */}
              <div className="mb-6">
                <h2 className="text-lg font-display font-semibold tracking-tight text-foreground">
                  Activate your assistant in one click
                </h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Everything is hosted, configured, and ready to go.
                </p>
              </div>

              {/* Features */}
              <div className="space-y-3.5 mb-7">
                {[
                  {
                    icon: Zap,
                    text: 'Launch in Telegram instantly — no API keys, no setup',
                  },
                  {
                    icon: Shield,
                    text: '90% lower API usage with our compaction engine',
                  },
                  {
                    icon: Globe,
                    text: 'Works across real browser flows, even on difficult sites',
                  },
                  {
                    icon: Puzzle,
                    text: '1,000+ integrations: Google, Notion, Salesforce, and more',
                  },
                  {
                    icon: Server,
                    text: 'Hosted, managed, and ready to work',
                  },
                ].map((feature) => (
                  <div key={feature.text} className="flex items-start gap-3">
                    <feature.icon className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                    <span className="text-[13.5px] text-muted-foreground leading-snug">
                      {feature.text}
                    </span>
                  </div>
                ))}
              </div>

              {/* Trust review */}
              {(() => {
                const reviews = [
                  {
                    name: 'Bryan M.',
                    role: 'Marketing',
                    stars: 5,
                    text: 'Connected Gmail and set up a daily digest in 2 minutes. Browser tasks work everywhere.',
                  },
                  {
                    name: 'Sarah K.',
                    role: 'Founder',
                    stars: 5,
                    text: 'Replaced 3 separate tools. The app integrations alone are worth it.',
                  },
                  {
                    name: 'Alex R.',
                    role: 'Developer',
                    stars: 4.5,
                    text: 'Finally a bot that actually browses the web properly. Even handles login flows.',
                  },
                  {
                    name: 'David L.',
                    role: 'Operations',
                    stars: 5,
                    text: 'Set up automated reports in minutes. Saves me 2 hours every morning.',
                  },
                ];
                const r = reviews[Math.floor(Math.random() * reviews.length)];
                const fullStars = Math.floor(r.stars);
                const hasHalf = r.stars % 1 !== 0;
                return (
                  <div className="mb-6 rounded-lg bg-muted/50 border border-border px-4 py-3 space-y-2">
                    <div className="flex items-center gap-0.5">
                      {Array.from({ length: fullStars }).map((_, i) => (
                        <Star key={i} className="h-3 w-3 fill-yellow-400 text-yellow-400" />
                      ))}
                      {hasHalf && (
                        <span className="relative inline-block h-3 w-3">
                          <Star className="absolute inset-0 h-3 w-3 text-yellow-400/30" />
                          <span className="absolute inset-0 overflow-hidden w-[50%]">
                            <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />
                          </span>
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-muted-foreground leading-snug">
                      &ldquo;{r.text}&rdquo;
                    </p>
                    <p className="text-[10px] text-muted-foreground/50">
                      {r.name}, {r.role}
                    </p>
                  </div>
                );
              })()}

              {/* CTA */}
              <Button
                size="lg"
                className="w-full h-12 text-[15px] font-semibold bg-primary hover:bg-primary/90 shadow-md shadow-[0_0_8px_hsl(var(--primary)/0.3)]"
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
                    Launch my assistant &mdash; $15/month
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Advanced setup */}
          <Button
            variant="secondary"
            size="lg"
            className="w-full h-12 text-[14px] font-medium mt-4"
            onClick={() => navigate('/onboard?advanced')}
          >
            Or use advanced setup with your own bot token
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
