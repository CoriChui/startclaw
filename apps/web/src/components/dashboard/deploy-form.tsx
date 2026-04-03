import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CreditCard,
  Loader2,
  Sparkles,
  Zap,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  TelegramIcon,
  DiscordIcon,
  WhatsAppIcon,
  SlackIcon,
} from '@/components/icons/platform-icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { useModels, useTemplates, useCreateCheckoutSession } from '@/lib/hooks/use-deployments';
import { ApiClientError, deploymentsApi, whatsappApi } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { CONVERSION_LABELS, trackOnboardingFunnel } from '@/lib/tracking';

/* ─── env / constants ─── */

const WHATSAPP_APP_ID = import.meta.env.VITE_WHATSAPP_APP_ID ?? '';
const WHATSAPP_CONFIG_ID = import.meta.env.VITE_WHATSAPP_CONFIG_ID ?? '';
const EMBEDDED_SIGNUP_ENABLED = Boolean(WHATSAPP_APP_ID && WHATSAPP_CONFIG_ID);
const PRO_PRICE_ID = import.meta.env.VITE_STRIPE_PRO_PRICE_ID ?? '';

/* ─── schema ─── */

const deployFormSchema = z
  .object({
    botName: z.string().min(1, 'Bot name is required').max(64),
    platform: z.enum(['telegram', 'discord', 'whatsapp', 'slack'], {
      required_error: 'Select a platform',
    }),
    platformToken: z.string().min(1, 'Token is required'),
    slackAppToken: z.string().optional().or(z.literal('')),
    whatsappPhoneNumberId: z.string().optional().or(z.literal('')),
    model: z.string().min(1),
    systemPrompt: z.string().max(4000).optional().or(z.literal('')),
    ownerChatId: z.string().optional().or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.platform === 'telegram' && data.ownerChatId && !/^\d{5,15}$/.test(data.ownerChatId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Must be a numeric Telegram user ID',
        path: ['ownerChatId'],
      });
    }
    if (data.platform === 'telegram' && !/^\d+:[A-Za-z0-9_-]+$/.test(data.platformToken)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid Telegram bot token format',
        path: ['platformToken'],
      });
    }
    if (data.platform === 'whatsapp' && !EMBEDDED_SIGNUP_ENABLED) {
      if (!data.whatsappPhoneNumberId || !/^\d+$/.test(data.whatsappPhoneNumberId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Phone Number ID is required (numeric ID from Meta Business Manager)',
          path: ['whatsappPhoneNumberId'],
        });
      }
    }
    if (data.platform === 'slack' && !data.platformToken.startsWith('xoxb-')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Slack Bot Token must start with xoxb-',
        path: ['platformToken'],
      });
    }
    if (
      data.platform === 'slack' &&
      (!data.slackAppToken || !data.slackAppToken.startsWith('xapp-'))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Slack App Token must start with xapp-',
        path: ['slackAppToken'],
      });
    }
  });

export type DeployFormValues = z.infer<typeof deployFormSchema>;

/* ─── platform config ─── */

const PLATFORMS = [
  {
    value: 'telegram' as const,
    label: 'Telegram',
    icon: TelegramIcon,
    desc: 'Reach 900M+ users',
  },
  {
    value: 'discord' as const,
    label: 'Discord',
    icon: DiscordIcon,
    desc: 'Engage your server',
  },
  // { value: 'whatsapp' as const, label: 'WhatsApp', icon: WhatsAppIcon, desc: 'Business messaging' },
  { value: 'slack' as const, label: 'Slack', icon: SlackIcon, desc: 'Team assistant' },
];

const TOKEN_LABELS: Record<string, string> = {
  telegram: 'Bot Token',
  discord: 'Bot Token',
  whatsapp: 'Access Token',
  slack: 'Bot Token',
};

const TOKEN_PLACEHOLDERS: Record<string, string> = {
  telegram: '123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ',
  discord: 'MTIzNDU2Nzg5MDEy...',
  whatsapp: 'EAABsbCS1iHg...',
  slack: 'xoxb-...',
};

const BOT_NAME_PLACEHOLDERS: Record<string, string> = {
  telegram: 'e.g. Support Bot',
  discord: 'e.g. Community Helper',
  whatsapp: 'e.g. Sales Assistant',
  slack: 'e.g. Team Copilot',
};

const TOKEN_PATTERNS: Record<string, RegExp> = {
  telegram: /^\d+:[A-Za-z0-9_-]+$/,
  discord: /^[A-Za-z0-9_.-]{50,}$/,
  whatsapp: /^EA[A-Za-z0-9]+$/,
  slack: /^xoxb-.+$/,
};

const STEP_HEADINGS = [
  { title: 'Choose your platform', subtitle: 'Where should your AI bot live?' },
  { title: 'Connect your bot', subtitle: 'Paste your token to link the account' },
  { title: 'Teach your bot', subtitle: 'Optional — you can customize this anytime' },
];

/* ─── facebook SDK (WhatsApp) ─── */

declare global {
  interface Window {
    fbAsyncInit?: () => void;
    FB?: {
      init: (params: { appId: string; cookie: boolean; xfbml: boolean; version: string }) => void;
      login: (
        callback: (response: { authResponse?: { code?: string } }) => void,
        options: Record<string, unknown>,
      ) => void;
    };
  }
}

function loadFacebookSdk(): Promise<void> {
  if (window.FB) return Promise.resolve();
  return new Promise((resolve) => {
    window.fbAsyncInit = () => {
      window.FB!.init({
        appId: WHATSAPP_APP_ID,
        cookie: true,
        xfbml: true,
        version: 'v22.0',
      });
      resolve();
    };
    if (!document.getElementById('facebook-jssdk')) {
      const script = document.createElement('script');
      script.id = 'facebook-jssdk';
      script.src = 'https://connect.facebook.net/en_US/sdk.js';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
}

/* ─── component ─── */

interface DeployFormProps {
  onSuccess?: () => void;
  mode?: 'default' | 'onboarding';
  defaultValues?: Partial<DeployFormValues>;
  onOnboardingSubmit?: (values: DeployFormValues) => void | Promise<void>;
}

export function DeployForm({
  onSuccess,
  mode = 'default',
  defaultValues: defaultValuesProp,
  onOnboardingSubmit,
}: DeployFormProps) {
  const { isAdmin } = useAuth();
  const { data: models } = useModels();
  const { data: templates } = useTemplates();
  const checkoutMutation = useCreateCheckoutSession();

  const [step, setStep] = useState(0);
  const totalSteps = 3;

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    trigger,
    formState: { errors },
  } = useForm<DeployFormValues>({
    resolver: zodResolver(deployFormSchema),
    defaultValues: {
      botName: defaultValuesProp?.botName ?? 'Johnny',
      platform: defaultValuesProp?.platform ?? 'telegram',
      platformToken: defaultValuesProp?.platformToken ?? '',
      slackAppToken: '',
      whatsappPhoneNumberId: '',
      model: 'claude',
      systemPrompt: defaultValuesProp?.systemPrompt ?? '',
      ownerChatId: '',
    },
  });

  const selectedPlatform = watch('platform');
  const botName = watch('botName') ?? '';
  const platformToken = watch('platformToken') ?? '';
  const systemPrompt = watch('systemPrompt') ?? '';

  const isTokenFormatValid =
    platformToken.length > 0 && TOKEN_PATTERNS[selectedPlatform]?.test(platformToken);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stepRef = useRef(step);
  stepRef.current = step;

  // WhatsApp Embedded Signup state
  const [waConnected, setWaConnected] = useState(false);
  const [waConnecting, setWaConnecting] = useState(false);
  const [waError, setWaError] = useState<string | null>(null);
  const waPhoneNumberIdRef = useRef<string | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  /* ── Funnel tracking refs (stable references for effects) ── */
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const platformRef = useRef(selectedPlatform);
  platformRef.current = selectedPlatform;

  /* ── Funnel tracking: step viewed ── */
  useEffect(() => {
    trackOnboardingFunnel('step_viewed', step, {
      mode: modeRef.current,
      ...(step === 0 ? { platform: platformRef.current } : {}),
    });
  }, [step]);

  /* ── Funnel tracking: step abandoned on unmount / page leave ── */
  useEffect(() => {
    function handleBeforeUnload() {
      if (!submittingRef.current && stepRef.current < totalSteps) {
        trackOnboardingFunnel('step_abandoned', stepRef.current, {
          mode: modeRef.current,
          platform: platformRef.current,
        });
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (!submittingRef.current) {
        trackOnboardingFunnel('step_abandoned', stepRef.current, { mode: modeRef.current });
      }
    };
  }, []);

  useEffect(() => {
    if (!EMBEDDED_SIGNUP_ENABLED) return;
    function handleMessage(event: MessageEvent) {
      if (!event.origin?.endsWith('facebook.com')) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data.type === 'WA_EMBEDDED_SIGNUP') {
          if (data.event === 'FINISH') {
            const phoneNumberId = data.data?.phone_number_id;
            if (phoneNumberId) {
              waPhoneNumberIdRef.current = phoneNumberId;
              setValue('whatsappPhoneNumberId', phoneNumberId);
            }
          } else if (data.event === 'CANCEL') {
            setWaConnecting(false);
          } else if (data.event === 'ERROR') {
            setWaError(data.data?.error_message ?? 'Embedded Signup failed');
            setWaConnecting(false);
          }
        }
      } catch {
        /* Non-JSON message from Facebook */
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [setValue]);

  const handleWhatsAppConnect = useCallback(async () => {
    setWaError(null);
    setWaConnecting(true);
    waPhoneNumberIdRef.current = null;
    try {
      await loadFacebookSdk();
      window.FB!.login(
        async (response) => {
          const code = response.authResponse?.code;
          if (!code) {
            setWaConnecting(false);
            return;
          }
          try {
            const { accessToken } = await whatsappApi.exchangeToken(code);
            setValue('platformToken', accessToken);
            if (waPhoneNumberIdRef.current) {
              setValue('whatsappPhoneNumberId', waPhoneNumberIdRef.current);
            }
            setWaConnected(true);
            setWaConnecting(false);
          } catch (err) {
            setWaError(
              err instanceof ApiClientError ? err.message : 'Failed to exchange authorization code',
            );
            setWaConnecting(false);
          }
        },
        {
          config_id: WHATSAPP_CONFIG_ID,
          response_type: 'code',
          override_default_response_type: true,
          extras: { sessionInfoVersion: 2 },
        },
      );
    } catch {
      setWaError('Failed to load Facebook SDK');
      setWaConnecting(false);
    }
  }, [setValue]);

  useEffect(() => {
    if (selectedPlatform !== 'whatsapp') {
      setWaConnected(false);
      setWaConnecting(false);
      setWaError(null);
      waPhoneNumberIdRef.current = null;
    }
  }, [selectedPlatform]);

  function cleanPayload(values: DeployFormValues): DeployFormValues {
    const { ownerChatId, slackAppToken, whatsappPhoneNumberId, ...rest } = values;
    return {
      ...rest,
      ...(ownerChatId ? { ownerChatId } : {}),
      ...(slackAppToken ? { slackAppToken } : {}),
      ...(whatsappPhoneNumberId ? { whatsappPhoneNumberId } : {}),
    };
  }

  async function onSubmit(values: DeployFormValues) {
    if (stepRef.current < 2) return;
    if (submittingRef.current) return;
    submittingRef.current = true;
    const payload = cleanPayload(values);
    setSubmitError(null);
    setIsSubmitting(true);

    trackOnboardingFunnel('step_completed', 2, { mode, platform: payload.platform });

    if (mode === 'onboarding' && onOnboardingSubmit) {
      try {
        await onOnboardingSubmit(payload);
      } catch (error) {
        submittingRef.current = false;
        setIsSubmitting(false);
        if (error instanceof ApiClientError) setSubmitError(error.message);
        else setSubmitError('Something went wrong. Please try again.');
      }
      return;
    }

    try {
      if (isAdmin) {
        await deploymentsApi.register(payload);
        submittingRef.current = false;
        setIsSubmitting(false);
        reset();
        onSuccess?.();
      } else {
        const deployment = await deploymentsApi.register(payload);
        fbq('track', 'InitiateCheckout', {
          currency: 'USD',
          value: 49.0,
          content_name: 'Pro',
          content_type: 'product',
          num_items: 1,
        });
        gtag('event', 'conversion', {
          send_to: CONVERSION_LABELS.BEGIN_CHECKOUT,
          value: 5.0,
          currency: 'USD',
        });
        const result = await checkoutMutation.mutateAsync({
          priceId: PRO_PRICE_ID,
          deploymentId: deployment.id,
        });
        window.location.href = result.url;
      }
    } catch (error) {
      submittingRef.current = false;
      setIsSubmitting(false);
      if (error instanceof ApiClientError) setSubmitError(error.message);
      else setSubmitError('Something went wrong. Please try again.');
    }
  }

  async function handleNext() {
    if (step === 0) {
      const valid = await trigger(['botName', 'platform']);
      if (!valid || !botName.trim()) return;
      trackOnboardingFunnel('step_completed', 0, { mode, platform: selectedPlatform });
      setStep(1);
    } else if (step === 1) {
      const fields: (keyof DeployFormValues)[] = ['platformToken'];
      if (selectedPlatform === 'slack') fields.push('slackAppToken');
      if (selectedPlatform === 'whatsapp') fields.push('whatsappPhoneNumberId');
      if (selectedPlatform === 'telegram') fields.push('ownerChatId');
      const valid = await trigger(fields);
      if (!valid) return;
      trackOnboardingFunnel('step_completed', 1, { mode, platform: selectedPlatform });
      setStep(2);
    }
  }

  function handleBack() {
    if (step > 0) setStep(step - 1);
  }

  const _resolvedModels =
    models && models.length > 0
      ? models
      : [
          { id: 'gpt', name: 'GPT', provider: 'OpenAI' },
          { id: 'claude', name: 'Claude', provider: 'Anthropic' },
          { id: 'gemini', name: 'Gemini', provider: 'Google' },
          { id: 'deepseek', name: 'DeepSeek', provider: 'DeepSeek' },
        ];

  const heading = STEP_HEADINGS[step];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') {
          e.preventDefault();
          if (step < 2) void handleNext();
        }
      }}
      className="flex flex-col min-h-0 flex-1"
    >
      <input type="hidden" value="claude" {...register('model')} />

      {/* ── Progress bar ── */}
      <div className="h-1 bg-muted rounded-full overflow-hidden mb-5 shrink-0">
        <div
          className="h-full bg-primary rounded-full transition-all duration-500 ease-out"
          style={{ width: `${((step + 1) / totalSteps) * 100}%` }}
        />
      </div>

      {/* ── Step header ── */}
      <div className="mb-4 shrink-0">
        <h3 className="text-base font-semibold tracking-tight">{heading.title}</h3>
        <p className="text-sm text-muted-foreground mt-0.5">{heading.subtitle}</p>
      </div>

      {/* ── Step content ── */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
        style={{ padding: '4px', margin: '-4px' }}
      >
        {/* ─ Step 1: Platform & Name ─ */}
        {step === 0 && (
          <div className="space-y-5">
            {/* Platform cards */}
            <div className="grid grid-cols-1 gap-2">
              {PLATFORMS.map((p) => {
                const Icon = p.icon;
                const isSelected = selectedPlatform === p.value;
                return (
                  <label
                    key={p.value}
                    className={cn(
                      'group relative flex items-center gap-4 rounded-xl border-2 p-4 cursor-pointer transition-all duration-150',
                      isSelected
                        ? 'border-primary bg-primary/[0.04]'
                        : 'border-transparent bg-muted/50 hover:bg-muted/80',
                    )}
                  >
                    <input
                      type="radio"
                      value={p.value}
                      className="sr-only"
                      {...register('platform')}
                    />
                    <div
                      className={cn(
                        'flex items-center justify-center h-10 w-10 rounded-lg transition-colors shrink-0',
                        isSelected
                          ? 'bg-primary/10 text-primary'
                          : 'bg-background text-muted-foreground group-hover:text-foreground',
                      )}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div
                        className={cn(
                          'text-sm font-medium transition-colors',
                          isSelected ? 'text-primary' : 'text-foreground',
                        )}
                      >
                        {p.label}
                      </div>
                      <div className="text-xs text-muted-foreground">{p.desc}</div>
                    </div>
                    <div
                      className={cn(
                        'h-5 w-5 rounded-full border-2 flex items-center justify-center transition-all shrink-0',
                        isSelected ? 'border-primary bg-primary' : 'border-muted-foreground/30',
                      )}
                    >
                      {isSelected && <Check className="h-3 w-3 text-primary-foreground" />}
                    </div>
                  </label>
                );
              })}
            </div>
            {errors.platform && (
              <p className="text-sm text-destructive">{errors.platform.message}</p>
            )}

            {/* Bot name */}
            <div className="space-y-1.5">
              <Label htmlFor="botName">Bot name</Label>
              <Input
                id="botName"
                placeholder={BOT_NAME_PLACEHOLDERS[selectedPlatform]}
                enterKeyHint="next"
                autoFocus
                className="h-10"
                {...register('botName')}
              />
              {errors.botName && (
                <p className="text-sm text-destructive">{errors.botName.message}</p>
              )}
            </div>
          </div>
        )}

        {/* ─ Step 2: Token & Connection ─ */}
        {step === 1 && (
          <div className="space-y-4">
            {/* Guide */}
            <div className="rounded-xl border bg-muted/30 p-4 text-[13px] text-muted-foreground leading-relaxed">
              <PlatformGuide platform={selectedPlatform} />
            </div>

            {/* WhatsApp Embedded Signup */}
            {selectedPlatform === 'whatsapp' && EMBEDDED_SIGNUP_ENABLED ? (
              <div className="space-y-1.5">
                {waConnected ? (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span className="text-sm text-emerald-600 dark:text-emerald-400">
                      WhatsApp account connected
                    </span>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={waConnecting}
                    onClick={handleWhatsAppConnect}
                  >
                    {waConnecting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Connecting...
                      </>
                    ) : (
                      <>
                        <WhatsAppIcon className="mr-2 h-4 w-4" />
                        Connect WhatsApp Account
                      </>
                    )}
                  </Button>
                )}
                {waError && <p className="text-sm text-destructive">{waError}</p>}
                {errors.platformToken && !waConnected && (
                  <p className="text-sm text-destructive">
                    Please connect your WhatsApp account above
                  </p>
                )}
                <input type="hidden" {...register('platformToken')} />
                <input type="hidden" {...register('whatsappPhoneNumberId')} />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="platformToken">{TOKEN_LABELS[selectedPlatform]}</Label>
                  <div className="relative">
                    <Input
                      id="platformToken"
                      placeholder={TOKEN_PLACEHOLDERS[selectedPlatform]}
                      enterKeyHint="next"
                      autoFocus
                      className={cn('h-10', isTokenFormatValid && 'pr-9')}
                      {...register('platformToken')}
                    />
                    {isTokenFormatValid && (
                      <Check className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-emerald-500" />
                    )}
                  </div>
                  {errors.platformToken && (
                    <p className="text-sm text-destructive">{errors.platformToken.message}</p>
                  )}
                </div>

                {selectedPlatform === 'slack' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="slackAppToken">App Token</Label>
                    <Input
                      id="slackAppToken"
                      placeholder="xapp-..."
                      enterKeyHint="next"
                      className="h-10"
                      {...register('slackAppToken')}
                    />
                    {errors.slackAppToken && (
                      <p className="text-sm text-destructive">{errors.slackAppToken.message}</p>
                    )}
                  </div>
                )}

                {selectedPlatform === 'whatsapp' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="whatsappPhoneNumberId">Phone Number ID</Label>
                    <Input
                      id="whatsappPhoneNumberId"
                      placeholder="123456789012345"
                      enterKeyHint="next"
                      className="h-10"
                      {...register('whatsappPhoneNumberId')}
                    />
                    {errors.whatsappPhoneNumberId && (
                      <p className="text-sm text-destructive">
                        {errors.whatsappPhoneNumberId.message}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {selectedPlatform === 'telegram' && (
              <div className="space-y-1.5">
                <Label htmlFor="ownerChatId">
                  Your Telegram User ID{' '}
                  <span className="text-muted-foreground font-normal">(optional)</span>
                </Label>
                <Input
                  id="ownerChatId"
                  placeholder="123456789"
                  enterKeyHint="next"
                  className="h-10"
                  {...register('ownerChatId')}
                />
                {errors.ownerChatId && (
                  <p className="text-sm text-destructive">{errors.ownerChatId.message}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  Restricts the bot to your account. Message{' '}
                  <a
                    href="https://t.me/userinfobot"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-foreground"
                  >
                    @userinfobot
                  </a>{' '}
                  to get your ID.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ─ Step 3: Instructions ─ */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="systemPrompt">Instructions</Label>
                {templates && templates.length > 0 && (
                  <select
                    className="text-xs text-muted-foreground bg-transparent border-none cursor-pointer hover:text-foreground transition-colors focus:outline-none"
                    defaultValue=""
                    onChange={(e) => {
                      const template = templates.find((t) => t.id === e.target.value);
                      setValue('systemPrompt', template?.content ?? '', { shouldDirty: true });
                    }}
                  >
                    <option value="">Use a template...</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <Textarea
                id="systemPrompt"
                placeholder={`Example: "You are a helpful customer support agent for my store. Be friendly, answer questions about our products, and help with order issues."`}
                rows={5}
                autoFocus
                className="resize-none"
                {...register('systemPrompt')}
              />
              {systemPrompt.length > 0 && (
                <p className="text-xs text-muted-foreground text-right">
                  {systemPrompt.length} / 4000
                </p>
              )}
              {errors.systemPrompt && (
                <p className="text-sm text-destructive">{errors.systemPrompt.message}</p>
              )}
            </div>

            {/* Summary card */}
            <div className="rounded-xl border bg-muted/30 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Sparkles className="h-4 w-4 text-primary" />
                Ready to deploy
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>{botName || 'Untitled'}</span>
                <span className="text-border">|</span>
                <span className="capitalize">{selectedPlatform}</span>
                <span className="text-border">|</span>
                <span>Claude AI</span>
              </div>
            </div>

            {submitError && (
              <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3">
                <p className="text-sm text-destructive">{submitError}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Navigation footer ── */}
      <div className="pt-4 mt-4 border-t shrink-0 flex gap-2">
        {step > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="default"
            onClick={handleBack}
            className="shrink-0 text-muted-foreground"
          >
            <ArrowLeft className="mr-1 h-4 w-4" />
            Back
          </Button>
        )}

        <div className="flex-1" />

        {step < 2 ? (
          <Button
            type="button"
            onClick={handleNext}
            size="lg"
            className="w-full sm:w-auto sm:min-w-[180px]"
          >
            Continue
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        ) : (
          <Button
            type="button"
            disabled={isSubmitting}
            onClick={() => void handleSubmit(onSubmit)()}
            size="lg"
            className="w-full sm:w-auto sm:min-w-[180px] relative overflow-hidden"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isAdmin ? 'Deploying...' : 'Redirecting...'}
              </>
            ) : isAdmin ? (
              <>
                <Zap className="mr-2 h-4 w-4" />
                Deploy Bot
              </>
            ) : (
              <>
                <CreditCard className="mr-2 h-4 w-4" />
                Continue to Payment
              </>
            )}
          </Button>
        )}
      </div>
    </form>
  );
}

/* ─── Platform guides ─── */

function PlatformGuide({ platform }: { platform: string }) {
  if (platform === 'discord') {
    return (
      <ol className="list-decimal list-inside space-y-1.5">
        <li>
          Go to the{' '}
          <a
            href="https://discord.com/developers/applications"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-foreground"
          >
            Developer Portal
          </a>{' '}
          &rarr; New Application
        </li>
        <li>Sidebar &rarr; Bot &rarr; Reset Token &rarr; copy it</li>
        <li>Enable &quot;Message Content Intent&quot; under Privileged Gateway Intents</li>
        <li>
          OAuth2 &rarr; URL Generator &rarr; check &quot;bot&quot; scope &rarr; invite to server
        </li>
      </ol>
    );
  }

  if (platform === 'whatsapp') {
    return (
      <ol className="list-decimal list-inside space-y-1.5">
        <li>
          Go to{' '}
          <a
            href="https://business.facebook.com/settings"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-foreground"
          >
            Meta Business Manager
          </a>{' '}
          &rarr; WhatsApp &rarr; API Setup
        </li>
        <li>Copy the temporary or permanent Access Token</li>
        <li>Copy the Phone Number ID from the same page</li>
        <li>Set up a webhook URL pointing to your bot&apos;s endpoint</li>
      </ol>
    );
  }

  if (platform === 'slack') {
    return (
      <ol className="list-decimal list-inside space-y-1.5">
        <li>
          <a
            href="https://api.slack.com/apps"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-foreground"
          >
            api.slack.com/apps
          </a>{' '}
          &rarr; Create App &rarr; From scratch
        </li>
        <li>
          Socket Mode &rarr; enable &rarr; generate App Token (
          <code className="text-[11px]">xapp-</code>)
        </li>
        <li>
          OAuth &amp; Permissions &rarr; add scopes (<code className="text-[11px]">chat:write</code>
          , <code className="text-[11px]">channels:history</code>,{' '}
          <code className="text-[11px]">im:history</code>,{' '}
          <code className="text-[11px]">users:read</code>) &rarr; Install to Workspace &rarr; copy
          Bot Token
        </li>
        <li>App Home &rarr; allow messages tab</li>
        <li>
          Event Subscriptions &rarr; enable &rarr; subscribe to{' '}
          <code className="text-[11px]">message.im</code> and{' '}
          <code className="text-[11px]">app_mention</code>
        </li>
      </ol>
    );
  }

  return (
    <ol className="list-decimal list-inside space-y-1.5">
      <li>
        Open{' '}
        <a
          href="https://t.me/botfather"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-foreground"
        >
          @BotFather
        </a>{' '}
        in Telegram
      </li>
      <li>Send /newbot command</li>
      <li>Follow the prompts to name your bot</li>
      <li>Copy the token BotFather provides</li>
    </ol>
  );
}
