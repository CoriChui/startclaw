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

/* ─── Glass panel wrapper ───────────────────────────────── */

function Glass({
  children,
  className = '',
  glow,
}: {
  children: React.ReactNode;
  className?: string;
  glow?: 'emerald' | 'cyan' | 'none';
}) {
  const glowClass =
    glow === 'emerald'
      ? 'before:absolute before:inset-0 before:rounded-2xl before:bg-emerald-500/[0.03] before:blur-xl before:-z-10'
      : glow === 'cyan'
        ? 'before:absolute before:inset-0 before:rounded-2xl before:bg-cyan-500/[0.03] before:blur-xl before:-z-10'
        : '';
  return (
    <div
      className={`relative rounded-2xl border border-white/[0.06] bg-white/[0.02] backdrop-blur-sm ${glowClass} ${className}`}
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
          className="text-white/[0.04]"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#donutGrad)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-1000 ease-out"
        />
        <defs>
          <linearGradient id="donutGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#06b6d4" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-base font-bold leading-none text-white/90 tabular-nums">
          {clamped.toFixed(0)}%
        </span>
        <span className="text-[9px] text-white/30 mt-0.5">used</span>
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
    accent: 'from-cyan-400/20 to-blue-400/20',
  },
  {
    icon: Image,
    label: 'Image Generation',
    desc: 'Create images from text',
    accent: 'from-violet-400/20 to-purple-400/20',
  },
  {
    icon: FileText,
    label: 'File Analysis',
    desc: 'Read documents & spreadsheets',
    accent: 'from-amber-400/20 to-orange-400/20',
  },
  {
    icon: Mail,
    label: 'App Integrations',
    desc: 'Gmail, Slack, Google Drive',
    accent: 'from-emerald-400/20 to-teal-400/20',
  },
  {
    icon: Clock,
    label: 'Scheduled Tasks',
    desc: 'Reminders & recurring jobs',
    accent: 'from-rose-400/20 to-pink-400/20',
  },
  {
    icon: Brain,
    label: 'Long-term Memory',
    desc: 'Remembers your preferences',
    accent: 'from-indigo-400/20 to-blue-400/20',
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
      <Glass className="p-4 flex items-center justify-between" glow="emerald">
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center">
            <div className="absolute inset-0 rounded-full bg-emerald-500/10 animate-ping [animation-duration:3s]" />
            <div className="relative h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.6)]" />
          </div>
          <div>
            <p className="text-[14px] font-medium text-white/90">Your assistant is active</p>
            <p className="text-[12px] text-white/35">Ready in Telegram</p>
          </div>
        </div>
        <a
          href={telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13px] font-medium text-white transition-all duration-300 hover:shadow-[0_0_20px_rgba(16,185,129,0.15)]"
          style={{ background: 'linear-gradient(135deg, #10b981, #06b6d4)' }}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open in Telegram
        </a>
      </Glass>

      {/* ── Tabs ──────────────────────────────────── */}
      <Tabs defaultValue="overview">
        <TabsList className="bg-white/[0.03] border border-white/[0.06]">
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
                color: 'text-cyan-400',
              },
              {
                label: 'Usage',
                value: `$${(usage?.estimatedCostUsd ?? 0).toFixed(2)}`,
                icon: TrendingUp,
                color: 'text-emerald-400',
              },
              {
                label: 'Input',
                value: formatTokens(usage?.inputTokens ?? 0),
                icon: Sparkles,
                color: 'text-violet-400',
              },
              {
                label: 'Output',
                value: formatTokens(usage?.outputTokens ?? 0),
                icon: Sparkles,
                color: 'text-amber-400',
              },
            ].map((s) => (
              <Glass key={s.label} className="p-4">
                <div className="flex items-center gap-3">
                  <s.icon className={`h-4 w-4 ${s.color} opacity-60`} />
                  <div>
                    <p className="text-[17px] font-semibold text-white/90 tabular-nums leading-none">
                      {s.value}
                    </p>
                    <p className="text-[11px] text-white/30 mt-1">{s.label}</p>
                  </div>
                </div>
              </Glass>
            ))}
          </div>

          {/* ── Usage card ────────────────────────── */}
          <UsageCard usage={usage} history={history} />

          {/* ── Capabilities ──────────────────────── */}
          <Glass className="p-5 sm:p-6">
            <p className="text-[13px] font-medium text-white/50 mb-4">What your assistant can do</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {features.map((f) => (
                <div
                  key={f.label}
                  className="group rounded-xl border border-white/[0.04] bg-white/[0.01] hover:bg-white/[0.03] p-3.5 transition-all duration-300"
                >
                  <div
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br ${f.accent} mb-2.5`}
                  >
                    <f.icon className="h-4 w-4 text-white/70" />
                  </div>
                  <p className="text-[13px] font-medium text-white/75 group-hover:text-white/90 transition-colors">
                    {f.label}
                  </p>
                  <p className="text-[11px] text-white/25 mt-0.5">{f.desc}</p>
                </div>
              ))}
            </div>
          </Glass>

          {/* ── Tips ──────────────────────────────── */}
          <Glass className="p-5 sm:p-6">
            <p className="text-[13px] font-medium text-white/50 mb-3">Try saying</p>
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
                  className="rounded-full border border-white/[0.06] bg-white/[0.02] px-3.5 py-1.5 text-[11px] text-white/30 hover:text-white/50 hover:border-white/[0.1] transition-all duration-300 cursor-default"
                >
                  {tip}
                </span>
              ))}
            </div>
          </Glass>
        </TabsContent>

        <TabsContent value="sessions" className="mt-5">
          <SharedBotHistoryTab />
        </TabsContent>

        <TabsContent value="tasks" className="mt-5">
          {cronJobs && cronJobs.length > 0 ? (
            <CronJobsCard jobs={cronJobs} />
          ) : (
            <Glass className="py-12 text-center">
              <Clock className="h-5 w-5 text-white/15 mx-auto mb-3" />
              <p className="text-[13px] text-white/30">No scheduled tasks yet</p>
              <p className="text-[11px] text-white/15 mt-1">
                Ask your bot "remind me every day at 9am"
              </p>
            </Glass>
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
    <Glass className="p-5 sm:p-6 space-y-5" glow="cyan">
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
                      : 'text-white/90'
                }`}
              >
                ${usage.estimatedCostUsd.toFixed(2)}
              </span>
              <span className="text-[13px] text-white/25">
                / ${baseLimit}
                {usage.bonusLimitUsd > 0 && (
                  <span className="text-emerald-400/70 ml-1">+${usage.bonusLimitUsd}</span>
                )}
              </span>
            </div>
            <p className="text-[11px] text-white/25">Current billing period</p>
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
              className="rounded-xl bg-white/[0.02] border border-white/[0.04] px-3 py-2.5 text-center"
            >
              <p className="text-[13px] font-semibold tabular-nums text-white/70">{t.value}</p>
              <p className="text-[9px] text-white/20 mt-0.5 uppercase tracking-wider">{t.label}</p>
            </div>
          ))}
        </div>
      )}

      {/* Chart */}
      {!history || history.length === 0 || !hasNonZeroCost ? (
        <div className="h-[80px] w-full flex items-center justify-center rounded-xl border border-dashed border-white/[0.06]">
          <span className="text-[11px] text-white/20">
            Chart appears after your first conversation
          </span>
        </div>
      ) : (
        <div className="h-[120px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <defs>
                <linearGradient id="sharedUsageGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.2)' }}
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
                  backgroundColor: 'rgba(10,12,18,0.95)',
                  border: '1px solid rgba(255,255,255,0.06)',
                  borderRadius: '12px',
                  fontSize: '12px',
                  color: 'rgba(255,255,255,0.7)',
                  padding: '8px 14px',
                  backdropFilter: 'blur(12px)',
                }}
                cursor={{ stroke: 'rgba(255,255,255,0.08)', strokeDasharray: '4 4' }}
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
                stroke="#10b981"
                strokeWidth={2}
                fill="url(#sharedUsageGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Top-up */}
      {hasSub && (
        <div className="pt-4 border-t border-white/[0.04] space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-white/30 uppercase tracking-wider">
              Add credits
            </p>
            {card && (
              <span className="text-[10px] text-white/20 flex items-center gap-1">
                <CreditCard className="h-3 w-3" />
                {card.brand} ****{card.last4}
              </span>
            )}
          </div>
          {topupError && <p className="text-[11px] text-red-400">{topupError}</p>}
          {topupSuccess && (
            <p className="text-[11px] text-emerald-400 flex items-center gap-1">
              <Check className="h-3 w-3" />${topupSuccess} added
            </p>
          )}
          <div className="flex gap-2">
            {([5, 10, 20] as const).map((amount) => (
              <button
                key={amount}
                className="rounded-lg border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05] px-4 py-2 text-[12px] font-medium text-white/50 hover:text-white/80 transition-all duration-300 disabled:opacity-30"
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
        <div className="pt-4 border-t border-white/[0.04] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-[13px] font-medium text-white/60">$15/mo</span>
            <span className="text-[11px] text-white/20 flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {usage.subscription.cancelAtPeriodEnd
                ? `Cancels ${new Date(usage.subscription.cancelAt ?? usage.subscription.currentPeriodEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                : `${Math.max(0, Math.ceil((new Date(usage.subscription.currentPeriodEnd).getTime() - Date.now()) / 86400000))}d left`}
            </span>
          </div>
          <button
            className="text-[11px] text-white/25 hover:text-white/50 flex items-center gap-1 transition-colors"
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
    </Glass>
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
    <Glass className="p-5 sm:p-6">
      <p className="text-[13px] font-medium text-white/50 mb-4">Scheduled Tasks</p>
      <div className="space-y-2">
        {jobs.map((job) => (
          <div
            key={job.id}
            className="flex items-center justify-between rounded-xl border border-white/[0.04] bg-white/[0.01] p-3.5 gap-3"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <Clock
                className={`h-4 w-4 shrink-0 ${job.enabled ? 'text-emerald-400/60' : 'text-white/15'}`}
              />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-white/70 truncate">
                  {job.name || job.prompt?.slice(0, 50) || 'Unnamed task'}
                </p>
                <p className="text-[11px] text-white/20">{job.schedule || job.expression}</p>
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
                className="h-7 w-7 text-white/15 hover:text-red-400"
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
      <p className="text-[10px] text-white/15 mt-4">
        Create tasks by chatting — say "remind me every day at 9am to check email"
      </p>
    </Glass>
  );
}
