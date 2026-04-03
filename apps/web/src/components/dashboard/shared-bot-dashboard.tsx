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
  Calendar,
  CreditCard,
  Check,
  Loader2,
  Trash2,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { AreaChart, Area, Tooltip, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { sharedBotApi, ApiClientError } from '@/lib/api-client';
import { SharedBotHistoryTab } from './bot-detail/history-tab';
import {
  useCreateTopupSession,
  useCreatePortalSession,
  usePaymentMethods,
  useInstantTopup,
} from '@/lib/hooks/use-deployments';

/* ─── Helpers ───────────────────────────────────────────── */

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/* ─── Panel — semantic card wrapper ─────────────────────── */

function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-border bg-card ${className}`}>{children}</div>;
}

/* ─── Donut ─────────────────────────────────────────────── */

function DonutProgress({ percent, size = 92 }: { percent: number; size?: number }) {
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(Math.max(percent, 0), 100);
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          className="stroke-primary/10"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          className="stroke-primary transition-all duration-1000 ease-out"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-base font-display font-bold leading-none text-foreground tabular-nums">
          {clamped.toFixed(0)}%
        </span>
        <span className="text-[9px] text-muted-foreground mt-0.5">used</span>
      </div>
    </div>
  );
}

/* ─── Features — 3 warm tones only ──────────────────────── */

const features = [
  { icon: Globe, label: 'Web Browsing', desc: 'Search & extract any website' },
  { icon: Image, label: 'Image Generation', desc: 'Create images from text' },
  { icon: FileText, label: 'Documents', desc: 'Read PDFs & spreadsheets' },
  { icon: Mail, label: 'App Integrations', desc: 'Gmail, Slack, Google Drive' },
  { icon: Clock, label: 'Scheduled Tasks', desc: 'Reminders & recurring jobs' },
  { icon: Brain, label: 'Long-term Memory', desc: 'Remembers your preferences' },
];

/* ─── Main Dashboard ────────────────────────────────────── */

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
    <div className="p-4 sm:p-6 space-y-4 max-w-4xl mx-auto">
      {/* ── Status bar ────────────────────────────── */}
      <Panel className="p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="relative flex h-8 w-8 items-center justify-center">
            <div className="absolute inset-0 rounded-full bg-primary/10 animate-ping [animation-duration:3s]" />
            <div className="relative h-2 w-2 rounded-full bg-primary shadow-[0_0_8px_hsl(var(--primary))]" />
          </div>
          <div>
            <p className="text-sm font-display font-semibold text-foreground">
              Your assistant is active
            </p>
            <p className="text-xs text-muted-foreground">Ready in Telegram</p>
          </div>
        </div>
        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground hover:brightness-110 transition-all"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open in Telegram
        </a>
      </Panel>

      {/* ── Tabs ──────────────────────────────────── */}
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="sessions">Sessions</TabsTrigger>
          <TabsTrigger value="tasks">Tasks</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 space-y-4">
          {/* ── Stat cards ────────────────────────── */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Messages', value: usage?.messageCount ?? 0, icon: MessageCircle },
              {
                label: 'Usage',
                value: `$${(usage?.estimatedCostUsd ?? 0).toFixed(2)}`,
                icon: TrendingUp,
              },
              { label: 'Input', value: formatTokens(usage?.inputTokens ?? 0), icon: Sparkles },
              { label: 'Output', value: formatTokens(usage?.outputTokens ?? 0), icon: Sparkles },
            ].map((s) => (
              <Panel key={s.label} className="p-4">
                <div className="flex items-center gap-3">
                  <s.icon className="h-4 w-4 text-primary/60" />
                  <div>
                    <p className="text-lg font-display font-bold text-foreground tabular-nums leading-none">
                      {s.value}
                    </p>
                    <p className="text-[11px] font-medium text-muted-foreground mt-1">{s.label}</p>
                  </div>
                </div>
              </Panel>
            ))}
          </div>

          {/* ── Usage card ────────────────────────── */}
          <UsageCard usage={usage} history={history} />

          {/* ── Capabilities ──────────────────────── */}
          <Panel className="p-6">
            <p className="text-xs font-display font-semibold text-muted-foreground uppercase tracking-wider mb-4">
              Capabilities
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {features.map((f) => (
                <div
                  key={f.label}
                  className="group rounded-lg border border-border bg-muted/30 hover:bg-muted/60 p-3 transition-colors"
                >
                  <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 mb-3">
                    <f.icon className="h-4 w-4 text-primary/70" />
                  </div>
                  <p className="text-[13px] font-medium text-foreground/80 group-hover:text-foreground transition-colors">
                    {f.label}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{f.desc}</p>
                </div>
              ))}
            </div>
          </Panel>

          {/* ── Tips ──────────────────────────────── */}
          <Panel className="p-6">
            <p className="text-xs font-display font-semibold text-muted-foreground uppercase tracking-wider mb-3">
              Try saying
            </p>
            <div className="flex flex-wrap gap-2">
              {[
                'Search the web for latest AI news',
                'Generate an image of a sunset',
                'What does this document say?',
                'Connect my Gmail',
                'Remind me every day at 9am',
                'Remember that I prefer dark mode',
              ].map((tip) => (
                <span
                  key={tip}
                  className="rounded-lg border border-border bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground hover:text-foreground/70 hover:bg-muted/60 transition-colors cursor-default"
                >
                  {tip}
                </span>
              ))}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="sessions" className="mt-4">
          <SharedBotHistoryTab />
        </TabsContent>

        <TabsContent value="tasks" className="mt-4">
          {cronJobs && cronJobs.length > 0 ? (
            <CronJobsCard jobs={cronJobs} />
          ) : (
            <Panel className="py-12 text-center">
              <Clock className="h-5 w-5 text-muted-foreground/30 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No scheduled tasks yet</p>
              <p className="text-xs text-muted-foreground/60 mt-1">
                Ask your bot "remind me every day at 9am"
              </p>
            </Panel>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ─── Usage Card ────────────────────────────────────────── */

type UsageData = Awaited<ReturnType<typeof sharedBotApi.getUsage>>;
type HistoryData = Awaited<ReturnType<typeof sharedBotApi.getUsageHistory>>;

function UsageCard({
  usage,
  history,
}: {
  usage: UsageData | undefined;
  history: HistoryData | undefined;
}) {
  const queryClient = useQueryClient();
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
        void queryClient.invalidateQueries({ queryKey: ['shared-bot-usage'] });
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
    <Panel className="p-6 space-y-6">
      {/* Donut + cost */}
      {usage && (
        <div className="flex items-center gap-6">
          <DonutProgress percent={usage.usagePercent} />
          <div className="space-y-1">
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-2xl font-display font-bold tabular-nums ${
                  usage.usagePercent >= 100
                    ? 'text-destructive'
                    : usage.usagePercent >= 80
                      ? 'text-primary'
                      : 'text-foreground'
                }`}
              >
                ${usage.estimatedCostUsd.toFixed(2)}
              </span>
              <span className="text-sm text-muted-foreground">
                / ${baseLimit}
                {usage.bonusLimitUsd > 0 && (
                  <span className="text-primary ml-1">+${usage.bonusLimitUsd}</span>
                )}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">Current billing period</p>
          </div>
        </div>
      )}

      {/* Token pills */}
      {usage && (usage.inputTokens > 0 || usage.outputTokens > 0) && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Input', value: formatTokens(usage.inputTokens) },
            { label: 'Output', value: formatTokens(usage.outputTokens) },
            { label: 'Messages', value: String(usage.messageCount) },
          ].map((t) => (
            <div key={t.label} className="rounded-lg bg-muted/50 px-3 py-2.5 text-center">
              <p className="text-sm font-display font-semibold tabular-nums text-foreground/80">
                {t.value}
              </p>
              <p className="text-[9px] text-muted-foreground mt-0.5 uppercase tracking-wider">
                {t.label}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Chart */}
      {!history || history.length === 0 || !hasNonZeroCost ? (
        <div className="h-20 w-full flex items-center justify-center rounded-lg border border-dashed border-border">
          <span className="text-xs text-muted-foreground">
            Chart appears after your first conversation
          </span>
        </div>
      ) : (
        <div className="h-28 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <defs>
                <linearGradient id="primaryAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.2} />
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
                cursor={{ stroke: 'hsl(var(--primary) / 0.2)', strokeDasharray: '4 4' }}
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
                fill="url(#primaryAreaGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Top-up */}
      {hasSub && (
        <div className="pt-4 border-t border-border space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Add credits
            </p>
            {card && (
              <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                <CreditCard className="h-3 w-3" />
                {card.brand} ****{card.last4}
              </span>
            )}
          </div>
          {topupError && <p className="text-xs text-destructive">{topupError}</p>}
          {topupSuccess && (
            <p className="text-xs text-primary flex items-center gap-1">
              <Check className="h-3 w-3" />${topupSuccess} added
            </p>
          )}
          <div className="flex gap-2">
            {([5, 10, 20] as const).map((amount) => (
              <Button
                key={amount}
                variant="outline"
                size="sm"
                className="text-xs hover:text-primary hover:border-primary/30"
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

      {/* Subscription */}
      {usage?.subscription && (
        <div className="pt-4 border-t border-border flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-foreground/80">$15/mo</span>
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {usage.subscription.cancelAtPeriodEnd
                ? `Cancels ${new Date(usage.subscription.cancelAt ?? usage.subscription.currentPeriodEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                : `${Math.max(0, Math.ceil((new Date(usage.subscription.currentPeriodEnd).getTime() - Date.now()) / 86400000))}d left`}
            </span>
          </div>
          <button
            className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1 transition-colors"
            disabled={portalMutation.isPending}
            onClick={handleManage}
          >
            {portalMutation.isPending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <>
                Manage <ExternalLink className="h-3 w-3" />
              </>
            )}
          </button>
        </div>
      )}
    </Panel>
  );
}

/* ─── Cron Jobs Card ────────────────────────────────────── */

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
    <Panel className="p-6">
      <p className="text-xs font-display font-semibold text-muted-foreground uppercase tracking-wider mb-4">
        Scheduled Tasks
      </p>
      <div className="space-y-2">
        {jobs.map((job) => (
          <div
            key={job.id}
            className="flex items-center justify-between rounded-lg border border-border p-3 gap-3"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <Clock
                className={`h-4 w-4 shrink-0 ${job.enabled ? 'text-primary/60' : 'text-muted-foreground/30'}`}
              />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-foreground/80 truncate">
                  {job.name || job.prompt?.slice(0, 50) || 'Unnamed task'}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {job.schedule || job.expression}
                </p>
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
                className="h-7 w-7 text-muted-foreground/30 hover:text-destructive"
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
      <p className="text-[10px] text-muted-foreground/50 mt-4">
        Create tasks by chatting — say "remind me every day at 9am to check email"
      </p>
    </Panel>
  );
}
