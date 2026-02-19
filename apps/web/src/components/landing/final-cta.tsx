import Link from 'next/link';
import { Button } from '@/components/ui/button';

export function FinalCta() {
  return (
    <section className="py-24 px-6">
      <div className="mx-auto max-w-4xl rounded-2xl border border-border bg-gradient-to-b from-primary/5 to-transparent p-12 text-center sm:p-16">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Ready to Deploy Your AI Bot?
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-lg text-muted-foreground">
          Join thousands of builders using StartClaw to power their Telegram bots with AI. Start for
          free — no credit card required.
        </p>
        <Button asChild size="lg" className="mt-8 text-base">
          <Link href="/login">Get Started for Free</Link>
        </Button>
      </div>
    </section>
  );
}
