import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Bot, CreditCard, Loader2 } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { useModels, useTemplates, useCreateCheckoutSession } from '@/lib/hooks/use-deployments';
import { useUserSkills } from '@/lib/hooks/use-skills';
import { ApiClientError, deploymentsApi } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { CONVERSION_LABELS } from '@/lib/tracking';
import { SkillSelector } from '@/components/dashboard/skill-selector';

const deployFormSchema = z
  .object({
    botName: z.string().min(1, 'Bot name is required').max(64),
    platform: z.enum(['telegram', 'discord', 'whatsapp', 'slack'], {
      required_error: 'Select a platform',
    }),
    platformToken: z.string().min(1, 'Token is required'),
    slackAppToken: z.string().optional().or(z.literal('')),
    model: z.enum(['claude', 'gpt', 'gemini'], { required_error: 'Select a model' }),
    systemPrompt: z.string().max(4000).optional().or(z.literal('')),
    skills: z.array(z.string()).max(3),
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
    if (data.platform === 'whatsapp' && !/^\+\d{7,15}$/.test(data.platformToken)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid phone number in E.164 format (e.g. +1234567890)',
        path: ['platformToken'],
      });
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
  const { data: savedSkills } = useUserSkills();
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
      model: 'gpt',
      systemPrompt: defaultValuesProp?.systemPrompt ?? '',
      skills: [],
      ownerChatId: '',
    },
  });

  const selectedPlatform = watch('platform');
  const systemPrompt = watch('systemPrompt') ?? '';
  const selectedSkills = watch('skills') ?? [];

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  function cleanPayload(values: DeployFormValues): DeployFormValues {
    const { ownerChatId, slackAppToken, ...rest } = values;
    return {
      ...rest,
      ...(ownerChatId ? { ownerChatId } : {}),
      ...(slackAppToken ? { slackAppToken } : {}),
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
        // Admin: register() on backend calls deploy() directly — no payment
        await deploymentsApi.register(payload);
        submittingRef.current = false;
        setIsSubmitting(false);
        reset();
        onSuccess?.();
      } else {
        // Normal user: register deployment → redirect to Stripe checkout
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

  const mutationError = submitError;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col min-h-0 flex-1">
      <div className="space-y-6 overflow-y-auto flex-1 px-1 -mx-1">
        {/* Bot Name */}
        <div className="space-y-2">
          <Label htmlFor="botName">Bot Name</Label>
          <Input id="botName" placeholder="My AI Bot" {...register('botName')} />
          {errors.botName && <p className="text-sm text-destructive">{errors.botName.message}</p>}
        </div>

        {/* Platform */}
        <div className="space-y-2">
          <Label>Platform</Label>
          <div className="flex gap-3 flex-wrap">
            {(['telegram', 'discord', 'whatsapp', 'slack'] as const).map((p) => (
              <label key={p} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  value={p}
                  className="accent-primary"
                  {...register('platform')}
                />
                <span className="text-sm capitalize">{p}</span>
              </label>
            ))}
          </div>
          {errors.platform && <p className="text-sm text-destructive">{errors.platform.message}</p>}
        </div>

        {/* Platform Token(s) */}
        <div className="space-y-2">
          <Label htmlFor="platformToken">
            {selectedPlatform === 'discord'
              ? 'Discord Bot Token'
              : selectedPlatform === 'whatsapp'
                ? 'Bot Phone Number'
                : selectedPlatform === 'slack'
                  ? 'Slack Bot Token'
                  : 'Telegram Bot Token'}
          </Label>
          <Input
            id="platformToken"
            placeholder={
              selectedPlatform === 'discord'
                ? 'MTIzNDU2Nzg5MDEy...'
                : selectedPlatform === 'whatsapp'
                  ? '+1234567890'
                  : selectedPlatform === 'slack'
                    ? 'xoxb-...'
                    : '123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ'
            }
            {...register('platformToken')}
          />
          {errors.platformToken && (
            <p className="text-sm text-destructive">{errors.platformToken.message}</p>
          )}

          {/* Slack App Token (second field) */}
          {selectedPlatform === 'slack' && (
            <div className="space-y-2 mt-3">
              <Label htmlFor="slackAppToken">Slack App Token</Label>
              <Input id="slackAppToken" placeholder="xapp-..." {...register('slackAppToken')} />
              {errors.slackAppToken && (
                <p className="text-sm text-destructive">{errors.slackAppToken.message}</p>
              )}
            </div>
          )}

          {/* Platform-specific guide */}
          <div className="bg-muted rounded-lg p-4 border mt-2">
            <div className="flex items-center gap-2 mb-2">
              <Bot className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">
                {selectedPlatform === 'whatsapp'
                  ? 'How WhatsApp pairing works'
                  : selectedPlatform === 'slack'
                    ? 'How to get your Slack tokens'
                    : 'How to get your bot token'}
              </span>
            </div>
            {selectedPlatform === 'discord' ? (
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium mb-1">1. Create an Application</p>
                  <p className="text-sm text-muted-foreground">
                    Go to the{' '}
                    <a
                      href="https://discord.com/developers/applications"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:text-foreground"
                    >
                      Discord Developer Portal
                    </a>{' '}
                    and click &quot;New Application&quot;. Give it a name and click
                    &quot;Create&quot;.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">2. Get the bot token</p>
                  <p className="text-sm text-muted-foreground">
                    In the left sidebar, click &quot;Bot&quot;. Click &quot;Reset Token&quot; and
                    copy it immediately &mdash; you won&apos;t see it again.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">3. Enable Message Content Intent</p>
                  <p className="text-sm text-muted-foreground">
                    On the same Bot page, scroll to &quot;Privileged Gateway Intents&quot; and
                    toggle &quot;Message Content Intent&quot; on. Click &quot;Save Changes&quot;.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">4. Invite the bot to your server</p>
                  <p className="text-sm text-muted-foreground">
                    Go to &quot;OAuth2&quot; &rarr; &quot;URL Generator&quot;. Check the
                    &quot;bot&quot; scope, select permissions (Send Messages, Read Message History),
                    then open the generated URL to invite the bot.
                  </p>
                </div>
              </div>
            ) : selectedPlatform === 'whatsapp' ? (
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium mb-1">1. Get a dedicated phone number</p>
                  <p className="text-sm text-muted-foreground">
                    Register WhatsApp on a separate phone number that will act as your bot. This can
                    be a cheap SIM or virtual number. Enter it below in E.164 format (e.g.
                    +1234567890).
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">2. Deploy your bot</p>
                  <p className="text-sm text-muted-foreground">
                    Choose your AI model, set a system prompt, and deploy. The bot container will
                    start automatically.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">3. Scan QR code from the dashboard</p>
                  <p className="text-sm text-muted-foreground">
                    Once the bot is running, click &ldquo;Link WhatsApp&rdquo; on the bot detail
                    page. Scan the QR code with WhatsApp on the bot&apos;s phone (Settings &rarr;
                    Linked Devices &rarr; Link a Device).
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">4. Keep the phone connected</p>
                  <p className="text-sm text-muted-foreground">
                    The phone must stay connected to the internet for the first sync. After that,
                    multi-device mode keeps the bot running independently.
                  </p>
                </div>
              </div>
            ) : selectedPlatform === 'slack' ? (
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium mb-1">1. Create a Slack App</p>
                  <p className="text-sm text-muted-foreground">
                    Go to{' '}
                    <a
                      href="https://api.slack.com/apps"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:text-foreground"
                    >
                      api.slack.com/apps
                    </a>{' '}
                    and click &quot;Create an App&quot; twice (once on the page, once in the
                    dialog). Choose &quot;From scratch&quot;, name your app, and select your
                    workspace.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">2. Enable Socket Mode</p>
                  <p className="text-sm text-muted-foreground">
                    Go to &quot;Socket Mode&quot; in the sidebar and toggle it on. In the dialog,
                    enter a token name (e.g. &quot;app-token&quot;), add the{' '}
                    <code className="text-xs">connections:write</code> scope, and click
                    &quot;Generate&quot;. Copy the token (starts with{' '}
                    <code className="text-xs">xapp-</code>) &mdash; this is your App Token.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">3. Get the Bot Token</p>
                  <p className="text-sm text-muted-foreground">
                    Go to &quot;OAuth &amp; Permissions&quot;. Scroll to &quot;Bot Token
                    Scopes&quot; and add: <code className="text-xs">chat:write</code>,{' '}
                    <code className="text-xs">app_mentions:read</code>,{' '}
                    <code className="text-xs">im:history</code>,{' '}
                    <code className="text-xs">im:read</code>,{' '}
                    <code className="text-xs">im:write</code>,{' '}
                    <code className="text-xs">files:read</code>,{' '}
                    <code className="text-xs">files:write</code>,{' '}
                    <code className="text-xs">reactions:write</code>,{' '}
                    <code className="text-xs">users:read</code>. Then scroll back up and click
                    &quot;Install to Workspace&quot;. After installing, copy the Bot User OAuth
                    Token that appears (starts with <code className="text-xs">xoxb-</code>).
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">4. Enable messaging</p>
                  <p className="text-sm text-muted-foreground">
                    Go to &quot;App Home&quot;. Under &quot;Messages Tab&quot;, check &quot;Allow
                    users to send Slash commands and messages from the messages tab&quot;.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium mb-1">5. Subscribe to events</p>
                  <p className="text-sm text-muted-foreground">
                    Go to &quot;Event Subscriptions&quot; and toggle &quot;Enable Events&quot; on.
                    Scroll to &quot;Subscribe to bot events&quot;, click &quot;Add Bot User
                    Event&quot;, and add <code className="text-xs">message.im</code> and{' '}
                    <code className="text-xs">app_mention</code>. Click &quot;Save Changes&quot;.
                  </p>
                </div>
              </div>
            ) : (
              <ol className="text-sm text-muted-foreground space-y-1 list-decimal list-inside">
                <li>Open Telegram and search for @BotFather</li>
                <li>Send /newbot command</li>
                <li>Follow the prompts to name your bot</li>
                <li>Copy the token BotFather provides</li>
              </ol>
            )}
          </div>
        </div>

        {/* Owner Chat ID (Telegram only) */}
        {selectedPlatform === 'telegram' && (
          <div className="space-y-2">
            <Label htmlFor="ownerChatId">
              Your Telegram User ID{' '}
              <span className="text-muted-foreground font-normal">(recommended)</span>
            </Label>
            <Input id="ownerChatId" placeholder="123456789" {...register('ownerChatId')} />
            {errors.ownerChatId && (
              <p className="text-sm text-destructive">{errors.ownerChatId.message}</p>
            )}
            <p className="text-xs text-muted-foreground">
              Only this Telegram account will be able to use the bot. Message{' '}
              <a
                href="https://t.me/userinfobot"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-foreground"
              >
                @userinfobot
              </a>{' '}
              on Telegram to get your ID. Leave empty to allow anyone.
            </p>
          </div>
        )}

        {/* AI Model */}
        <div className="space-y-2">
          <Label>AI Model</Label>
          <div className="flex gap-3">
            {(models && models.length > 0
              ? models
              : [
                  { id: 'gpt', name: 'GPT', provider: 'OpenAI' },
                  { id: 'claude', name: 'Claude', provider: 'Anthropic' },
                  { id: 'gemini', name: 'Gemini', provider: 'Google' },
                ]
            ).map((m) => (
              <label key={m.id} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  value={m.id}
                  className="accent-primary"
                  {...register('model')}
                />
                <span className="text-sm">
                  {m.name} <span className="text-muted-foreground">· {m.provider}</span>
                </span>
              </label>
            ))}
          </div>
          {errors.model && <p className="text-sm text-destructive">{errors.model.message}</p>}
        </div>

        {/* ClawHub Skills */}
        {savedSkills && (
          <div className="space-y-2">
            <Label>
              ClawHub Skills <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <SkillSelector
              skills={savedSkills}
              selected={selectedSkills}
              onChange={(ids) => setValue('skills', ids, { shouldDirty: true })}
            />
          </div>
        )}

        {/* Bot Instructions */}
        <div className="space-y-2">
          <Label htmlFor="systemPrompt">
            Bot Instructions <span className="text-muted-foreground font-normal">(optional)</span>
          </Label>
          <p className="text-xs text-muted-foreground">
            Tell your bot what it should do and how it should behave
          </p>
          {templates && templates.length > 0 && (
            <select
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              defaultValue=""
              onChange={(e) => {
                const template = templates.find((t) => t.id === e.target.value);
                setValue('systemPrompt', template?.content ?? '', { shouldDirty: true });
              }}
            >
              <option value="">Choose a template...</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.description}
                </option>
              ))}
            </select>
          )}
          <Textarea
            id="systemPrompt"
            placeholder="You are a helpful assistant..."
            rows={4}
            {...register('systemPrompt')}
          />
          <p className="text-xs text-muted-foreground text-right">{systemPrompt.length} / 4000</p>
          {errors.systemPrompt && (
            <p className="text-sm text-destructive">{errors.systemPrompt.message}</p>
          )}
        </div>

        {/* Mutation error */}
        {mutationError && <p className="text-sm text-destructive">{mutationError}</p>}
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
