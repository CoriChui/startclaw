'use client';

import { use } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  RotateCcw,
  Loader2,
  MessageCircle,
  Hash,
  DollarSign,
  ExternalLink,
  CreditCard,
  Activity,
  Rocket,
  Square,
  AlertTriangle,
  Zap,
  ShieldAlert,
  Settings,
  Users,
} from 'lucide-react';
import { BarChart, Bar, Tooltip, ResponsiveContainer } from 'recharts';
import { DeploymentStatus, Platform } from '@startclaw/shared';
import type { AuthUserSubscription } from '@startclaw/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import {
  useDeployments,
  useRestartDeployment,
  useCreatePortalSession,
  useCreateTopupSession,
  useDeploymentUsage,
  useUsageHistory,
  useDeploymentActivity,
  useConversationStats,
} from '@/lib/hooks/use-deployments';
import type { DeploymentEvent } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { EditBotDialog } from '@/components/dashboard/edit-bot-dialog';

function StatusBadge({ status }: { status: DeploymentStatus }) {
  if (status === DeploymentStatus.DEPLOYING) {
    return (
      <Badge className="bg-yellow-500/10 text-yellow-500 border-yellow-500/20">Deploying</Badge>
    );
  }
  if (status === DeploymentStatus.RUNNING) {
    return <Badge className="bg-green-500/10 text-green-500 border-green-500/20">Running</Badge>;
  }
  if (status === DeploymentStatus.STOPPED) {
    return <Badge className="bg-muted text-muted-foreground">Stopped</Badge>;
  }
  if (status === DeploymentStatus.FAILED) {
    return <Badge className="bg-red-500/10 text-red-500 border-red-500/20">Failed</Badge>;
  }
  return <Badge>{status}</Badge>;
}

function SubscriptionBadge({ subscription }: { subscription?: AuthUserSubscription }) {
  if (!subscription) return null;

  if (subscription.cancelAtPeriodEnd) {
    return (
      <Badge className="bg-yellow-500/10 text-yellow-500 border-yellow-500/20">Canceling</Badge>
    );
  }

  if (subscription.status === 'active') {
    return <Badge className="bg-green-500/10 text-green-500 border-green-500/20">Active</Badge>;
  }

  return <Badge className="bg-muted text-muted-foreground">{subscription.status}</Badge>;
}

function PlatformBadge({ platform }: { platform?: string }) {
  if (platform === Platform.DISCORD) {
    return (
      <Badge variant="outline" className="gap-1">
        <Hash className="h-3 w-3" />
        Discord
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1">
      <MessageCircle className="h-3 w-3" />
      Telegram
    </Badge>
  );
}

function ConversationStatsSection({ deploymentId }: { deploymentId: string }) {
  const { data: stats, isLoading } = useConversationStats(deploymentId);

  const items = [
    { label: 'Messages', value: stats?.totalMessages, icon: MessageCircle },
    { label: 'Users', value: stats?.uniqueUsers, icon: Users },
    { label: 'Sessions', value: stats?.sessions, icon: Hash },
  ];

  return (
    <div className="grid grid-cols-3 gap-4">
      {items.map(({ label, value, icon: Icon }) => (
        <Card key={label}>
          <CardContent className="flex items-center gap-3 py-4 px-4">
            <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
            <div>
              <p className="text-2xl font-semibold leading-none">
                {isLoading ? '—' : (value ?? 0)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">{label}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function UsageSection({
  deploymentId,
  subscription,
}: {
  deploymentId: string;
  subscription?: AuthUserSubscription;
}) {
  const { data: usage } = useDeploymentUsage(deploymentId);
  const { data: history, isLoading: historyLoading } = useUsageHistory(deploymentId);
  const topupMutation = useCreateTopupSession();

  const isDev = process.env.NODE_ENV === 'development';
  const showTopUp = subscription && (isDev || (usage && usage.usagePercent >= 80));

  async function handleTopup(amount: 5 | 10 | 20) {
    const result = await topupMutation.mutateAsync({ amount, deploymentId });
    window.location.href = result.url;
  }

  const hasNonZeroCost = history?.some((item) => item.cost > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Usage</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {usage && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Current period</span>
              <span
                className={
                  usage.usagePercent >= 100
                    ? 'text-red-500 font-medium'
                    : usage.usagePercent >= 80
                      ? 'text-yellow-500 font-medium'
                      : ''
                }
              >
                ${usage.estimatedCostUsd.toFixed(2)} / $
                {usage.limitUsd - (usage.bonusLimitUsd ?? 0)}
                {(usage.bonusLimitUsd ?? 0) > 0 && (
                  <span className="text-green-500 ml-1">+ ${usage.bonusLimitUsd} bonus</span>
                )}
              </span>
            </div>
            {/* Progress bar */}
            <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  usage.usagePercent >= 100
                    ? 'bg-red-500'
                    : usage.usagePercent >= 80
                      ? 'bg-yellow-500'
                      : 'bg-primary'
                }`}
                style={{ width: `${Math.min(usage.usagePercent, 100)}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground text-right">
              {usage.usagePercent.toFixed(0)}% used
            </p>
          </div>
        )}

        {/* Chart */}
        {historyLoading ? null : !history || history.length === 0 || !hasNonZeroCost ? (
          <div className="h-[80px] w-full flex items-center justify-center rounded border border-dashed border-border">
            <span className="text-xs text-muted-foreground">No usage yet this period</span>
          </div>
        ) : (
          <div className="h-[120px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={history}>
                <Tooltip
                  wrapperStyle={{ outline: 'none' }}
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: 'hsl(var(--foreground))',
                  }}
                  cursor={{ fill: 'hsl(var(--muted) / 0.3)' }}
                  formatter={(value: number | undefined) => [`$${(value ?? 0).toFixed(2)}`, 'Cost']}
                  labelFormatter={(_label: ReactNode, payload) => {
                    const date = payload?.[0]?.payload?.date as string | undefined;
                    if (!date) return '';
                    return new Date(date + 'T00:00:00').toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                    });
                  }}
                />
                <Bar dataKey="cost" fill="hsl(var(--primary))" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Top-up buttons */}
        {showTopUp && (
          <div className="pt-2 border-t border-border">
            <p className="text-xs text-muted-foreground mb-2">Add extra credits</p>
            <div className="flex gap-2">
              {([5, 10, 20] as const).map((amount) => (
                <Button
                  key={amount}
                  variant="outline"
                  size="sm"
                  disabled={topupMutation.isPending}
                  onClick={() => handleTopup(amount)}
                >
                  {topupMutation.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    `+$${amount}`
                  )}
                </Button>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function getEventIcon(type: string) {
  switch (type) {
    case 'DEPLOYED':
      return <Rocket className="h-4 w-4 text-green-500" />;
    case 'RESTARTED':
      return <RotateCcw className="h-4 w-4 text-blue-500" />;
    case 'STOPPED':
      return <Square className="h-4 w-4 text-muted-foreground" />;
    case 'FAILED':
      return <AlertTriangle className="h-4 w-4 text-red-500" />;
    case 'UPDATED':
      return <Settings className="h-4 w-4 text-blue-500" />;
    case 'TOPUP':
      return <DollarSign className="h-4 w-4 text-green-500" />;
    case 'USAGE_WARNING':
      return <ShieldAlert className="h-4 w-4 text-yellow-500" />;
    case 'USAGE_LIMIT':
      return <Zap className="h-4 w-4 text-red-500" />;
    default:
      return <Activity className="h-4 w-4 text-muted-foreground" />;
  }
}

function formatRelativeTime(dateStr: string): string {
  const now = Date.now();
  const date = new Date(dateStr).getTime();
  const diffSec = Math.floor((now - date) / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function ActivitySection({ deploymentId }: { deploymentId: string }) {
  const { data: events, isLoading } = useDeploymentActivity(deploymentId);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Activity className="h-4 w-4" />
          Activity
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : !events || events.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">No activity yet</p>
        ) : (
          <div className="space-y-3 max-h-[320px] overflow-y-auto">
            {events.slice(0, 8).map((event: DeploymentEvent) => (
              <div key={event.id} className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0">{getEventIcon(event.type)}</div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm">{event.message}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {formatRelativeTime(event.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SubscriptionSection({ subscription }: { subscription: AuthUserSubscription }) {
  const portalMutation = useCreatePortalSession();

  const periodEnd = new Date(
    subscription.cancelAt ?? subscription.currentPeriodEnd,
  ).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  async function handleManage() {
    const result = await portalMutation.mutateAsync();
    window.location.href = result.url;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <CreditCard className="h-4 w-4" />
          Subscription
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-sm">$50/mo</span>
          <SubscriptionBadge subscription={subscription} />
        </div>
        <p className="text-xs text-muted-foreground">
          {subscription.cancelAtPeriodEnd ? `Cancels on ${periodEnd}` : `Renews ${periodEnd}`}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={portalMutation.isPending}
          onClick={handleManage}
        >
          {portalMutation.isPending ? (
            <Loader2 className="h-4 w-4 mr-1 animate-spin" />
          ) : (
            <ExternalLink className="h-4 w-4 mr-1" />
          )}
          Manage Subscription
        </Button>
      </CardContent>
    </Card>
  );
}

export default function BotDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: deployments, isLoading } = useDeployments();
  const { user } = useAuth();
  const { mutate: restart, isPending: isRestarting } = useRestartDeployment();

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

  const deployment = deployments?.find((d) => d.id === id);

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
    deployment.status === DeploymentStatus.STOPPED || deployment.status === DeploymentStatus.FAILED;

  return (
    <>
      <DashboardHeader title={deployment.botName} />
      <div className="p-6 max-w-4xl">
        {/* Back link */}
        <Link
          href="/dashboard"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Bots
        </Link>

        {/* Header: name + status + controls */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-8">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{deployment.botName}</h1>
            <PlatformBadge platform={deployment.platform} />
            <StatusBadge status={deployment.status} />
          </div>
          <div className="flex gap-2">
            <EditBotDialog deployment={deployment} />
            {canRestart && (
              <Button
                variant="outline"
                size="sm"
                disabled={isRestarting}
                onClick={() => restart(deployment.id)}
              >
                {isRestarting ? (
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4 mr-1" />
                )}
                Restart
              </Button>
            )}
          </div>
        </div>

        {/* Info grid */}
        <div className="grid gap-4 sm:grid-cols-2 mb-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Model</span>
                <span>{deployment.model}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Created</span>
                <span>{new Date(deployment.createdAt).toLocaleDateString()}</span>
              </div>
              {deployment.systemPrompt && (
                <div className="pt-2 border-t border-border">
                  <p className="text-xs text-muted-foreground mb-1">System Prompt</p>
                  <p className="text-sm whitespace-pre-wrap">{deployment.systemPrompt}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {subscription && <SubscriptionSection subscription={subscription} />}
        </div>

        {/* Conversation stats */}
        <div className="mb-6">
          <ConversationStatsSection deploymentId={deployment.id} />
        </div>

        {/* Usage + Activity */}
        <div className="grid gap-4 sm:grid-cols-2">
          <UsageSection deploymentId={deployment.id} subscription={subscription} />
          <ActivitySection deploymentId={deployment.id} />
        </div>
      </div>
    </>
  );
}
