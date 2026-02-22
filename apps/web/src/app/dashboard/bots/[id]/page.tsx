'use client';

import { use, useState, useMemo } from 'react';
import Link from 'next/link';
import { ArrowLeft, RotateCcw, Loader2, Smartphone } from 'lucide-react';
import { DeploymentStatus, Platform } from '@startclaw/shared';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import {
  useDeployments,
  useRestartDeployment,
  useWhatsAppLinked,
} from '@/lib/hooks/use-deployments';
import { useAuth } from '@/lib/auth-context';
import { StatusBadge } from '@/components/dashboard/bot-detail/status-badge';
import { PlatformBadge } from '@/components/dashboard/bot-detail/platform-badge';
import { ConversationStatsSection } from '@/components/dashboard/bot-detail/conversation-stats';
import { UsageSection } from '@/components/dashboard/bot-detail/usage-section';
import { ActivitySection } from '@/components/dashboard/bot-detail/activity-section';
import { SubscriptionSection } from '@/components/dashboard/bot-detail/subscription-section';
import { SettingsTab } from '@/components/dashboard/bot-detail/settings-tab';
import { CronJobsSection } from '@/components/dashboard/cron-jobs-section';
import { WhatsAppQrDialog } from '@/components/dashboard/bot-detail/whatsapp-qr-dialog';

import { OnboardingTips } from '@/components/dashboard/bot-detail/onboarding-tips';

export default function BotDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: deployments, isLoading } = useDeployments();
  const { user } = useAuth();
  const { mutate: restart, isPending: isRestarting } = useRestartDeployment();
  const [whatsappDialogOpen, setWhatsappDialogOpen] = useState(false);

  const deployment = deployments?.find((d) => d.id === id);
  const isWhatsApp = deployment?.platform === Platform.WHATSAPP;
  const isRunning = deployment?.status === DeploymentStatus.RUNNING;

  const { data: whatsAppLinked } = useWhatsAppLinked(id, isWhatsApp && isRunning);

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
        <div className="p-6">
          <Link
            href="/dashboard"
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
  const canRestart =
    deployment.status === DeploymentStatus.STOPPED ||
    deployment.status === DeploymentStatus.FAILED ||
    deployment.status === DeploymentStatus.RUNNING;
  const canLinkWhatsApp = isWhatsApp && isRunning && whatsAppLinked?.linked === false;

  const RESTART_COOLDOWN_MS = 30 * 60 * 1000;
  const cooldownRemaining = useMemo(() => {
    if (!deployment.lastRestartedAt) return 0;
    const elapsed = Date.now() - new Date(deployment.lastRestartedAt).getTime();
    return Math.max(0, RESTART_COOLDOWN_MS - elapsed);
  }, [deployment.lastRestartedAt]);
  const isOnCooldown = cooldownRemaining > 0;
  const cooldownMinutes = Math.ceil(cooldownRemaining / 60_000);

  const handleRestart = () => {
    if (deployment.status === DeploymentStatus.RUNNING) {
      if (!window.confirm('This will briefly interrupt your bot. Continue?')) return;
    }
    restart(deployment.id);
  };

  return (
    <>
      <DashboardHeader title={deployment.botName} />
      <div className="p-4 sm:p-6 max-w-4xl">
        {/* Back link */}
        <Link
          href="/dashboard"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Bots
        </Link>

        {/* Header: name + badges + restart */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-8">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{deployment.botName}</h1>
            <PlatformBadge platform={deployment.platform} />
            <StatusBadge status={deployment.status} />
          </div>
          <div className="flex items-center gap-2">
            {canLinkWhatsApp && (
              <Button variant="outline" size="sm" onClick={() => setWhatsappDialogOpen(true)}>
                <Smartphone className="h-4 w-4 mr-1" />
                Link WhatsApp
              </Button>
            )}
            {canRestart && (
              <Button
                variant="outline"
                size="sm"
                disabled={isRestarting || isOnCooldown}
                onClick={handleRestart}
                title={isOnCooldown ? `Restart available in ${cooldownMinutes} min` : undefined}
              >
                {isRestarting ? (
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4 mr-1" />
                )}
                {isOnCooldown ? `Restart (${cooldownMinutes}m)` : 'Restart'}
              </Button>
            )}
          </div>
        </div>

        {/* Onboarding tips for first-time users */}
        <OnboardingTips />

        {/* Tabs */}
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
            <TabsTrigger value="scheduled-tasks">Scheduled Tasks</TabsTrigger>
            <TabsTrigger value="activity">Activity</TabsTrigger>
          </TabsList>

          {/* Overview */}
          <TabsContent value="overview" className="space-y-6 mt-6">
            <ConversationStatsSection deploymentId={deployment.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <UsageSection deploymentId={deployment.id} subscription={subscription} />
              {subscription && <SubscriptionSection subscription={subscription} />}
            </div>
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
