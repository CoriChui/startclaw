import { useState, type ReactNode } from 'react';
import {
  Rocket,
  CreditCard,
  Gauge,
  DollarSign,
  Cpu,
  ChevronDown,
  FileText,
  Clock,
  Search,
} from 'lucide-react';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { Input } from '@/components/ui/input';

function KbArticle({
  icon,
  title,
  children,
  visible,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  visible: boolean;
}) {
  if (!visible) return null;

  return (
    <details className="group rounded-xl border border-border/60 bg-card transition-colors hover:border-border">
      <summary className="flex cursor-pointer select-none items-center gap-3 px-5 py-4 text-[15px] font-semibold tracking-tight text-foreground">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
          {icon}
        </span>
        <span className="flex-1">{title}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div className="overflow-hidden border-t border-border/40 px-5 py-5 text-sm leading-relaxed text-muted-foreground">
        <div className="space-y-4">{children}</div>
      </div>
    </details>
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <p className="text-[13px] font-semibold uppercase tracking-wide text-foreground">{children}</p>
  );
}

export default function SupportPage() {
  const [query, setQuery] = useState('');
  const q = query.toLowerCase().trim();

  const match = (title: string) => !q || title.toLowerCase().includes(q);

  const articles = [
    'Getting Started',
    'Billing & Subscriptions',
    'Usage Limits',
    'Top-Up Credits',
    'Supported AI Models',
    'Workspace Files',
    'Scheduled Tasks',
  ];

  const hasResults = articles.some((t) => match(t));

  return (
    <>
      <DashboardHeader title="Support" />
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Knowledge Base</h1>
          <p className="mt-2 text-base text-muted-foreground">
            Everything you need to know about deploying and managing your AI bots.
          </p>
        </div>

        <div className="relative mb-8">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="text"
            placeholder="Search articles..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-10 pl-9"
          />
        </div>

        {!hasResults && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Search className="mb-3 h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm font-medium text-foreground">No articles found</p>
            <p className="mt-1 text-sm text-muted-foreground">Try a different search term.</p>
          </div>
        )}

        <div className="space-y-3">
          <KbArticle
            icon={<Rocket className="h-4 w-4 text-muted-foreground" />}
            title="Getting Started"
            visible={match('Getting Started')}
          >
            <p>
              StartClaw lets you deploy AI-powered chatbots to Telegram, Discord, and Slack in one
              click. No coding required — just configure and deploy.
            </p>

            <div>
              <SectionHeading>Quick start</SectionHeading>
              <ol className="mt-2 list-decimal list-inside space-y-1">
                <li>Sign up with Google</li>
                <li>Click &quot;Deploy New Bot&quot; on the dashboard</li>
                <li>Choose a platform and provide the required credentials</li>
                <li>Select an AI model and optionally set a system prompt</li>
                <li>Subscribe to activate your bot ($15/mo per bot)</li>
                <li>Your bot is live — start chatting!</li>
              </ol>
            </div>

            <div>
              <SectionHeading>Platform setup</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>
                  <strong className="text-foreground">Telegram:</strong> Message @BotFather, use
                  /newbot, and copy the token. Optionally set an Owner Chat ID to restrict bot
                  access to your account only.
                </li>
                <li>
                  <strong className="text-foreground">Discord:</strong> Create an app at
                  discord.com/developers, add a bot, and copy the token
                </li>
                <li>
                  <strong className="text-foreground">Slack:</strong> Create a Slack app, enable
                  Socket Mode, generate an App-Level Token (xapp-...), and paste it during setup
                </li>
              </ul>
            </div>
          </KbArticle>

          <KbArticle
            icon={<CreditCard className="h-4 w-4 text-muted-foreground" />}
            title="Billing & Subscriptions"
            visible={match('Billing & Subscriptions')}
          >
            <p>
              Each bot requires its own subscription at{' '}
              <strong className="text-foreground">$15/month</strong> (includes $3 in AI token
              credits), billed through Stripe.
            </p>

            <div>
              <SectionHeading>Subscription details</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>Billed monthly — renews automatically</li>
                <li>Each bot has its own independent subscription</li>
                <li>Cancel anytime — your bot stays active until the end of the billing period</li>
                <li>
                  Manage your subscription via the &quot;Manage&quot; link in the bot&apos;s
                  Overview tab
                </li>
              </ul>
            </div>

            <div>
              <SectionHeading>Promo codes</SectionHeading>
              <p className="mt-2">
                If you have a promo code, enter it on the Stripe checkout page to apply a discount.
                The discount applies to your subscription for the specified duration.
              </p>
            </div>

            <div>
              <SectionHeading>Stripe Customer Portal</SectionHeading>
              <p className="mt-2">
                Click &quot;Manage&quot; in the bot Overview tab to open the Stripe Customer Portal,
                where you can update payment methods, view invoices, and cancel subscriptions.
              </p>
            </div>
          </KbArticle>

          <KbArticle
            icon={<Gauge className="h-4 w-4 text-muted-foreground" />}
            title="Usage Limits"
            visible={match('Usage Limits')}
          >
            <p>
              Each bot includes{' '}
              <strong className="text-foreground">$3/month in AI token credits</strong>. Usage is
              tracked based on the number of tokens your bot processes.
            </p>

            <div>
              <SectionHeading>How it works</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>
                  Usage is displayed on your bot&apos;s Overview tab as a dollar amount and
                  percentage
                </li>
                <li>
                  At <strong className="text-foreground">80%</strong> usage, you receive a warning
                  notification
                </li>
                <li>
                  At <strong className="text-foreground">100%</strong>, your bot is automatically
                  stopped
                </li>
                <li>Usage resets to $0 at the start of each billing period</li>
              </ul>
            </div>

            <div>
              <SectionHeading>Exceeding the limit</SectionHeading>
              <p className="mt-2">
                If your bot is stopped due to hitting the limit, you can purchase top-up credits
                (+$5, +$10, or +$20) to resume immediately. See the &quot;Top-Up Credits&quot;
                section below.
              </p>
            </div>
          </KbArticle>

          <KbArticle
            icon={<DollarSign className="h-4 w-4 text-muted-foreground" />}
            title="Top-Up Credits"
            visible={match('Top-Up Credits')}
          >
            <p>
              Purchase one-time top-up credit packs at any time to extend your bot&apos;s token
              budget.
            </p>

            <div>
              <SectionHeading>Available packs</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>+$5 — $5.00 one-time</li>
                <li>+$10 — $10.00 one-time</li>
                <li>+$20 — $20.00 one-time</li>
              </ul>
            </div>

            <div>
              <SectionHeading>How it works</SectionHeading>
              <ol className="mt-2 list-decimal list-inside space-y-1">
                <li>Top-up buttons are always available in the bot&apos;s Overview tab</li>
                <li>Click +$5, +$10, or +$20 to open Stripe Checkout</li>
                <li>Complete the one-time payment</li>
                <li>Your limit increases immediately (e.g. $3 + $10 bonus = $13 total)</li>
                <li>If your bot was stopped, it auto-restarts after purchase</li>
              </ol>
            </div>

            <div>
              <SectionHeading>Important details</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>Credits are per-bot — they apply only to the bot you purchased them for</li>
                <li>You can buy multiple top-ups in the same billing period</li>
                <li>Bonus credits reset to $0 at the start of each billing period</li>
                <li>An active subscription is required to purchase top-ups</li>
              </ul>
            </div>
          </KbArticle>

          <KbArticle
            icon={<Cpu className="h-4 w-4 text-muted-foreground" />}
            title="Supported AI Models"
            visible={match('Supported AI Models')}
          >
            <p>
              StartClaw supports leading AI models from multiple providers. Choose the best fit for
              your bot&apos;s needs when deploying.
            </p>

            <div>
              <SectionHeading>Available models</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>
                  <strong className="text-foreground">Claude</strong> (Anthropic) — Best for nuanced
                  conversations, long-form content, and safety-focused applications
                </li>
                <li>
                  <strong className="text-foreground">GPT</strong> (OpenAI) — Versatile
                  general-purpose model, great for a wide range of tasks
                </li>
                <li>
                  <strong className="text-foreground">Gemini</strong> (Google) — Strong multilingual
                  capabilities and multimodal support
                </li>
                <li>
                  <strong className="text-foreground">DeepSeek</strong> — Cost-effective model with
                  strong reasoning capabilities
                </li>
              </ul>
            </div>

            <div>
              <SectionHeading>Cost per model</SectionHeading>
              <p className="mt-2">
                Different models have different token costs, which affects how quickly you use your
                $3 included token budget. More cost-effective models like DeepSeek and Gemini give
                you more conversations per dollar, while Claude excels in quality and nuance.
              </p>
            </div>

            <div>
              <SectionHeading>Choosing a model</SectionHeading>
              <p className="mt-2">
                You can change your model at any time in the bot Settings tab. Experiment to find
                the best balance of quality and cost for your use case.
              </p>
            </div>
          </KbArticle>

          <KbArticle
            icon={<FileText className="h-4 w-4 text-muted-foreground" />}
            title="Workspace Files"
            visible={match('Workspace Files')}
          >
            <p>
              Customize your bot&apos;s personality and knowledge through the Settings tab. Your bot
              uses three workspace files behind the scenes.
            </p>

            <div>
              <SectionHeading>Editable in Settings</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>
                  <strong className="text-foreground">Bot Instructions</strong> — The main system
                  prompt that tells your bot what to do and how to behave
                </li>
                <li>
                  <strong className="text-foreground">Personality</strong> — Defines your bot&apos;s
                  tone, style, and boundaries (saved as IDENTITY.md)
                </li>
                <li>
                  <strong className="text-foreground">Business Context</strong> — Give your bot
                  context about you or your business — product info, FAQs, pricing (saved as
                  USER.md)
                </li>
              </ul>
            </div>

            <div>
              <SectionHeading>Tips</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>
                  Use Personality to set a consistent persona like &quot;friendly and concise&quot;
                  or &quot;never discuss competitors&quot;
                </li>
                <li>
                  Put product info, pricing tables, or FAQs in Business Context so your bot can
                  reference them
                </li>
                <li>Changes take effect after the bot restarts</li>
              </ul>
            </div>
          </KbArticle>

          <KbArticle
            icon={<Clock className="h-4 w-4 text-muted-foreground" />}
            title="Scheduled Tasks"
            visible={match('Scheduled Tasks')}
          >
            <p>
              Scheduled tasks let your bot perform actions automatically on a recurring schedule —
              like sending daily summaries or periodic reminders.
            </p>

            <div>
              <SectionHeading>How it works</SectionHeading>
              <ol className="mt-2 list-decimal list-inside space-y-1">
                <li>Open your bot and go to the Tasks tab</li>
                <li>Click &quot;New Task&quot; to create a scheduled task</li>
                <li>Set the schedule using a cron expression (e.g. every day at 9 AM)</li>
                <li>Write a prompt describing what the bot should do when triggered</li>
                <li>The bot will execute the task automatically at the scheduled time</li>
              </ol>
            </div>

            <div>
              <SectionHeading>Use cases</SectionHeading>
              <ul className="mt-2 list-disc list-inside space-y-1">
                <li>Daily news digests or market summaries</li>
                <li>Periodic reminders or check-ins</li>
                <li>Scheduled content posting</li>
                <li>Regular data collection or reporting</li>
              </ul>
            </div>
          </KbArticle>
        </div>
      </div>
    </>
  );
}
