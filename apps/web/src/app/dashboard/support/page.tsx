'use client';

import { Rocket, CreditCard, Gauge, DollarSign, Cpu, ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';

function KbArticle({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <details className="group rounded-lg border border-border bg-card">
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 font-medium">
        {icon}
        {title}
        <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-border px-4 py-4 text-sm text-muted-foreground space-y-3">
        {children}
      </div>
    </details>
  );
}

export default function SupportPage() {
  return (
    <>
      <DashboardHeader title="Support" />
      <div className="p-6">
        <h1 className="mb-6 text-2xl font-bold tracking-tight md:text-3xl">Knowledge Base</h1>

        <div className="space-y-3">
          <KbArticle
            icon={<Rocket className="h-4 w-4 text-muted-foreground" />}
            title="Getting Started"
          >
            <p>
              StartClaw lets you deploy AI-powered chatbots to Telegram and Discord in one click. No
              coding required — just configure and deploy.
            </p>

            <div>
              <p className="font-medium text-foreground mb-1">Quick start</p>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>Sign up with Google or email</li>
                <li>Click &quot;Deploy New Bot&quot; on the dashboard</li>
                <li>Choose a platform (Telegram or Discord) and paste your bot token</li>
                <li>Select an AI model and optionally set a system prompt</li>
                <li>Subscribe to activate your bot ($50/mo per bot)</li>
                <li>Your bot is live — start chatting!</li>
              </ol>
            </div>

            <div>
              <p className="font-medium text-foreground mb-1">Getting a bot token</p>
              <ul className="list-disc list-inside space-y-0.5">
                <li>
                  <strong className="text-foreground">Telegram:</strong> Message @BotFather, use
                  /newbot, and copy the token
                </li>
                <li>
                  <strong className="text-foreground">Discord:</strong> Create an app at
                  discord.com/developers, add a bot, and copy the token
                </li>
              </ul>
            </div>
          </KbArticle>

          <KbArticle
            icon={<CreditCard className="h-4 w-4 text-muted-foreground" />}
            title="Billing & Subscriptions"
          >
            <p>
              Each bot requires its own subscription at{' '}
              <strong className="text-foreground">$50/month</strong>, billed through Stripe.
            </p>

            <div>
              <p className="font-medium text-foreground mb-1">Subscription details</p>
              <ul className="list-disc list-inside space-y-0.5">
                <li>Billed monthly — renews automatically</li>
                <li>Each bot has its own independent subscription</li>
                <li>Cancel anytime — your bot stays active until the end of the billing period</li>
                <li>Manage your subscription via the &quot;Manage&quot; button on your bot card</li>
              </ul>
            </div>

            <div>
              <p className="font-medium text-foreground mb-1">Stripe Customer Portal</p>
              <p>
                Click &quot;Manage&quot; on any bot card to open the Stripe Customer Portal, where
                you can update payment methods, view invoices, and cancel subscriptions.
              </p>
            </div>
          </KbArticle>

          <KbArticle
            icon={<Gauge className="h-4 w-4 text-muted-foreground" />}
            title="Usage Limits"
          >
            <p>
              Each bot includes a{' '}
              <strong className="text-foreground">$15/month AI usage limit</strong>. Usage is
              tracked based on the number of tokens your bot processes.
            </p>

            <div>
              <p className="font-medium text-foreground mb-1">How it works</p>
              <ul className="list-disc list-inside space-y-0.5">
                <li>Usage is displayed on your bot card as a dollar amount and percentage</li>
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
              <p className="font-medium text-foreground mb-1">Exceeding the limit</p>
              <p>
                If your bot is stopped due to hitting the limit, you can purchase top-up credits
                (+$5, +$10, or +$20) to resume immediately. See the &quot;Top-Up Credits&quot;
                section below.
              </p>
            </div>
          </KbArticle>

          <KbArticle
            icon={<DollarSign className="h-4 w-4 text-muted-foreground" />}
            title="Top-Up Credits"
          >
            <p>
              When your bot approaches or hits the $15/month usage limit, you can purchase one-time
              top-up credit packs to extend it.
            </p>

            <div>
              <p className="font-medium text-foreground mb-1">Available packs</p>
              <ul className="list-disc list-inside space-y-0.5">
                <li>+$5 — $5.00 one-time</li>
                <li>+$10 — $10.00 one-time</li>
                <li>+$20 — $20.00 one-time</li>
              </ul>
            </div>

            <div>
              <p className="font-medium text-foreground mb-1">How it works</p>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>
                  When usage reaches 80% (or bot is stopped), top-up buttons appear on your bot card
                </li>
                <li>Click +$5, +$10, or +$20 to open Stripe Checkout</li>
                <li>Complete the one-time payment</li>
                <li>Your limit increases immediately (e.g. $15 + $10 bonus = $25 total)</li>
                <li>If your bot was stopped, it auto-restarts after purchase</li>
              </ol>
            </div>

            <div>
              <p className="font-medium text-foreground mb-1">Important details</p>
              <ul className="list-disc list-inside space-y-0.5">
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
          >
            <p>
              StartClaw supports leading AI models from three providers. Choose the best fit for
              your bot&apos;s needs when deploying.
            </p>

            <div>
              <p className="font-medium text-foreground mb-1">Available models</p>
              <ul className="list-disc list-inside space-y-0.5">
                <li>
                  <strong className="text-foreground">Claude</strong> (Anthropic) — Best for nuanced
                  conversations, long-form content, and safety-focused applications
                </li>
                <li>
                  <strong className="text-foreground">GPT</strong> (OpenAI) — Versatile
                  general-purpose model, great for a wide range of tasks
                </li>
                <li>
                  <strong className="text-foreground">Gemini</strong> (Google) — Cost-effective
                  option with strong multilingual capabilities
                </li>
              </ul>
            </div>

            <div>
              <p className="font-medium text-foreground mb-1">Cost per model</p>
              <p>
                Different models have different token costs, which affects how quickly you use your
                $15 monthly limit:
              </p>
              <ul className="list-disc list-inside space-y-0.5 mt-1">
                <li>
                  <strong className="text-foreground">Claude:</strong> $3.00 / $15.00 per 1M tokens
                  (input / output)
                </li>
                <li>
                  <strong className="text-foreground">GPT:</strong> $0.15 / $0.60 per 1M tokens
                  (input / output)
                </li>
                <li>
                  <strong className="text-foreground">Gemini:</strong> $0.075 / $0.30 per 1M tokens
                  (input / output)
                </li>
              </ul>
            </div>

            <div>
              <p className="font-medium text-foreground mb-1">Choosing a model</p>
              <p>
                If you want the most conversations per dollar, choose Gemini or GPT. If quality and
                nuance matter most, choose Claude. You can change models by deploying a new bot.
              </p>
            </div>
          </KbArticle>
        </div>
      </div>
    </>
  );
}
