import { MessageCircle, Users, Hash, Clock } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useConversationStats } from '@/lib/hooks/use-deployments';

function timeAgo(dateStr: string | null): string {
  if (!dateStr) return 'Never';
  const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

const statConfig = [
  {
    key: 'messages' as const,
    label: 'Messages',
    icon: MessageCircle,
    color: 'text-blue-500',
    bg: 'bg-blue-500/10',
  },
  {
    key: 'users' as const,
    label: 'Users',
    icon: Users,
    color: 'text-green-500',
    bg: 'bg-green-500/10',
  },
  {
    key: 'sessions' as const,
    label: 'Sessions',
    icon: Hash,
    color: 'text-purple-500',
    bg: 'bg-purple-500/10',
  },
  {
    key: 'lastActive' as const,
    label: 'Last Active',
    icon: Clock,
    color: 'text-orange-500',
    bg: 'bg-orange-500/10',
  },
];

export function ConversationStatsSection({ deploymentId }: { deploymentId: string }) {
  const { data: stats, isLoading } = useConversationStats(deploymentId);

  const values: Record<string, string | number> = {
    messages: isLoading ? '—' : (stats?.totalMessages ?? 0),
    users: isLoading ? '—' : (stats?.uniqueUsers ?? 0),
    sessions: isLoading ? '—' : (stats?.sessions ?? 0),
    lastActive: isLoading ? '—' : timeAgo(stats?.lastActiveAt ?? null),
  };

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
      {statConfig.map(({ key, label, icon: Icon, color, bg }) => (
        <Card key={key} className="border-0 bg-muted/40">
          <CardContent className="flex items-center gap-2 sm:gap-3 py-3 px-3 sm:py-3.5 sm:px-4">
            <div className={`rounded-lg p-1.5 sm:p-2 ${bg}`}>
              <Icon className={`h-4 w-4 ${color}`} />
            </div>
            <div className="min-w-0">
              <p className="text-lg sm:text-xl font-semibold leading-none truncate">
                {values[key]}
              </p>
              <p className="text-[11px] text-muted-foreground mt-1">{label}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
