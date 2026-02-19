import Link from 'next/link';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

const features = [
  'All AI models (Claude, GPT, Gemini)',
  '$15/mo AI usage included',
  'One-click deploy',
  '24/7 uptime & auto-restart',
  'Usage analytics',
  'Telegram & Discord support',
  'Top-up credits available',
];

export function Pricing() {
  return (
    <section id="pricing" className="py-24 px-6">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">
          Simple, Transparent Pricing
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-lg text-muted-foreground">
          One plan. Everything included.
        </p>

        <div className="mx-auto mt-16 max-w-md">
          <div className="relative flex flex-col rounded-xl border border-primary bg-card p-8 shadow-lg shadow-primary/10">
            <h3 className="text-lg font-semibold">Per Bot</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Everything you need to run your AI bot
            </p>

            <div className="mt-6 flex items-baseline gap-1">
              <span className="text-4xl font-bold">$50</span>
              <span className="text-sm text-muted-foreground">/month per bot</span>
            </div>

            <ul className="mt-8 flex-1 space-y-3">
              {features.map((feature) => (
                <li key={feature} className="flex items-start gap-2 text-sm text-muted-foreground">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  {feature}
                </li>
              ))}
            </ul>

            <Button asChild className="mt-8 w-full">
              <Link href="/login">Get Started</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
