'use client';

import { useState, useEffect } from 'react';
import { X, ArrowRight, Globe, Settings, Clock, Activity } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

const STORAGE_KEY = 'startclaw_onboarding_dismissed';

const steps = [
  {
    icon: Globe,
    title: 'Your bot can search the web and browse pages',
    description:
      'Every deployed bot has built-in web search and browser capabilities — no extra setup needed.',
    tab: 'Overview',
  },
  {
    icon: Settings,
    title: 'Customize behavior in Settings',
    description:
      'Switch AI models, adjust the system prompt, and tweak parameters in the Settings tab.',
    tab: 'Settings',
  },
  {
    icon: Clock,
    title: 'Automate with Scheduled Tasks',
    description: 'Set up cron jobs so your bot sends messages or runs actions on a schedule.',
    tab: 'Scheduled Tasks',
  },
  {
    icon: Activity,
    title: 'Track everything in Activity',
    description: 'Monitor conversations, errors, and restarts in the Activity tab.',
    tab: 'Activity',
  },
] as const;

export function OnboardingTips() {
  const [step, setStep] = useState(0);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const wasDismissed = localStorage.getItem(STORAGE_KEY) === 'true';
    setDismissed(wasDismissed);
  }, []);

  if (dismissed) {
    return null;
  }

  const current = steps[step];
  const Icon = current.icon;
  const isLast = step === steps.length - 1;

  function dismiss() {
    localStorage.setItem(STORAGE_KEY, 'true');
    setDismissed(true);
  }

  return (
    <Card className="border-primary/30 bg-primary/5 mb-6">
      <CardContent className="flex items-start gap-4 p-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </div>

        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm">{current.title}</p>
          <p className="text-sm text-muted-foreground mt-0.5">{current.description}</p>

          <div className="flex items-center gap-2 mt-3">
            {!isLast ? (
              <>
                <Button size="sm" variant="outline" onClick={dismiss}>
                  Skip
                </Button>
                <Button size="sm" onClick={() => setStep((s) => s + 1)}>
                  Next
                  <ArrowRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={dismiss}>
                Got it
              </Button>
            )}

            <span className="text-xs text-muted-foreground ml-auto">
              {step + 1} / {steps.length}
            </span>
          </div>
        </div>

        <button
          onClick={dismiss}
          className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Dismiss tips"
        >
          <X className="h-4 w-4" />
        </button>
      </CardContent>
    </Card>
  );
}
