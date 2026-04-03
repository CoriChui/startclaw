import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, CreditCard, RotateCcw, Loader2, Smartphone, Trash2 } from 'lucide-react';
import { DeploymentStatus, Platform } from '@startclaw/shared';
import { GA4_ID } from '@/lib/tracking';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import {
  useDeployments,
  useRestartDeployment,
  useCreateCheckoutSession,
  useWhatsAppLinked,
} from '@/lib/hooks/use-deployments';
import { useAuth } from '@/lib/auth-context';
import { deploymentsApi } from '@/lib/api-client';
import { StatusBadge } from '@/components/dashboard/bot-detail/status-badge';
import { PlatformBadge } from '@/components/dashboard/bot-detail/platform-badge';
import { ConversationStatsSection } from '@/components/dashboard/bot-detail/conversation-stats';
import { UsageSection } from '@/components/dashboard/bot-detail/usage-section';
import { ActivitySection } from '@/components/dashboard/bot-detail/activity-section';
import { SettingsTab } from '@/components/dashboard/bot-detail/settings-tab';
import { SkillsTab } from '@/components/dashboard/bot-detail/skills-tab';
import { HistoryTab } from '@/components/dashboard/bot-detail/history-tab';
import { CronJobsSection } from '@/components/dashboard/cron-jobs-section';
import { OnboardingTips } from '@/components/dashboard/bot-detail/onboarding-tips';

export default function BotDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: deployments, isLoading } = useDeployments();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const { mutate: restart, isPending: isRestarting } = useRestartDeployment();
  const checkoutMutation = useCreateCheckoutSession();
  const [whatsappDialogOpen, setWhatsappDialogOpen] = useState(false);
  const [whatsappLinking, setWhatsappLinking] = useState(false);
  const wasDialogOpen = useRef(false);
  const [isRemoving, setIsRemoving] = useState(false);

  const deployment = deployments?.find((d) => d.id === id);

  useEffect(() => {
    if (id) {
      gtag('event', 'bot_detail_view', { send_to: GA4_ID, deployment_id: id });
    }
  }, [id]);

  const isWhatsApp = deployment?.platform === Platform.WHATSAPP;
  const isRunning = deployment?.status === DeploymentStatus.RUNNING;

  const { data: whatsAppLinked } = useWhatsAppLinked(id, isWhatsApp && isRunning);

  // After the QR dialog auto-closes on successful link, show "pending" for 30s
  useEffect(() => {
    if (whatsappDialogOpen) {
      wasDialogOpen.current = true;
      return;
    }
    if (!wasDialogOpen.current) return;
    wasDialogOpen.current = false;
    setWhatsappLinking(true);
    const timer = setTimeout(() => setWhatsappLinking(false), 30_000);
    return () => clearTimeout(timer);
  }, [whatsappDialogOpen]);

  if (isLoading) {
    return (
      <>
        <DashboardHeader title="Bot Details" />
        <div className="p-4 sm:p-6 max-w-4xl">
          <div className="flex items-center gap-1 text-sm text-muted-foreground mb-8">
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Bots</span>
          </div>
          <div className="space-y-6">
            <div className="h-8 w-48 rounded-md bg-muted animate-pulse" />
            <div className="flex gap-2">
              <div className="h-5 w-20 rounded-md bg-muted animate-pulse" />
              <div className="h-5 w-16 rounded-md bg-muted animate-pulse" />
            </div>
            <div className="h-9 w-full rounded-lg bg-muted animate-pulse" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-[72px] rounded-xl bg-muted animate-pulse" />
              ))}
            </div>
            <div className="h-[200px] rounded-xl bg-muted animate-pulse" />
          </div>
        </div>
      </>
    );
  }

  if (!deployment) {
    return (
      <>
        <DashboardHeader title="Bot Details" />
        <div className="p-4 sm:p-6 max-w-4xl">
          <Link
            to="/dashboard"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-8"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Bots
          </Link>
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="rounded-full bg-muted p-3 mb-4">
              <ArrowLeft className="h-5 w-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground mb-1">Bot not found</p>
            <p className="text-sm text-muted-foreground">
              This bot may have been removed or you don't have access.
            </p>
          </div>
        </div>
      </>
    );
  }

  const subscriptions = user?.subscriptions ?? [];
  const subscription = subscriptions.find((s) => s.deploymentId === deployment.id);
  const isPendingPayment = deployment.status === DeploymentStatus.PENDING_PAYMENT;
  const canRestart =
    deployment.status === DeploymentStatus.RUNNING ||
    deployment.status === DeploymentStatus.STOPPED ||
    deployment.status === DeploymentStatus.FAILED;
  const canLinkWhatsApp = isWhatsApp && isRunning;

  const handleRestart = () => {
    restart(deployment.id);
  };

  const handleCompletePayment = async () => {
    const priceId = import.meta.env.VITE_STRIPE_PRO_PRICE_ID ?? '';
    const result = await checkoutMutation.mutateAsync({
      priceId,
      deploymentId: deployment.id,
    });
    window.location.href = result.url;
  };

  const handleRemove = async () => {
    if (!confirm(`Remove "${deployment.botName}"? This will stop the bot and delete all data.`))
      return;
    setIsRemoving(true);
    try {
      await deploymentsApi.cancelPending(deployment.id);
      navigate('/dashboard', { replace: true });
    } catch {
      setIsRemoving(false);
    }
  };

  return (
    <>
      <DashboardHeader title={deployment.botName} />
      <div className="p-4 sm:p-6 max-w-4xl">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-6"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Bots
        </Link>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-8">
          <div className="space-y-2">
            <h1 className="text-2xl font-display font-bold tracking-tight">{deployment.botName}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <PlatformBadge platform={deployment.platform} />
              <StatusBadge status={deployment.status} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {isPendingPayment && user?.role !== 'ADMIN' && (
              <Button
                size="sm"
                disabled={checkoutMutation.isPending}
                onClick={handleCompletePayment}
              >
                {checkoutMutation.isPending ? (
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                ) : (
                  <CreditCard className="h-4 w-4 mr-1.5" />
                )}
                Complete Payment
              </Button>
            )}
            {canLinkWhatsApp && (
              <Button
                variant="outline"
                size="sm"
                disabled={whatsappLinking}
                onClick={() => setWhatsappDialogOpen(true)}
              >
                {whatsappLinking ? (
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                ) : (
                  <Smartphone className="h-4 w-4 mr-1.5" />
                )}
                {whatsappLinking
                  ? 'Linking...'
                  : whatsAppLinked?.linked
                    ? 'Re-link WhatsApp'
                    : 'Link WhatsApp'}
              </Button>
            )}
            {canRestart && (
              <Button variant="outline" size="sm" disabled={isRestarting} onClick={handleRestart}>
                {isRestarting ? (
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4 mr-1.5" />
                )}
                Restart
              </Button>
            )}
            {isAdmin && (
              <Button
                variant="outline"
                size="sm"
                disabled={isRemoving}
                onClick={handleRemove}
                className="text-destructive hover:text-destructive"
              >
                {isRemoving ? (
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4 mr-1.5" />
                )}
                Remove
              </Button>
            )}
          </div>
        </div>

        <OnboardingTips />

        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview" className="font-display font-medium">
              Overview
            </TabsTrigger>
            <TabsTrigger value="settings" className="font-display font-medium">
              Settings
            </TabsTrigger>
            <TabsTrigger value="skills" className="font-display font-medium">
              Skills
            </TabsTrigger>
            <TabsTrigger value="history" className="font-display font-medium">
              Sessions
            </TabsTrigger>
            <TabsTrigger value="scheduled-tasks" className="font-display font-medium">
              Tasks
            </TabsTrigger>
            <TabsTrigger value="activity" className="font-display font-medium">
              Activity
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="mt-6 space-y-6">
            <ConversationStatsSection deploymentId={deployment.id} />
            <UsageSection deploymentId={deployment.id} subscription={subscription} />
          </TabsContent>

          <TabsContent value="settings" forceMount className="mt-6 data-[state=inactive]:hidden">
            <SettingsTab deployment={deployment} />
          </TabsContent>

          <TabsContent value="skills" className="mt-6">
            <SkillsTab deployment={deployment} />
          </TabsContent>

          <TabsContent value="history" className="mt-6">
            <HistoryTab deploymentId={deployment.id} />
          </TabsContent>

          <TabsContent value="scheduled-tasks" className="mt-6">
            <CronJobsSection deploymentId={deployment.id} collapsible={false} />
          </TabsContent>

          <TabsContent value="activity" className="mt-6">
            <ActivitySection deploymentId={deployment.id} />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
