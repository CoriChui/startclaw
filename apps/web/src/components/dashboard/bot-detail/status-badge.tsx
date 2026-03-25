import { DeploymentStatus } from '@startclaw/shared';
import { Badge } from '@/components/ui/badge';

const statusConfig: Record<
  DeploymentStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  [DeploymentStatus.PENDING_PAYMENT]: {
    label: 'Awaiting Payment',
    dotClass: 'bg-orange-500',
    badgeClass: 'bg-orange-500/10 text-orange-500 border-orange-500/20',
  },
  [DeploymentStatus.DEPLOYING]: {
    label: 'Deploying',
    dotClass: 'bg-yellow-500 animate-pulse',
    badgeClass: 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20',
  },
  [DeploymentStatus.RUNNING]: {
    label: 'Running',
    dotClass: 'bg-green-500',
    badgeClass: 'bg-green-500/10 text-green-500 border-green-500/20',
  },
  [DeploymentStatus.STOPPED]: {
    label: 'Stopped',
    dotClass: 'bg-muted-foreground',
    badgeClass: 'bg-muted text-muted-foreground',
  },
  [DeploymentStatus.FAILED]: {
    label: 'Failed',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-500/10 text-red-500 border-red-500/20',
  },
};

export function StatusBadge({ status }: { status: DeploymentStatus }) {
  const config = statusConfig[status];

  if (!config) {
    return <Badge>{status}</Badge>;
  }

  return (
    <Badge className={`gap-1.5 ${config.badgeClass}`}>
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${config.dotClass}`} />
      {config.label}
    </Badge>
  );
}
