import { type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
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
} from 'lucide-react';
import { AreaChart, Area, Tooltip, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { sharedBotApi } from '@/lib/api-client';

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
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
                ${(usage?.estimatedCostUsd ?? 0).toFixed(4)}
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

      {/* Usage chart */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Usage</CardTitle>
        </CardHeader>
        <CardContent>
          {!history || history.length === 0 ? (
            <div className="h-[120px] w-full flex items-center justify-center rounded-lg border border-dashed border-border">
              <span className="text-xs text-muted-foreground">
                Usage data will appear after your first conversation
              </span>
            </div>
          ) : (
            <div className="h-[160px] w-full">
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
                    formatter={(value: number | undefined) => [
                      `$${(value ?? 0).toFixed(4)}`,
                      'Cost',
                    ]}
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
        </CardContent>
      </Card>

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
    </div>
  );
}
