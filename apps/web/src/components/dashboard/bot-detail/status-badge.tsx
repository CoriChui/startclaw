import { DeploymentStatus } from '@startclaw/shared';
import { Badge } from '@/components/ui/badge';

export function StatusBadge({ status }: { status: DeploymentStatus }) {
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
