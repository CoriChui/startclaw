import { useEffect, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Globe,
  Image,
  FileText,
  Mail,
  Clock,
  Brain,
  MessageSquare,
  ExternalLink,
} from 'lucide-react';
import { GA4_ID } from '@/lib/tracking';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { DeployDialog } from '@/components/dashboard/deploy-dialog';
import DeploymentList from '@/components/dashboard/deployment-list';
import { SharedBotActivation } from '@/components/dashboard/shared-bot-activation';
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

  // Shared bot usage stats
  const { data: usage } = useQuery({
    queryKey: ['shared-bot-usage'],
    queryFn: () => sharedBotApi.getUsage(),
    enabled: hasPairing && hasNoBots,
    refetchInterval: 30_000,
  });

  // Paired user with no individual bots — shared bot dashboard
  if (hasPairing && hasNoBots) {
    const features = [
      { icon: Globe, label: 'Web Browsing', desc: 'Search & extract any website' },
      { icon: Image, label: 'Image Generation', desc: 'Create images from text' },
      { icon: FileText, label: 'File Analysis', desc: 'Read PDF, XLSX, DOCX files' },
      { icon: Mail, label: 'App Integrations', desc: 'Gmail, Slack, Google Drive' },
      { icon: Clock, label: 'Scheduled Tasks', desc: 'Set reminders & cron jobs' },
      { icon: Brain, label: 'Long-term Memory', desc: 'Remembers your preferences' },
    ];

    return (
      <>
        <DashboardHeader title="Dashboard" />
        <div className="p-4 sm:p-6 space-y-6 max-w-3xl mx-auto">
          {/* Status + Telegram link */}
          <div className="flex items-center justify-between rounded-lg border bg-card p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-green-500/10">
                <div className="h-2.5 w-2.5 rounded-full bg-green-500" />
              </div>
              <div>
                <p className="font-medium">Your AI assistant is active</p>
                <p className="text-sm text-muted-foreground">Ready to chat in Telegram</p>
              </div>
            </div>
            <a
              href="https://t.me/startclaw_p3v8_bot"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              <ExternalLink className="h-4 w-4" />
              Open in Telegram
            </a>
          </div>

          {/* Usage stats */}
          {usage && usage.messageCount > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border bg-card p-3">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <MessageSquare className="h-3.5 w-3.5" />
                  <p className="text-xs">Messages</p>
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {usage.messageCount.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Est. cost</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  ${usage.estimatedCostUsd.toFixed(4)}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Input tokens</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {usage.inputTokens.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">Output tokens</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {usage.outputTokens.toLocaleString()}
                </p>
              </div>
            </div>
          )}

          {/* Features grid */}
          <div>
            <h2 className="text-sm font-medium text-muted-foreground mb-3">What your bot can do</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {features.map((f) => (
                <div key={f.label} className="flex items-start gap-3 rounded-lg border bg-card p-3">
                  <f.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <div>
                    <p className="text-sm font-medium">{f.label}</p>
                    <p className="text-xs text-muted-foreground">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quick tips */}
          <div className="rounded-lg border bg-card p-4 space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">Try saying</h2>
            <div className="flex flex-wrap gap-2">
              {[
                'Search the web for latest AI news',
                'Generate an image of a sunset',
                'Summarize this PDF',
                'Connect my Gmail',
                'Remind me at 5pm',
              ].map((tip) => (
                <span
                  key={tip}
                  className="rounded-full border bg-muted/50 px-3 py-1 text-xs text-muted-foreground"
                >
                  {tip}
                </span>
              ))}
            </div>
          </div>
        </div>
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
