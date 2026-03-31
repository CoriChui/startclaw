import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Rocket,
  Sparkles,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { poolApi } from '@/lib/api-client';
import { useCreateCheckoutSession } from '@/lib/hooks/use-deployments';
import { useAuth } from '@/lib/auth-context';
import { CONVERSION_LABELS, GA4_ID } from '@/lib/tracking';
import { TelegramIcon } from '@/components/icons/platform-icons';

const PRO_PRICE_ID = import.meta.env.VITE_STRIPE_PRO_PRICE_ID ?? '';

interface PoolActivationProps {
  onAdvancedSetup: () => void;
}

/** Activation screen shown to new users with no bots. */
export function PoolActivation({ onAdvancedSetup }: PoolActivationProps) {
  const { user } = useAuth();
  const checkoutMutation = useCreateCheckoutSession();
  const [isRedirecting, setIsRedirecting] = useState(false);

  async function handleActivate() {
    setIsRedirecting(true);

    gtag('event', 'pool_activate_click', { send_to: GA4_ID });
    fbq('track', 'InitiateCheckout', {
      currency: 'USD',
      value: 9.0,
      content_name: 'Pool Bot',
      content_type: 'product',
      num_items: 1,
    });
    gtag('event', 'conversion', {
      send_to: CONVERSION_LABELS.BEGIN_CHECKOUT,
      value: 9.0,
      currency: 'USD',
    });

    try {
      const result = await checkoutMutation.mutateAsync({
        priceId: PRO_PRICE_ID,
        type: 'pool',
      });
      window.location.href = result.url;
    } catch {
      setIsRedirecting(false);
    }
  }

  const firstName = user?.name?.split(' ')[0];

  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 sm:py-20">
      <div className="w-full max-w-md">
        {/* Greeting */}
        <div className="text-center mb-8">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {firstName ? `Welcome, ${firstName}` : 'Welcome to StartClaw'}
          </h1>
          <p className="text-muted-foreground mt-2 text-[15px]">
            Get your personal AI assistant on Telegram
          </p>
        </div>

        {/* Main activation card */}
        <div className="rounded-2xl border border-border/60 bg-card shadow-sm overflow-hidden">
          {/* Header accent */}
          <div className="h-1 bg-gradient-to-r from-primary/80 via-primary to-primary/80" />

          <div className="p-6 sm:p-8">
            {/* Icon + headline */}
            <div className="flex items-start gap-4 mb-6">
              <div className="flex items-center justify-center h-12 w-12 rounded-xl bg-primary/10 shrink-0">
                <Rocket className="h-6 w-6 text-primary" />
              </div>
              <div>
                <h2 className="text-lg font-semibold tracking-tight">Activate your AI bot</h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Live on Telegram in under 60 seconds
                </p>
              </div>
            </div>

            {/* Features */}
            <div className="space-y-3 mb-8">
              {[
                'Personal AI assistant powered by Claude',
                'Web browsing, file analysis, and more',
                'Works instantly \u2014 no setup required',
              ].map((feature) => (
                <div key={feature} className="flex items-center gap-3">
                  <Sparkles className="h-4 w-4 text-primary/70 shrink-0" />
                  <span className="text-sm text-muted-foreground">{feature}</span>
                </div>
              ))}
            </div>

            {/* CTA button */}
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
            onClick={onAdvancedSetup}
          >
            Have your own bot token?
            <span className="underline underline-offset-2">Advanced setup</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Success screen shown after returning from Stripe checkout with a pool bot. */
export function PoolCheckoutSuccess() {
  const { data: poolBot, isLoading } = useQuery({
    queryKey: ['pool-bot'],
    queryFn: () => poolApi.getMyBot(),
    refetchInterval: (query) => {
      // Keep polling until we get the bot data (provisioning may take a moment)
      return query.state.data ? false : 3_000;
    },
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center px-4 py-12 sm:py-20">
        <div className="w-full max-w-md text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-4" />
          <p className="text-sm text-muted-foreground">Setting up your bot...</p>
        </div>
      </div>
    );
  }

  if (!poolBot) {
    return (
      <div className="flex flex-col items-center justify-center px-4 py-12 sm:py-20">
        <div className="w-full max-w-md text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-4" />
          <p className="text-muted-foreground text-sm">Preparing your bot...</p>
          <p className="text-xs text-muted-foreground/60 mt-2">This usually takes a few seconds</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 sm:py-20">
      <div className="w-full max-w-md">
        {/* Success header */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center h-16 w-16 rounded-full bg-emerald-500/10 mx-auto mb-4">
            <CheckCircle2 className="h-8 w-8 text-emerald-500" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Payment successful!</h1>
          <p className="text-muted-foreground mt-2 text-[15px]">
            Your bot is ready. Open Telegram to start chatting.
          </p>
        </div>

        {/* Deep link card */}
        <div className="rounded-2xl border border-border/60 bg-card shadow-sm overflow-hidden">
          <div className="h-1 bg-gradient-to-r from-emerald-500/80 via-emerald-500 to-emerald-500/80" />

          <div className="p-6 sm:p-8">
            {/* Bot info */}
            <div className="flex items-center gap-3 mb-6 p-3 rounded-xl bg-muted/50">
              <div className="flex items-center justify-center h-10 w-10 rounded-lg bg-[#26A5E4]/10 shrink-0">
                <TelegramIcon className="h-5 w-5 text-[#26A5E4]" />
              </div>
              <div>
                <p className="text-sm font-medium">@{poolBot.username}</p>
                <p className="text-xs text-muted-foreground">Your personal AI bot</p>
              </div>
            </div>

            {/* Open button */}
            <a
              href={poolBot.deepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full h-12 rounded-md bg-[#26A5E4] hover:bg-[#26A5E4]/90 text-white text-[15px] font-medium transition-colors"
            >
              Open in Telegram
              <ExternalLink className="h-4 w-4" />
            </a>

            {/* Timer hint */}
            <div className="flex items-center justify-center gap-1.5 mt-4 text-xs text-muted-foreground/70">
              <Clock className="h-3.5 w-3.5" />
              <span>Link expires in 10 minutes</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
