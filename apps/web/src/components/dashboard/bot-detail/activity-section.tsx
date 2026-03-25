import {
  Activity,
  Loader2,
  RotateCcw,
  Square,
  AlertTriangle,
  Settings,
  DollarSign,
  ShieldAlert,
  Zap,
  Rocket,
} from 'lucide-react';
import { useDeploymentActivity } from '@/lib/hooks/use-deployments';
import type { ActivityEvent } from '@startclaw/shared';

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

export function ActivitySection({ deploymentId }: { deploymentId: string }) {
  const { data: events, isLoading } = useDeploymentActivity(deploymentId);

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!events || events.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <div className="rounded-full bg-muted p-3 mb-3">
          <Activity className="h-5 w-5 text-muted-foreground" />
        </div>
        <p className="text-sm text-muted-foreground">No activity yet</p>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      {events.slice(0, 8).map((event: ActivityEvent) => (
        <div key={event.id} className="flex items-start gap-3 rounded-lg px-3 py-2.5 -mx-3">
          <div className="mt-0.5 shrink-0">{getEventIcon(event.type)}</div>
          <div className="flex-1 min-w-0">
            <p className="text-sm leading-snug">{event.message}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {formatRelativeTime(event.createdAt)}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
