import { Bot, Brain, Sparkles } from 'lucide-react';

const models = [
  {
    name: 'Claude',
    provider: 'Anthropic',
    icon: Brain,
    strengths: [
      'Nuanced, thoughtful responses',
      'Strong at following instructions',
      'Excellent safety & alignment',
      'Great for customer support bots',
    ],
  },
  {
    name: 'GPT',
    provider: 'OpenAI',
    icon: Bot,
    strengths: [
      'Versatile general-purpose model',
      'Strong coding & reasoning',
      'Huge ecosystem & plugins',
      'Great for creative & technical bots',
    ],
  },
  {
    name: 'Gemini',
    provider: 'Google',
    icon: Sparkles,
    strengths: [
      'Multimodal capabilities',
      'Fast inference speed',
      'Strong multilingual support',
      'Great for data-driven bots',
    ],
  },
] as const;

export function ModelComparison() {
  return (
    <section id="models" className="py-24 px-6">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">
          Choose Your AI Model
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-lg text-muted-foreground">
          Deploy bots powered by the leading AI models. Switch anytime.
        </p>

        <div className="mt-16 grid grid-cols-1 gap-8 md:grid-cols-3">
          {models.map((model) => (
            <div
              key={model.name}
              className="rounded-xl border border-border bg-card p-8 transition-all hover:border-primary/50 hover:shadow-lg hover:shadow-primary/5"
            >
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                  <model.icon className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold">{model.name}</h3>
                  <p className="text-sm text-muted-foreground">{model.provider}</p>
                </div>
              </div>

              <ul className="space-y-3">
                {model.strengths.map((strength) => (
                  <li
                    key={strength}
                    className="flex items-start gap-2 text-sm text-muted-foreground"
                  >
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    {strength}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
