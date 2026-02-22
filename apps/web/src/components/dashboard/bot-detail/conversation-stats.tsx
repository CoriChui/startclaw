'use client';

import { MessageCircle, Users, Hash } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useConversationStats } from '@/lib/hooks/use-deployments';

export function ConversationStatsSection({ deploymentId }: { deploymentId: string }) {
  const { data: stats, isLoading } = useConversationStats(deploymentId);

  const items = [
    { label: 'Messages', value: stats?.totalMessages, icon: MessageCircle },
    { label: 'Users', value: stats?.uniqueUsers, icon: Users },
    { label: 'Sessions', value: stats?.sessions, icon: Hash },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
