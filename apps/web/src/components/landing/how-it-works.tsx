import { Brain, KeyRound, Rocket } from 'lucide-react';

const steps = [
  {
    number: '1',
    icon: Brain,
    title: 'Choose AI Model',
    description: 'Pick from Claude, GPT, or Gemini — each optimized for different use cases.',
  },
  {
    number: '2',
    icon: KeyRound,
    title: 'Paste Bot Token',
    description: 'Create a bot via @BotFather on Telegram and paste the token.',
  },
  {
    number: '3',
    icon: Rocket,
    title: 'Deploy',
    description: 'Hit deploy and your AI-powered Telegram bot goes live instantly.',
  },
] as const;

export function HowItWorks() {
  return (
    <section id="how-it-works" className="py-24 px-6">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">How it Works</h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-lg text-muted-foreground">
          Three simple steps to your live AI bot
        </p>

        <div className="relative mt-16 grid grid-cols-1 gap-12 md:grid-cols-3 md:gap-8">
          {/* Connecting line (desktop only) */}
          <div className="absolute left-0 right-0 top-12 hidden h-px bg-border md:block" />

          {steps.map((step) => (
            <div key={step.number} className="relative flex flex-col items-center text-center">
              <div className="relative z-10 mb-6 flex h-24 w-24 items-center justify-center rounded-2xl border border-border bg-card">
                <step.icon className="h-10 w-10 text-primary" />
                <span className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                  {step.number}
                </span>
              </div>
              <h3 className="mb-2 text-lg font-semibold">{step.title}</h3>
              <p className="max-w-xs text-sm text-muted-foreground">{step.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
