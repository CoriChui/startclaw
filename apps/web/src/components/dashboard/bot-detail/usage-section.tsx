import { useState, type ReactNode } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { AreaChart, Area, Tooltip, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import type { AuthUserSubscription } from '@startclaw/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ApiClientError } from '@/lib/api-client';
import {
  useDeploymentUsage,
  useUsageHistory,
  useCreateTopupSession,
  useCreatePortalSession,
  usePaymentMethods,
  useInstantTopup,
} from '@/lib/hooks/use-deployments';
import { SubscriptionBadge } from './subscription-badge';

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function DonutProgress({
  percent,
  size = 100,
  strokeWidth = 8,
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(Math.max(percent, 0), 100);
  const offset = circumference - (clamped / 100) * circumference;

  const color =
    clamped >= 100 ? 'hsl(0 84% 60%)' : clamped >= 80 ? 'hsl(45 93% 47%)' : 'hsl(var(--primary))';

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="hsl(var(--muted))"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-bold leading-none">{clamped.toFixed(0)}%</span>
        <span className="text-[10px] text-muted-foreground">used</span>
      </div>
    </div>
  );
}

function currentMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(month: string): string {
  const [year, mon] = month.split('-').map(Number);
  return new Date(Date.UTC(year, mon - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function prevMonth(month: string): string {
  const [year, mon] = month.split('-').map(Number);
  const d = new Date(Date.UTC(year, mon - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function nextMonth(month: string): string {
  const [year, mon] = month.split('-').map(Number);
  const d = new Date(Date.UTC(year, mon, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function UsageSection({
  deploymentId,
  subscription,
}: {
  deploymentId: string;
  subscription?: AuthUserSubscription;
}) {
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const isCurrentMonth = selectedMonth === currentMonth();

  // Current month: omit `month` so the backend uses the billing cycle period, not calendar month.
  // Historical months: pass the calendar month explicitly.
  const monthParam = isCurrentMonth ? undefined : selectedMonth;
  const { data: usage } = useDeploymentUsage(deploymentId, monthParam);
  const { data: history, isLoading: historyLoading } = useUsageHistory(deploymentId, monthParam);
  const topupMutation = useCreateTopupSession();
  const instantTopupMutation = useInstantTopup();
  const portalMutation = useCreatePortalSession();
  const { data: paymentMethods } = usePaymentMethods();
  const [topupError, setTopupError] = useState<string | null>(null);
  const [topupSuccess, setTopupSuccess] = useState<number | null>(null);

  const showTopUp = !!subscription;
  const hasCard = paymentMethods && paymentMethods.length > 0;
  const card = paymentMethods?.[0];

  async function handleTopup(amount: 5 | 10 | 20) {
    setTopupError(null);
    setTopupSuccess(null);

    if (hasCard) {
      try {
        await instantTopupMutation.mutateAsync({ amount, deploymentId });
        setTopupSuccess(amount);
        setTimeout(() => setTopupSuccess(null), 3000);
      } catch (error) {
        if (
          error instanceof ApiClientError &&
          error.apiError.errors?.[0]?.code === 'BILLING.PAYMENT_REQUIRES_ACTION'
        ) {
          // 3DS required — fall back to checkout redirect
          try {
            const result = await topupMutation.mutateAsync({ amount, deploymentId });
            window.location.href = result.url;
          } catch {
            setTopupError('Failed to create top-up session. Please try again.');
          }
        } else if (error instanceof ApiClientError) {
          setTopupError(error.message);
        } else {
          setTopupError('Payment failed. Please try again.');
        }
      }
    } else {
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
  }

  const hasNonZeroCost = history?.some((item) => item.cost > 0);
  const isUnlimited = usage && usage.limitUsd === 0;
  const baseLimit = usage
    ? Math.round((usage.limitUsd - (usage.bonusLimitUsd ?? 0)) * 100) / 100
    : 0;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Usage</CardTitle>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setSelectedMonth(prevMonth(selectedMonth))}
            className="p-1.5 rounded-md hover:bg-muted transition-colors"
          >
            <ChevronLeft className="h-4 w-4 text-muted-foreground" />
          </button>
          <span className="text-xs font-medium text-muted-foreground w-28 text-center">
            {formatMonthLabel(selectedMonth)}
          </span>
          <button
            onClick={() => setSelectedMonth(nextMonth(selectedMonth))}
            disabled={isCurrentMonth}
            className="p-1.5 rounded-md hover:bg-muted transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Donut + cost summary */}
        {usage && (
          <div className="flex items-center gap-6">
            {isUnlimited ? (
              <div
                className="flex flex-col items-center justify-center shrink-0"
                style={{ width: 100, height: 100 }}
              >
                <span className="text-2xl font-bold leading-none">∞</span>
                <span className="text-[10px] text-muted-foreground">unlimited</span>
              </div>
            ) : (
              <DonutProgress percent={usage.usagePercent} />
            )}
            <div className="flex-1 space-y-1">
              <div className="flex items-baseline gap-1">
                <span
                  className={`text-2xl font-bold tabular-nums ${
                    !isUnlimited && usage.usagePercent >= 100
                      ? 'text-red-500'
                      : !isUnlimited && usage.usagePercent >= 80
                        ? 'text-yellow-500'
                        : ''
                  }`}
                >
                  ${usage.estimatedCostUsd.toFixed(2)}
                </span>
                {!isUnlimited && (
                  <span className="text-sm text-muted-foreground">
                    / ${baseLimit}
                    {(usage.bonusLimitUsd ?? 0) > 0 && (
                      <span className="text-green-500 ml-1">+${usage.bonusLimitUsd}</span>
                    )}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {isUnlimited
                  ? 'Admin — no usage limit'
                  : isCurrentMonth
                    ? 'Current billing period'
                    : formatMonthLabel(selectedMonth)}
              </p>
            </div>
          </div>
        )}

        {/* Token breakdown */}
        {usage && (usage.inputTokens > 0 || usage.outputTokens > 0) && (
          <div
            className={`grid gap-2 ${usage.cacheWriteTokens > 0 ? 'grid-cols-4' : 'grid-cols-3'}`}
          >
            <div className="rounded-lg bg-muted/50 px-3 py-2.5 text-center">
              <p className="text-sm font-semibold tabular-nums">
                {formatTokens(usage.inputTokens)}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Input</p>
            </div>
            <div className="rounded-lg bg-muted/50 px-3 py-2.5 text-center">
              <p className="text-sm font-semibold tabular-nums">
                {formatTokens(usage.outputTokens)}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Output</p>
            </div>
            <div className="rounded-lg bg-muted/50 px-3 py-2.5 text-center">
              <p className="text-sm font-semibold tabular-nums">
                {formatTokens(usage.cacheReadTokens)}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {usage.cacheWriteTokens > 0 ? 'Cache R' : 'Cache'}
              </p>
            </div>
            {usage.cacheWriteTokens > 0 && (
              <div className="rounded-lg bg-muted/50 px-3 py-2.5 text-center">
                <p className="text-sm font-semibold tabular-nums">
                  {formatTokens(usage.cacheWriteTokens)}
                </p>
                <p className="text-[10px] text-muted-foreground mt-0.5">Cache W</p>
              </div>
            )}
          </div>
        )}

        {/* Area chart */}
        {historyLoading ? null : !history || history.length === 0 || !hasNonZeroCost ? (
          <div className="h-[80px] w-full flex items-center justify-center rounded-lg border border-dashed border-border">
            <span className="text-xs text-muted-foreground">No usage data for this period</span>
          </div>
        ) : (
          <div className="h-[120px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <defs>
                  <linearGradient id="usageGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(d: string) => {
                    const date = new Date(d + 'T00:00:00');
                    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                  }}
                  interval="preserveStartEnd"
                  minTickGap={40}
                />
                <YAxis hide domain={[0, 'auto']} />
                <Tooltip
                  wrapperStyle={{ outline: 'none' }}
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: 'hsl(var(--foreground))',
                    padding: '8px 12px',
                  }}
                  cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '4 4' }}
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
                <Area
                  type="monotone"
                  dataKey="cost"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                  fill="url(#usageGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Top-up buttons */}
        {showTopUp && (
          <div className="pt-4 border-t border-border space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Add extra credits</p>
              {card && (
                <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                  <CreditCard className="h-3 w-3" />
                  {card.brand} ****{card.last4}
                </span>
              )}
            </div>
            {topupError && <p className="text-xs text-destructive">{topupError}</p>}
            {topupSuccess && (
              <p className="text-xs text-green-500 flex items-center gap-1">
                <Check className="h-3 w-3" />${topupSuccess} credits added
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {([5, 10, 20] as const).map((amount) => (
                <Button
                  key={amount}
                  variant="outline"
                  size="sm"
                  disabled={topupMutation.isPending || instantTopupMutation.isPending}
                  onClick={() => handleTopup(amount)}
                >
                  {topupMutation.isPending || instantTopupMutation.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    `+$${amount}`
                  )}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Subscription footer */}
        {subscription && (
          <SubscriptionFooter subscription={subscription} portalMutation={portalMutation} />
        )}
      </CardContent>
    </Card>
  );
}

function daysUntil(dateStr: string): number {
  const diff = new Date(dateStr).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

function SubscriptionFooter({
  subscription,
  portalMutation,
}: {
  subscription: AuthUserSubscription;
  portalMutation: ReturnType<typeof useCreatePortalSession>;
}) {
  const periodEnd = subscription.cancelAt ?? subscription.currentPeriodEnd;
  const days = daysUntil(periodEnd);
  const dateLabel = new Date(periodEnd).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });

  async function handleManage() {
    const result = await portalMutation.mutateAsync();
    window.location.href = result.url;
  }

  return (
    <div className="pt-4 border-t border-border flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-medium">$15/mo</span>
          <SubscriptionBadge subscription={subscription} />
        </div>
        <span className="text-xs text-muted-foreground flex items-center gap-1.5 shrink-0">
          <Calendar className="h-3 w-3" />
          {subscription.cancelAtPeriodEnd ? `Cancels ${dateLabel}` : `${days}d left`}
        </span>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="text-xs shrink-0"
        disabled={portalMutation.isPending}
        onClick={handleManage}
      >
        {portalMutation.isPending ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <>
            Manage <ExternalLink className="h-3 w-3 ml-1" />
          </>
        )}
      </Button>
    </div>
  );
}
