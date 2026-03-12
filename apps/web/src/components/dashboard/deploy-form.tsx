import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Bot, Check, CheckCircle2, ChevronDown, CreditCard, Loader2 } from 'lucide-react';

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
import { CONVERSION_LABELS } from '@/lib/tracking';

const WHATSAPP_APP_ID = import.meta.env.VITE_WHATSAPP_APP_ID ?? '';
const WHATSAPP_CONFIG_ID = import.meta.env.VITE_WHATSAPP_CONFIG_ID ?? '';
const EMBEDDED_SIGNUP_ENABLED = Boolean(WHATSAPP_APP_ID && WHATSAPP_CONFIG_ID);

const deployFormSchema = z
  .object({
    botName: z.string().min(1, 'Bot name is required').max(64),
    platform: z.enum(['telegram', 'discord', 'whatsapp', 'slack'], {
      required_error: 'Select a platform',
    }),
    platformToken: z.string().min(1, 'Token is required'),
    slackAppToken: z.string().optional().or(z.literal('')),
    whatsappPhoneNumberId: z.string().optional().or(z.literal('')),
    model: z.enum(['claude', 'gpt', 'gemini', 'deepseek'], { required_error: 'Select a model' }),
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

const PRO_PRICE_ID = import.meta.env.VITE_STRIPE_PRO_PRICE_ID ?? '';

const PLATFORMS = [
  { value: 'telegram', label: 'Telegram', icon: TelegramIcon },
  { value: 'discord', label: 'Discord', icon: DiscordIcon },
  // { value: 'whatsapp', label: 'WhatsApp', icon: WhatsAppIcon }, // TODO: re-enable when WhatsApp integration is ready
  { value: 'slack', label: 'Slack', icon: SlackIcon },
] as const;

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
  telegram: 'My Telegram Bot',
  discord: 'My Discord Bot',
  whatsapp: 'My WhatsApp Bot',
  slack: 'My Slack Bot',
};

const TOKEN_PATTERNS: Record<string, RegExp> = {
  telegram: /^\d+:[A-Za-z0-9_-]+$/,
  discord: /^[A-Za-z0-9_.-]{50,}$/,
  whatsapp: /^EA[A-Za-z0-9]+$/,
  slack: /^xoxb-.+$/,
};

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

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<DeployFormValues>({
    resolver: zodResolver(deployFormSchema),
    defaultValues: {
      botName: defaultValuesProp?.botName ?? '',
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
  const platformToken = watch('platformToken') ?? '';
  const systemPrompt = watch('systemPrompt') ?? '';

  const isTokenFormatValid =
    platformToken.length > 0 && TOKEN_PATTERNS[selectedPlatform]?.test(platformToken);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const submittingRef = useRef(false);

  // WhatsApp Embedded Signup state
  const [waConnected, setWaConnected] = useState(false);
  const [waConnecting, setWaConnecting] = useState(false);
  const [waError, setWaError] = useState<string | null>(null);
  const waPhoneNumberIdRef = useRef<string | null>(null);

  // Listen for session info from Facebook Embedded Signup popup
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
        // Non-JSON message from Facebook — ignore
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

            // phone_number_id may already be set by the message listener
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
          extras: {
            sessionInfoVersion: 2,
          },
        },
      );
    } catch {
      setWaError('Failed to load Facebook SDK');
      setWaConnecting(false);
    }
  }, [setValue]);

  // Reset WhatsApp connection state when switching away from WhatsApp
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
    if (submittingRef.current) return;
    submittingRef.current = true;

    const payload = cleanPayload(values);

    setSubmitError(null);
    setIsSubmitting(true);

    if (mode === 'onboarding' && onOnboardingSubmit) {
      try {
        await onOnboardingSubmit(payload);
      } catch (error) {
        submittingRef.current = false;
        setIsSubmitting(false);
        if (error instanceof ApiClientError) {
          setSubmitError(error.message);
        } else {
          setSubmitError('Something went wrong. Please try again.');
        }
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
        gtag('event', 'begin_checkout', { currency: 'USD', value: 49.0 });
        gtag('event', 'conversion', {
          send_to: CONVERSION_LABELS.BEGIN_CHECKOUT,
          value: 49.0,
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
      if (error instanceof ApiClientError) {
        setSubmitError(error.message);
      } else {
        setSubmitError('Something went wrong. Please try again.');
      }
    }
  }

  const resolvedModels =
    models && models.length > 0
      ? models
      : [
          { id: 'gpt', name: 'GPT', provider: 'OpenAI' },
          { id: 'claude', name: 'Claude', provider: 'Anthropic' },
          { id: 'gemini', name: 'Gemini', provider: 'Google' },
          { id: 'deepseek', name: 'DeepSeek', provider: 'DeepSeek' },
        ];

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col min-h-0 flex-1">
      <div className="space-y-5 overflow-y-auto flex-1 px-2 -mx-2 py-1 -my-1">
        {/* Bot Name */}
        <div className="space-y-1.5">
          <Input
            id="botName"
            placeholder={BOT_NAME_PLACEHOLDERS[selectedPlatform]}
            {...register('botName')}
          />
          {errors.botName && <p className="text-sm text-destructive">{errors.botName.message}</p>}
        </div>

        {/* Platform */}
        <div className="space-y-1.5">
          <div className="grid grid-cols-3 gap-2">
            {PLATFORMS.map((p) => {
              const Icon = p.icon;
              const isSelected = selectedPlatform === p.value;
              return (
                <label
                  key={p.value}
                  className={cn(
                    'flex flex-col items-center gap-1.5 rounded-lg border p-3 cursor-pointer transition-colors',
                    isSelected
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'border-border hover:border-muted-foreground/50 text-muted-foreground hover:text-foreground',
                  )}
                >
                  <input
                    type="radio"
                    value={p.value}
                    className="sr-only"
                    {...register('platform')}
                  />
                  <Icon className="h-5 w-5" />
                  <span className="text-xs font-medium">{p.label}</span>
                </label>
              );
            })}
          </div>
          {errors.platform && <p className="text-sm text-destructive">{errors.platform.message}</p>}
        </div>

        {/* Platform Token(s) — WhatsApp with Embedded Signup or manual input */}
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
              <p className="text-sm text-destructive">Please connect your WhatsApp account above</p>
            )}
            {/* Hidden fields — populated by Embedded Signup */}
            <input type="hidden" {...register('platformToken')} />
            <input type="hidden" {...register('whatsappPhoneNumberId')} />
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="platformToken">{TOKEN_LABELS[selectedPlatform]}</Label>
            <div className="relative">
              <Input
                id="platformToken"
                placeholder={TOKEN_PLACEHOLDERS[selectedPlatform]}
                className={cn(isTokenFormatValid && 'pr-9')}
                {...register('platformToken')}
              />
              {isTokenFormatValid && (
                <Check className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-emerald-500/70" />
              )}
            </div>
            {errors.platformToken && (
              <p className="text-sm text-destructive">{errors.platformToken.message}</p>
            )}

            {/* Slack App Token (second field) */}
            {selectedPlatform === 'slack' && (
              <div className="space-y-1.5 mt-3">
                <Label htmlFor="slackAppToken">App Token</Label>
                <Input id="slackAppToken" placeholder="xapp-..." {...register('slackAppToken')} />
                {errors.slackAppToken && (
                  <p className="text-sm text-destructive">{errors.slackAppToken.message}</p>
                )}
              </div>
            )}

            {/* WhatsApp Phone Number ID (manual fallback) */}
            {selectedPlatform === 'whatsapp' && (
              <div className="space-y-1.5 mt-3">
                <Label htmlFor="whatsappPhoneNumberId">Phone Number ID</Label>
                <Input
                  id="whatsappPhoneNumberId"
                  placeholder="123456789012345"
                  {...register('whatsappPhoneNumberId')}
                />
                {errors.whatsappPhoneNumberId && (
                  <p className="text-sm text-destructive">{errors.whatsappPhoneNumberId.message}</p>
                )}
              </div>
            )}

            {/* Collapsible platform guide */}
            <button
              type="button"
              onClick={() => setGuideOpen(!guideOpen)}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors mt-1"
            >
              <ChevronDown
                className={cn('h-3.5 w-3.5 transition-transform', guideOpen && 'rotate-180')}
              />
              {selectedPlatform === 'whatsapp'
                ? 'How to get your WhatsApp Cloud API credentials'
                : selectedPlatform === 'slack'
                  ? 'How to get your Slack tokens'
                  : 'How to get your token'}
            </button>

            {guideOpen && (
              <div className="rounded-lg bg-muted/50 border p-3 mt-1.5 text-sm text-muted-foreground space-y-2">
                <PlatformGuide platform={selectedPlatform} />
              </div>
            )}
          </div>
        )}

        {/* Owner Chat ID (Telegram only) */}
        {selectedPlatform === 'telegram' && (
          <div className="space-y-1.5">
            <Label htmlFor="ownerChatId">
              Your Telegram User ID{' '}
              <span className="text-muted-foreground font-normal">(recommended)</span>
            </Label>
            <Input id="ownerChatId" placeholder="123456789" {...register('ownerChatId')} />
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

        {/* AI Model */}
        <div className="space-y-1.5">
          <div className="grid grid-cols-4 gap-2">
            {resolvedModels.map((m) => {
              const isSelected = watch('model') === m.id;
              return (
                <label
                  key={m.id}
                  className={cn(
                    'flex flex-col items-center gap-0.5 rounded-lg border p-3 cursor-pointer transition-colors text-center',
                    isSelected
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:border-muted-foreground/50',
                  )}
                >
                  <input type="radio" value={m.id} className="sr-only" {...register('model')} />
                  <span className={cn('text-sm font-medium', isSelected && 'text-primary')}>
                    {m.name}
                  </span>
                  <span className="text-[11px] text-muted-foreground">{m.provider}</span>
                </label>
              );
            })}
          </div>
          {errors.model && <p className="text-sm text-destructive">{errors.model.message}</p>}
        </div>

        {/* Bot Instructions */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <Label htmlFor="systemPrompt">
              Instructions <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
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
            placeholder="Tell your bot what it should do and how it should behave..."
            rows={3}
            {...register('systemPrompt')}
          />
          {systemPrompt.length > 0 && (
            <p className="text-xs text-muted-foreground text-right">{systemPrompt.length} / 4000</p>
          )}
          {errors.systemPrompt && (
            <p className="text-sm text-destructive">{errors.systemPrompt.message}</p>
          )}
        </div>

        {/* Mutation error */}
        {submitError && (
          <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3">
            <p className="text-sm text-destructive">{submitError}</p>
          </div>
        )}
      </div>

      {/* Submit — sticky footer */}
      <div className="border-t pt-4 mt-auto shrink-0">
        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {isAdmin ? 'Deploying...' : 'Redirecting to payment...'}
            </>
          ) : isAdmin ? (
            <>
              <Bot className="mr-2 h-4 w-4" />
              Deploy Bot
            </>
          ) : (
            <>
              <CreditCard className="mr-2 h-4 w-4" />
              Continue to Payment
            </>
          )}
        </Button>
      </div>
    </form>
  );
}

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

  // Telegram (default)
  return (
    <ol className="list-decimal list-inside space-y-1.5">
      <li>Open Telegram and search for @BotFather</li>
      <li>Send /newbot command</li>
      <li>Follow the prompts to name your bot</li>
      <li>Copy the token BotFather provides</li>
    </ol>
  );
}
