'use client';

import { Bot } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useDeployments } from '@/lib/hooks/use-deployments';

export function BotStats() {
  const { data: deployments } = useDeployments();

  const totalBots = deployments?.length ?? 0;

  return (
    <Card className="w-fit">
      <CardContent className="flex items-center gap-4 p-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
          <Bot className="h-5 w-5 text-primary" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Total Bots</p>
          <p className="text-2xl font-bold">{totalBots}</p>
        </div>
      </CardContent>
    </Card>
  );
}
