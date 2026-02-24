import { useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { BarChart, Bar, Tooltip, ResponsiveContainer } from 'recharts';
import type { AuthUserSubscription } from '@startclaw/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ApiClientError } from '@/lib/api-client';
import {
  useDeploymentUsage,
  useUsageHistory,
  useCreateTopupSession,
} from '@/lib/hooks/use-deployments';

export function UsageSection({
  deploymentId,
  subscription,
}: {
  deploymentId: string;
  subscription?: AuthUserSubscription;
}) {
  const { data: usage } = useDeploymentUsage(deploymentId);
  const { data: history, isLoading: historyLoading } = useUsageHistory(deploymentId);
  const topupMutation = useCreateTopupSession();
  const [topupError, setTopupError] = useState<string | null>(null);

  const isDev = process.env.NODE_ENV === 'development';
  const showTopUp = subscription && (isDev || (usage && usage.usagePercent >= 80));

  async function handleTopup(amount: 5 | 10 | 20) {
    setTopupError(null);
    try {
      const result = await topupMutation.mutateAsync({ amount, deploymentId });
      window.location.href = result.url;
    } catch (error) {
      if (error instanceof ApiClientError) {
        setTopupError(error.message);
      } else {
        setTopupError('Failed to create top-up session. Please try again.');
      }
    }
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
            {topupError && <p className="text-xs text-destructive mb-2">{topupError}</p>}
            <div className="flex flex-wrap gap-2">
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
