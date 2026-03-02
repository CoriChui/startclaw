import { useState, useEffect, useRef } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, CreditCard, RotateCcw, Loader2, Smartphone, Trash2 } from 'lucide-react';
import { DeploymentStatus, Platform } from '@startclaw/shared';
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
import { CronJobsSection } from '@/components/dashboard/cron-jobs-section';
import { WhatsAppQrDialog } from '@/components/dashboard/bot-detail/whatsapp-qr-dialog';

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
      gtag('event', 'bot_detail_view', { deployment_id: id });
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
        <div className="flex justify-center items-center py-24">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </>
    );
  }

  if (!deployment) {
    return (
      <>
        <DashboardHeader title="Bot Details" />
        <div className="p-4 sm:p-6">
          <Link
            to="/dashboard"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Bots
          </Link>
          <p className="text-center text-muted-foreground py-12">Bot not found.</p>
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
        {/* Back link */}
        <Link
          to="/dashboard"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Bots
        </Link>

        {/* Header: name + badges + restart */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-8">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight truncate max-w-[200px] sm:max-w-none">
              {deployment.botName}
            </h1>
            <PlatformBadge platform={deployment.platform} />
            <StatusBadge status={deployment.status} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isPendingPayment && user?.role !== 'ADMIN' && (
              <Button
                size="sm"
                disabled={checkoutMutation.isPending}
                onClick={handleCompletePayment}
              >
                {checkoutMutation.isPending ? (
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <CreditCard className="h-4 w-4 mr-1" />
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
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <Smartphone className="h-4 w-4 mr-1" />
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
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4 mr-1" />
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
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4 mr-1" />
                )}
                Remove
              </Button>
            )}
          </div>
        </div>

        {/* Onboarding tips for first-time users */}
        <OnboardingTips />

        {/* Tabs */}
        <Tabs defaultValue="overview">
          <TabsList className="w-full justify-start">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="skills">Skills</TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
            <TabsTrigger value="scheduled-tasks">Tasks</TabsTrigger>
            <TabsTrigger value="activity">Activity</TabsTrigger>
          </TabsList>

          {/* Overview */}
          <TabsContent value="overview" className="space-y-5 mt-6">
            <ConversationStatsSection deploymentId={deployment.id} />
            <UsageSection deploymentId={deployment.id} subscription={subscription} />
          </TabsContent>

          {/* Skills — forceMount to preserve state across tab switches */}
          <TabsContent value="skills" forceMount className="mt-6 data-[state=inactive]:hidden">
            <SkillsTab deployment={deployment} />
          </TabsContent>

          {/* Settings — forceMount to preserve form state across tab switches */}
          <TabsContent value="settings" forceMount className="mt-6 data-[state=inactive]:hidden">
            <SettingsTab deployment={deployment} />
          </TabsContent>

          {/* Scheduled Tasks */}
          <TabsContent value="scheduled-tasks" className="mt-6">
            <CronJobsSection deploymentId={deployment.id} collapsible={false} />
          </TabsContent>

          {/* Activity */}
          <TabsContent value="activity" className="mt-6">
            <ActivitySection deploymentId={deployment.id} />
          </TabsContent>
        </Tabs>
      </div>

      {isWhatsApp && isRunning && (
        <WhatsAppQrDialog
          deploymentId={deployment.id}
          open={whatsappDialogOpen}
          onOpenChange={setWhatsappDialogOpen}
        />
      )}
    </>
  );
}
