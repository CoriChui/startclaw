const testimonials = [
  {
    quote:
      'Set up a customer support bot for my Telegram channel in literally 2 minutes. The Claude model handles questions perfectly.',
    name: 'Alex M.',
    role: 'E-commerce Owner',
    initials: 'AM',
  },
  {
    quote:
      'We switched from a custom solution to StartClaw and saved hours of DevOps work every week. The auto-restart feature is a lifesaver.',
    name: 'Sarah K.',
    role: 'Startup CTO',
    initials: 'SK',
  },
  {
    quote:
      'Being able to switch between GPT and Gemini for different bots is amazing. Great pricing too.',
    name: 'David R.',
    role: 'Community Manager',
    initials: 'DR',
  },
] as const;
// Placeholder testimonials — replace with real ones when available

export function Testimonials() {
  return (
    <section className="py-24 px-6">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">
          Loved by Bot Builders
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-lg text-muted-foreground">
          See what our users are saying
        </p>

        <div className="mt-16 grid grid-cols-1 gap-8 md:grid-cols-3">
          {testimonials.map((t) => (
            <div key={t.name} className="flex flex-col rounded-xl border border-border bg-card p-8">
              <p className="flex-1 text-sm leading-relaxed text-muted-foreground">
                &ldquo;{t.quote}&rdquo;
              </p>
              <div className="mt-6 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                  {t.initials}
                </div>
                <div>
                  <p className="text-sm font-medium">{t.name}</p>
                  <p className="text-xs text-muted-foreground">{t.role}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
