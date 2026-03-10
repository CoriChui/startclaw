import { Link } from 'react-router-dom';
import { AlertTriangle, DollarSign } from 'lucide-react';
import {
  TelegramIcon,
  DiscordIcon,
  WhatsAppIcon,
  SlackIcon,
} from '@/components/icons/platform-icons';
import { DeploymentStatus, Platform } from '@startclaw/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useDeployments, useDeploymentUsage } from '@/lib/hooks/use-deployments';

function StatusBadge({ status }: { status: DeploymentStatus }) {
  if (status === DeploymentStatus.PENDING_PAYMENT) {
    return (
      <Badge className="bg-orange-500/10 text-orange-500 border-orange-500/20 whitespace-nowrap">
        Awaiting Payment
      </Badge>
    );
  }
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

function PlatformBadge({ platform }: { platform?: string }) {
  switch (platform) {
    case Platform.DISCORD:
      return (
        <Badge variant="outline" className="gap-1">
          <DiscordIcon className="h-3 w-3" />
          Discord
        </Badge>
      );
    case Platform.WHATSAPP:
      return (
        <Badge variant="outline" className="gap-1">
          <WhatsAppIcon className="h-3 w-3" />
          WhatsApp
        </Badge>
      );
    case Platform.SLACK:
      return (
        <Badge variant="outline" className="gap-1">
          <SlackIcon className="h-3 w-3" />
          Slack
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="gap-1">
          <TelegramIcon className="h-3 w-3" />
          Telegram
        </Badge>
      );
  }
}

function UsageBadge({ deploymentId }: { deploymentId: string }) {
  const { data: usage } = useDeploymentUsage(deploymentId);

  if (!usage) return null;

  // Admin: limitUsd === 0 means unlimited — show cost only
  if (usage.limitUsd === 0) {
    return (
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <DollarSign className="h-3 w-3" />${usage.estimatedCostUsd.toFixed(2)}
      </div>
    );
  }

  const isWarning = usage.usagePercent >= 80;
  const isExceeded = usage.usagePercent >= 100;

  return (
    <div
      className={`flex items-center gap-1 text-xs ${
        isExceeded ? 'text-red-500' : isWarning ? 'text-yellow-500' : 'text-muted-foreground'
      }`}
    >
      <DollarSign className="h-3 w-3" />${usage.estimatedCostUsd.toFixed(2)} / ${usage.limitUsd}
      <span className="ml-1">({usage.usagePercent.toFixed(0)}%)</span>
    </div>
  );
}

function DeploymentCard({
  deployment,
}: {
  deployment: ReturnType<typeof useDeployments>['data'] extends (infer T)[] | undefined ? T : never;
}) {
  return (
    <Link to={`/dashboard/bots/${deployment.id}`}>
      <Card className="transition-colors hover:border-primary/40 cursor-pointer">
        <CardHeader className="flex flex-col gap-2 space-y-0 pb-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-semibold truncate">{deployment.botName}</CardTitle>
          <div className="flex items-center gap-2 shrink-0">
            <PlatformBadge platform={deployment.platform} />
            <StatusBadge status={deployment.status} />
          </div>
        </CardHeader>
        <CardContent>
          <div className="text-sm text-muted-foreground space-y-1">
            <p>Model: {deployment.model}</p>
            <p>Created: {new Date(deployment.createdAt).toLocaleDateString()}</p>
            <UsageBadge deploymentId={deployment.id} />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

function DeploymentCardSkeleton() {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 space-y-0 pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="h-5 w-32 animate-pulse rounded bg-muted" />
        <div className="flex items-center gap-2">
          <div className="h-5 w-20 animate-pulse rounded-full bg-muted" />
          <div className="h-5 w-16 animate-pulse rounded-full bg-muted" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          <div className="h-4 w-24 animate-pulse rounded bg-muted" />
          <div className="h-4 w-36 animate-pulse rounded bg-muted" />
          <div className="h-4 w-28 animate-pulse rounded bg-muted" />
        </div>
      </CardContent>
    </Card>
  );
}

export default function DeploymentList() {
  const { data: deployments, isLoading, error } = useDeployments();

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <DeploymentCardSkeleton />
        <DeploymentCardSkeleton />
        <DeploymentCardSkeleton />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-center">
        <AlertTriangle className="h-6 w-6 text-destructive" />
        <p className="text-sm text-destructive">Failed to load bots. Please try again later.</p>
      </div>
    );
  }

  if (!deployments || deployments.length === 0) {
    return (
      <p className="text-center text-muted-foreground py-12">
        No bots deployed yet. Create your first bot above!
      </p>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {deployments.map((deployment) => (
        <DeploymentCard key={deployment.id} deployment={deployment} />
      ))}
    </div>
  );
}
