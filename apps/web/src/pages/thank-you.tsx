import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { trackCheckoutReturn } from '@/lib/tracking';

const REDIRECT_SECONDS = 5;

export default function ThankYouPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [countdown, setCountdown] = useState(REDIRECT_SECONDS);

  const checkout = searchParams.get('checkout');
  const isTopup = checkout === 'topup_success';
  const isSubscription = checkout === 'success';

  // Fire conversion tracking on mount
  useEffect(() => {
    trackCheckoutReturn();
  }, []);

  const goToDashboard = useCallback(() => {
    const target = isSubscription ? '/dashboard?checkout=success' : '/dashboard';
    navigate(target, { replace: true });
  }, [isSubscription, navigate]);

  // Countdown + auto-redirect
  useEffect(() => {
    if (countdown <= 0) {
      goToDashboard();
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown, goToDashboard]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="mx-auto max-w-md text-center space-y-6">
        <div className="flex justify-center">
          <CheckCircle2 className="h-16 w-16 text-green-500" strokeWidth={1.5} />
        </div>

        <h1 className="text-3xl font-bold tracking-tight">
          {isTopup ? 'Top-up Successful!' : 'Welcome to StartClaw!'}
        </h1>

        <p className="text-muted-foreground text-lg">
          {isTopup
            ? 'Your credits have been added to your account.'
            : 'Your subscription is active. Your AI assistant is ready to go.'}
        </p>

        <Button size="lg" className="gap-2" onClick={goToDashboard}>
          Go to Dashboard
          <ArrowRight className="h-4 w-4" />
        </Button>

        <p className="text-sm text-muted-foreground">Redirecting in {countdown}s...</p>
      </div>
    </div>
  );
}
