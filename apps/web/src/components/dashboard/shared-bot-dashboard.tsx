import { useState, type ReactNode } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Globe,
  Image,
  FileText,
  Mail,
  Clock,
  Brain,
  MessageCircle,
  ExternalLink,
  DollarSign,
  ArrowUpRight,
  ArrowDownRight,
  Calendar,
  CreditCard,
  Check,
  Loader2,
  Trash2,
} from 'lucide-react';
import { AreaChart, Area, Tooltip, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import Markdown from 'react-markdown';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { sharedBotApi, ApiClientError } from '@/lib/api-client';
import type { SessionTurnResponse } from '@startclaw/shared';
import {
  useCreateTopupSession,
  useCreatePortalSession,
  usePaymentMethods,
  useInstantTopup,
} from '@/lib/hooks/use-deployments';

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function DonutProgress({ percent, size = 100 }: { percent: number; size?: number }) {
  const strokeWidth = 8;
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

const features = [
  { icon: Globe, label: 'Web Browsing', desc: 'Search & extract any website' },
  { icon: Image, label: 'Image Generation', desc: 'Create images from text' },
  { icon: FileText, label: 'File Analysis', desc: 'Read PDF, XLSX, DOCX files' },
  { icon: Mail, label: 'App Integrations', desc: 'Gmail, Slack, Google Drive' },
  { icon: Clock, label: 'Scheduled Tasks', desc: 'Set reminders & cron jobs' },
  { icon: Brain, label: 'Long-term Memory', desc: 'Remembers your preferences' },
];

export function SharedBotDashboard({ botUsername }: { botUsername?: string }) {
  const { data: usage } = useQuery({
    queryKey: ['shared-bot-usage'],
    queryFn: () => sharedBotApi.getUsage(),
    refetchInterval: 30_000,
  });

  const { data: history } = useQuery({
    queryKey: ['shared-bot-usage-history'],
    queryFn: () => sharedBotApi.getUsageHistory(),
    refetchInterval: 60_000,
  });

  const { data: cronJobs } = useQuery({
    queryKey: ['shared-bot-cron-jobs'],
    queryFn: () => sharedBotApi.getCronJobs(),
    refetchInterval: 30_000,
  });

  const telegramUrl = botUsername ? `https://t.me/${botUsername}` : '#';

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-4xl">
      {/* Status bar */}
      <div className="flex items-center justify-between rounded-lg border bg-card p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-green-500/10">
            <div className="h-2.5 w-2.5 rounded-full bg-green-500 animate-pulse" />
          </div>
          <div>
            <p className="font-medium">Your AI assistant is active</p>
            <p className="text-sm text-muted-foreground">Ready to chat in Telegram</p>
          </div>
        </div>
        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <ExternalLink className="h-4 w-4" />
          Open in Telegram
        </a>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="sessions">Sessions</TabsTrigger>
          <TabsTrigger value="tasks">Tasks</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-6 space-y-6">
          {/* Stats cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Card className="border-border/50">
              <CardContent className="flex items-center gap-3 p-4">
                <div className="rounded-lg p-2 bg-blue-500/10">
                  <MessageCircle className="h-4 w-4 text-blue-500" />
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-semibold leading-none tabular-nums">
                    {usage?.messageCount ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Messages</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50">
              <CardContent className="flex items-center gap-3 p-4">
                <div className="rounded-lg p-2 bg-green-500/10">
                  <DollarSign className="h-4 w-4 text-green-500" />
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-semibold leading-none tabular-nums">
                    ${(usage?.estimatedCostUsd ?? 0).toFixed(2)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Est. cost</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50">
              <CardContent className="flex items-center gap-3 p-4">
                <div className="rounded-lg p-2 bg-purple-500/10">
                  <ArrowUpRight className="h-4 w-4 text-purple-500" />
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-semibold leading-none tabular-nums">
                    {formatTokens(usage?.inputTokens ?? 0)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Input tokens</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50">
              <CardContent className="flex items-center gap-3 p-4">
                <div className="rounded-lg p-2 bg-orange-500/10">
                  <ArrowDownRight className="h-4 w-4 text-orange-500" />
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-semibold leading-none tabular-nums">
                    {formatTokens(usage?.outputTokens ?? 0)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Output tokens</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Usage card with donut + chart + top-up + subscription */}
          <UsageCard usage={usage} history={history} />

          {/* Features grid */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Capabilities</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {features.map((f) => (
                  <div key={f.label} className="flex items-start gap-3 rounded-lg border p-3">
                    <f.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div>
                      <p className="text-sm font-medium">{f.label}</p>
                      <p className="text-xs text-muted-foreground">{f.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Quick tips */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Try saying</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {[
                  'Search the web for latest AI news',
                  'Generate an image of a sunset',
                  'Summarize this PDF',
                  'Connect my Gmail',
                  'Remind me every day at 9am',
                  'Remember that I prefer dark mode',
                ].map((tip) => (
                  <span
                    key={tip}
                    className="rounded-full border bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground"
                  >
                    {tip}
                  </span>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sessions" className="mt-6">
          <SessionHistoryCard />
        </TabsContent>

        <TabsContent value="tasks" className="mt-6">
          {cronJobs && cronJobs.length > 0 ? (
            <CronJobsCard jobs={cronJobs} />
          ) : (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                No scheduled tasks yet. Ask your bot to "remind me every day at 9am" to create one.
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

type UsageData = Awaited<ReturnType<typeof sharedBotApi.getUsage>>;
type HistoryData = Awaited<ReturnType<typeof sharedBotApi.getUsageHistory>>;

function UsageCard({
  usage,
  history,
}: {
  usage: UsageData | undefined;
  history: HistoryData | undefined;
}) {
  const portalMutation = useCreatePortalSession();
  const topupMutation = useCreateTopupSession();
  const instantTopupMutation = useInstantTopup();
  const { data: paymentMethods } = usePaymentMethods();
  const [topupError, setTopupError] = useState<string | null>(null);
  const [topupSuccess, setTopupSuccess] = useState<number | null>(null);

  const hasCard = paymentMethods && paymentMethods.length > 0;
  const card = paymentMethods?.[0];
  const hasSub = !!usage?.subscription;
  const hasNonZeroCost = history?.some((item) => item.cost > 0);
  const baseLimit = usage ? Math.round((usage.limitUsd - usage.bonusLimitUsd) * 100) / 100 : 3;

  async function handleTopup(amount: 5 | 10 | 20) {
    setTopupError(null);
    setTopupSuccess(null);

    if (hasCard) {
      try {
        await instantTopupMutation.mutateAsync({ amount });
        setTopupSuccess(amount);
        setTimeout(() => setTopupSuccess(null), 3000);
      } catch (error) {
        if (
          error instanceof ApiClientError &&
          error.apiError.errors?.[0]?.code === 'BILLING.PAYMENT_REQUIRES_ACTION'
        ) {
          try {
            const result = await topupMutation.mutateAsync({ amount });
            window.location.href = result.url;
          } catch {
            setTopupError('Failed to create top-up session.');
          }
        } else {
          setTopupError(error instanceof ApiClientError ? error.message : 'Payment failed.');
        }
      }
    } else {
      try {
        const result = await topupMutation.mutateAsync({ amount });
        window.location.href = result.url;
      } catch {
        setTopupError('Failed to create top-up session.');
      }
    }
  }

  async function handleManage() {
    const result = await portalMutation.mutateAsync();
    window.location.href = result.url;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Usage</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Donut + cost summary */}
        {usage && (
          <div className="flex items-center gap-6">
            <DonutProgress percent={usage.usagePercent} />
            <div className="flex-1 space-y-1">
              <div className="flex items-baseline gap-1">
                <span
                  className={`text-2xl font-bold tabular-nums ${
                    usage.usagePercent >= 100
                      ? 'text-red-500'
                      : usage.usagePercent >= 80
                        ? 'text-yellow-500'
                        : ''
                  }`}
                >
                  ${usage.estimatedCostUsd.toFixed(2)}
                </span>
                <span className="text-sm text-muted-foreground">
                  / ${baseLimit}
                  {usage.bonusLimitUsd > 0 && (
                    <span className="text-green-500 ml-1">+${usage.bonusLimitUsd}</span>
                  )}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">Current billing period</p>
            </div>
          </div>
        )}

        {/* Token breakdown */}
        {usage && (usage.inputTokens > 0 || usage.outputTokens > 0) && (
          <div className="grid grid-cols-3 gap-2">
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
              <p className="text-sm font-semibold tabular-nums">{usage.messageCount}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Messages</p>
            </div>
          </div>
        )}

        {/* Area chart */}
        {!history || history.length === 0 || !hasNonZeroCost ? (
          <div className="h-[80px] w-full flex items-center justify-center rounded-lg border border-dashed border-border">
            <span className="text-xs text-muted-foreground">
              Usage data will appear after your first conversation
            </span>
          </div>
        ) : (
          <div className="h-[120px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <defs>
                  <linearGradient id="sharedUsageGradient" x1="0" y1="0" x2="0" y2="1">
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
                  formatter={(value: number | undefined) => [`$${(value ?? 0).toFixed(4)}`, 'Cost']}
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
                  fill="url(#sharedUsageGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Top-up buttons */}
        {hasSub && (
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
        {usage?.subscription && (
          <div className="pt-4 border-t border-border flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-sm font-medium">$15/mo</span>
              <span className="text-xs text-muted-foreground flex items-center gap-1.5 shrink-0">
                <Calendar className="h-3 w-3" />
                {usage.subscription.cancelAtPeriodEnd
                  ? `Cancels ${new Date(usage.subscription.cancelAt ?? usage.subscription.currentPeriodEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                  : `${Math.max(0, Math.ceil((new Date(usage.subscription.currentPeriodEnd).getTime() - Date.now()) / 86400000))}d left`}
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
        )}
      </CardContent>
    </Card>
  );
}

function SessionHistoryCard() {
  const [expanded, setExpanded] = useState<string | null>(null);
  const { data: turns, isLoading } = useQuery({
    queryKey: ['shared-bot-history'],
    queryFn: () => sharedBotApi.getSessionHistory({ limit: 20 }),
    refetchInterval: 30_000,
  });

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Sessions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!turns || turns.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Sessions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-6 text-sm text-muted-foreground">
            Your conversation history will appear here
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Recent Sessions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {turns.map((turn: SessionTurnResponse) => {
          const isOpen = expanded === turn.turnId;
          const toolCount = (turn.toolCalls as unknown[])?.length ?? 0;
          const ago = formatTimeAgo(turn.timestamp);
          return (
            <div
              key={turn.turnId}
              className="rounded-lg border p-3 cursor-pointer hover:bg-muted/30 transition-colors"
              onClick={() => setExpanded(isOpen ? null : turn.turnId)}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{turn.userMessage || '...'}</p>
                  {!isOpen && (
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                      {turn.botResponse?.slice(0, 120) || '...'}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
                  {toolCount > 0 && (
                    <span className="flex items-center gap-0.5">
                      <Wrench className="h-3 w-3" />
                      {toolCount}
                    </span>
                  )}
                  <span>{ago}</span>
                </div>
              </div>
              {isOpen && (
                <div className="mt-3 pt-3 border-t space-y-2">
                  <div className="prose prose-sm prose-invert max-w-none text-sm">
                    <Markdown>{turn.botResponse || '*No response*'}</Markdown>
                  </div>
                  <div className="flex gap-3 text-[10px] text-muted-foreground pt-2">
                    <span>{formatTokens(turn.inputTokens)} in</span>
                    <span>{formatTokens(turn.outputTokens)} out</span>
                    <span>{turn.model}</span>
                    {turn.durationMs > 0 && <span>{(turn.durationMs / 1000).toFixed(1)}s</span>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function Wrench(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

function formatTimeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const d = Math.floor(hr / 24);
  return `${d}d`;
}

type CronJobItem = Awaited<ReturnType<typeof sharedBotApi.getCronJobs>>[number];

function CronJobsCard({ jobs }: { jobs: CronJobItem[] }) {
  const queryClient = useQueryClient();

  const toggleMutation = useMutation({
    mutationFn: ({ jobId, enabled }: { jobId: string; enabled: boolean }) =>
      sharedBotApi.toggleCronJob(jobId, enabled),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['shared-bot-cron-jobs'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (jobId: string) => sharedBotApi.deleteCronJob(jobId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['shared-bot-cron-jobs'] }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Scheduled Tasks</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {jobs.map((job) => (
            <div
              key={job.id}
              className="flex items-center justify-between rounded-lg border p-3 gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <Clock
                  className={`h-4 w-4 shrink-0 ${job.enabled ? 'text-primary' : 'text-muted-foreground'}`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {job.name || job.prompt?.slice(0, 50) || 'Unnamed task'}
                  </p>
                  <p className="text-xs text-muted-foreground">{job.schedule || job.expression}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Switch
                  checked={job.enabled}
                  disabled={toggleMutation.isPending}
                  onCheckedChange={(checked) =>
                    toggleMutation.mutate({ jobId: job.id, enabled: checked })
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  disabled={deleteMutation.isPending}
                  onClick={() => {
                    if (confirm('Delete this scheduled task?')) {
                      deleteMutation.mutate(job.id);
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground mt-3">
          Create tasks by chatting — say "remind me every day at 9am to check email"
        </p>
      </CardContent>
    </Card>
  );
}
