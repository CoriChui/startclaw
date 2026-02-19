import { Zap, Cpu, TrendingUp, Shield } from 'lucide-react';

const features = [
  {
    icon: Zap,
    title: 'One-Click Deploy',
    description: 'Zero to live bot in under 60 seconds. No servers to configure, no code to write.',
  },
  {
    icon: Cpu,
    title: 'Multiple AI Models',
    description:
      'Claude, GPT, and Gemini — pick the best model for your use case and switch anytime.',
  },
  {
    icon: TrendingUp,
    title: 'Auto-Scaling',
    description: 'Handles traffic spikes automatically. Your bot stays fast no matter the load.',
  },
  {
    icon: Shield,
    title: '24/7 Uptime',
    description: 'Always-on infrastructure with auto restarts. Your bot never sleeps.',
  },
] as const;

export function Features() {
  return (
    <section id="features" className="py-24 px-6">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">Features</h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-lg text-muted-foreground">
          Everything you need to run AI-powered Telegram bots
        </p>

        <div className="mt-16 grid grid-cols-1 gap-8 sm:grid-cols-2">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="rounded-xl border border-border bg-card p-8 transition-colors hover:border-primary/50"
            >
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
                <feature.icon className="h-6 w-6 text-primary" />
              </div>
              <h3 className="mb-2 text-lg font-semibold">{feature.title}</h3>
              <p className="text-sm text-muted-foreground">{feature.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
