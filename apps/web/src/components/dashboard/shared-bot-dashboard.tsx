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

/*
 * Warm palette:
 *   amber-gold  #d4a055 / amber-400
 *   honey       #c4956a / amber-500
 *   terracotta  #c07a5a
 *   sage        #8a9a7b
 *   clay        #a0856e
 *   base        stone-950 / #0c0a09
 */

/* ─── Helpers ───────────────────────────────────────────── */

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/* ─── Warm glass panel ──────────────────────────────────── */

function Panel({
  children,
  className = '',
  glow,
}: {
  children: React.ReactNode;
  className?: string;
  glow?: boolean;
}) {
  return (
    <div
      className={`relative rounded-2xl border border-amber-900/[0.12] bg-gradient-to-b from-stone-900/40 to-stone-950/60 ${glow ? 'shadow-[0_0_40px_rgba(212,160,85,0.04)]' : ''} ${className}`}
    >
      {children}
    </div>
  );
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
          stroke="currentColor"
          className="text-amber-900/15"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#donutWarm)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-1000 ease-out"
        />
        <defs>
          <linearGradient id="donutWarm" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#d4a055" />
            <stop offset="100%" stopColor="#c4956a" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-base font-bold leading-none text-amber-100/90 tabular-nums">
          {clamped.toFixed(0)}%
        </span>
        <span className="text-[9px] text-stone-500 mt-0.5">used</span>
      </div>
    </div>
  );
}

/* ─── Features ──────────────────────────────────────────── */

const features = [
  {
    icon: Globe,
    label: 'Web Browsing',
    desc: 'Search & extract any website',
    accent: 'bg-sky-900/30 text-sky-300/70',
  },
  {
    icon: Image,
    label: 'Image Generation',
    desc: 'Create images from text',
    accent: 'bg-violet-900/30 text-violet-300/70',
  },
  {
    icon: FileText,
    label: 'Documents',
    desc: 'Read PDFs & spreadsheets',
    accent: 'bg-amber-900/30 text-amber-300/70',
  },
  {
    icon: Mail,
    label: 'App Integrations',
    desc: 'Gmail, Slack, Google Drive',
    accent: 'bg-emerald-900/30 text-emerald-300/70',
  },
  {
    icon: Clock,
    label: 'Scheduled Tasks',
    desc: 'Reminders & recurring jobs',
    accent: 'bg-rose-900/30 text-rose-300/70',
  },
  {
    icon: Brain,
    label: 'Long-term Memory',
    desc: 'Remembers your preferences',
    accent: 'bg-indigo-900/30 text-indigo-300/70',
  },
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
    <div className="p-4 sm:p-6 space-y-5 max-w-4xl mx-auto">
      {/* ── Status bar ────────────────────────────── */}
      <Panel className="p-4 flex items-center justify-between" glow>
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center">
            <div className="absolute inset-0 rounded-full bg-amber-500/8 animate-ping [animation-duration:3s]" />
            <div className="relative h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_12px_rgba(212,160,85,0.5)]" />
          </div>
          <div>
            <p className="text-[14px] font-medium text-stone-100">Your assistant is active</p>
            <p className="text-[12px] text-stone-500">Ready in Telegram</p>
          </div>
        </div>
        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13px] font-medium text-stone-900 transition-all duration-300 hover:brightness-110"
          style={{ background: 'linear-gradient(135deg, #d4a055, #c4956a)' }}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open in Telegram
        </a>
      </Panel>

      {/* ── Tabs ──────────────────────────────────── */}
      <Tabs defaultValue="overview">
        <TabsList className="bg-stone-900/50 border border-amber-900/10">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="sessions">Sessions</TabsTrigger>
          <TabsTrigger value="tasks">Tasks</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-5 space-y-5">
          {/* ── Stat pills ────────────────────────── */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              {
                label: 'Messages',
                value: usage?.messageCount ?? 0,
                icon: MessageCircle,
                color: 'text-amber-400/70',
              },
              {
                label: 'Usage',
                value: `$${(usage?.estimatedCostUsd ?? 0).toFixed(2)}`,
                icon: TrendingUp,
                color: 'text-emerald-400/70',
              },
              {
                label: 'Input',
                value: formatTokens(usage?.inputTokens ?? 0),
                icon: Sparkles,
                color: 'text-sky-400/70',
              },
              {
                label: 'Output',
                value: formatTokens(usage?.outputTokens ?? 0),
                icon: Sparkles,
                color: 'text-violet-400/70',
              },
            ].map((s) => (
              <Panel key={s.label} className="p-4">
                <div className="flex items-center gap-3">
                  <s.icon className={`h-4 w-4 ${s.color}`} />
                  <div>
                    <p className="text-[17px] font-semibold text-stone-100 tabular-nums leading-none">
                      {s.value}
                    </p>
                    <p className="text-[11px] text-stone-500 mt-1">{s.label}</p>
                  </div>
                </div>
              </Panel>
            ))}
          </div>

          {/* ── Usage card ────────────────────────── */}
          <UsageCard usage={usage} history={history} />

          {/* ── Capabilities ──────────────────────── */}
          <Panel className="p-5 sm:p-6">
            <p className="text-[13px] font-medium text-stone-400 mb-4">
              What your assistant can do
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {features.map((f) => (
                <div
                  key={f.label}
                  className="group rounded-xl border border-amber-900/[0.08] bg-stone-900/30 hover:bg-stone-900/50 p-3.5 transition-all duration-300"
                >
                  <div
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${f.accent} mb-2.5`}
                  >
                    <f.icon className="h-4 w-4" />
                  </div>
                  <p className="text-[13px] font-medium text-stone-300 group-hover:text-stone-100 transition-colors">
                    {f.label}
                  </p>
                  <p className="text-[11px] text-stone-600 mt-0.5">{f.desc}</p>
                </div>
              ))}
            </div>
          </Panel>

          {/* ── Tips ──────────────────────────────── */}
          <Panel className="p-5 sm:p-6">
            <p className="text-[13px] font-medium text-stone-400 mb-3">Try saying</p>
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
                  className="rounded-full border border-amber-900/10 bg-stone-900/40 px-3.5 py-1.5 text-[11px] text-stone-500 hover:text-stone-300 hover:border-amber-900/20 transition-all duration-300 cursor-default"
                >
                  {tip}
                </span>
              ))}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="sessions" className="mt-5">
          <SharedBotHistoryTab />
        </TabsContent>

        <TabsContent value="tasks" className="mt-5">
          {cronJobs && cronJobs.length > 0 ? (
            <CronJobsCard jobs={cronJobs} />
          ) : (
            <Panel className="py-12 text-center">
              <Clock className="h-5 w-5 text-stone-700 mx-auto mb-3" />
              <p className="text-[13px] text-stone-500">No scheduled tasks yet</p>
              <p className="text-[11px] text-stone-600 mt-1">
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
    <Panel className="p-5 sm:p-6 space-y-5" glow>
      {/* Donut + cost */}
      {usage && (
        <div className="flex items-center gap-5">
          <DonutProgress percent={usage.usagePercent} />
          <div className="space-y-1">
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-2xl font-bold tabular-nums ${
                  usage.usagePercent >= 100
                    ? 'text-red-400'
                    : usage.usagePercent >= 80
                      ? 'text-amber-400'
                      : 'text-stone-100'
                }`}
              >
                ${usage.estimatedCostUsd.toFixed(2)}
              </span>
              <span className="text-[13px] text-stone-500">
                / ${baseLimit}
                {usage.bonusLimitUsd > 0 && (
                  <span className="text-amber-500/70 ml-1">+${usage.bonusLimitUsd}</span>
                )}
              </span>
            </div>
            <p className="text-[11px] text-stone-600">Current billing period</p>
          </div>
        </div>
      )}

      {/* Token pills */}
      {usage && (usage.inputTokens > 0 || usage.outputTokens > 0) && (
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'Input', value: formatTokens(usage.inputTokens) },
            { label: 'Output', value: formatTokens(usage.outputTokens) },
            { label: 'Messages', value: String(usage.messageCount) },
          ].map((t) => (
            <div
              key={t.label}
              className="rounded-xl bg-stone-900/50 border border-amber-900/[0.08] px-3 py-2.5 text-center"
            >
              <p className="text-[13px] font-semibold tabular-nums text-stone-300">{t.value}</p>
              <p className="text-[9px] text-stone-600 mt-0.5 uppercase tracking-wider">{t.label}</p>
            </div>
          ))}
        </div>
      )}

      {/* Chart */}
      {!history || history.length === 0 || !hasNonZeroCost ? (
        <div className="h-[80px] w-full flex items-center justify-center rounded-xl border border-dashed border-amber-900/10">
          <span className="text-[11px] text-stone-600">
            Chart appears after your first conversation
          </span>
        </div>
      ) : (
        <div className="h-[120px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <defs>
                <linearGradient id="warmGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#d4a055" stopOpacity={0.2} />
                  <stop offset="100%" stopColor="#d4a055" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: 'rgb(120,113,108)' }}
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
                  backgroundColor: 'rgb(12,10,9)',
                  border: '1px solid rgba(212,160,85,0.12)',
                  borderRadius: '12px',
                  fontSize: '12px',
                  color: 'rgb(214,211,209)',
                  padding: '8px 14px',
                }}
                cursor={{ stroke: 'rgba(212,160,85,0.1)', strokeDasharray: '4 4' }}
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
                stroke="#d4a055"
                strokeWidth={2}
                fill="url(#warmGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Top-up */}
      {hasSub && (
        <div className="pt-4 border-t border-amber-900/[0.08] space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-stone-500 uppercase tracking-wider">
              Add credits
            </p>
            {card && (
              <span className="text-[10px] text-stone-600 flex items-center gap-1">
                <CreditCard className="h-3 w-3" />
                {card.brand} ****{card.last4}
              </span>
            )}
          </div>
          {topupError && <p className="text-[11px] text-red-400">{topupError}</p>}
          {topupSuccess && (
            <p className="text-[11px] text-amber-400 flex items-center gap-1">
              <Check className="h-3 w-3" />${topupSuccess} added
            </p>
          )}
          <div className="flex gap-2">
            {([5, 10, 20] as const).map((amount) => (
              <button
                key={amount}
                className="rounded-lg border border-amber-900/[0.12] bg-stone-900/50 hover:bg-stone-800/60 px-4 py-2 text-[12px] font-medium text-stone-400 hover:text-amber-200 transition-all duration-300 disabled:opacity-30"
                disabled={topupMutation.isPending || instantTopupMutation.isPending}
                onClick={() => handleTopup(amount)}
              >
                {topupMutation.isPending || instantTopupMutation.isPending ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  `+$${amount}`
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Subscription */}
      {usage?.subscription && (
        <div className="pt-4 border-t border-amber-900/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-[13px] font-medium text-stone-300">$15/mo</span>
            <span className="text-[11px] text-stone-600 flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {usage.subscription.cancelAtPeriodEnd
                ? `Cancels ${new Date(usage.subscription.cancelAt ?? usage.subscription.currentPeriodEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                : `${Math.max(0, Math.ceil((new Date(usage.subscription.currentPeriodEnd).getTime() - Date.now()) / 86400000))}d left`}
            </span>
          </div>
          <button
            className="text-[11px] text-stone-500 hover:text-amber-300 flex items-center gap-1 transition-colors"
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
    <Panel className="p-5 sm:p-6">
      <p className="text-[13px] font-medium text-stone-400 mb-4">Scheduled Tasks</p>
      <div className="space-y-2">
        {jobs.map((job) => (
          <div
            key={job.id}
            className="flex items-center justify-between rounded-xl border border-amber-900/[0.08] bg-stone-900/30 p-3.5 gap-3"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <Clock
                className={`h-4 w-4 shrink-0 ${job.enabled ? 'text-amber-400/60' : 'text-stone-700'}`}
              />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-stone-300 truncate">
                  {job.name || job.prompt?.slice(0, 50) || 'Unnamed task'}
                </p>
                <p className="text-[11px] text-stone-600">{job.schedule || job.expression}</p>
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
                className="h-7 w-7 text-stone-700 hover:text-red-400"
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
      <p className="text-[10px] text-stone-700 mt-4">
        Create tasks by chatting — say "remind me every day at 9am to check email"
      </p>
    </Panel>
  );
}
