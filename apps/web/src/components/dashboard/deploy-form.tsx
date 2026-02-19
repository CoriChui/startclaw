'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Bot, CreditCard, Loader2 } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { useModels, useTemplates } from '@/lib/hooks/use-deployments';
import { ApiClientError, deploymentsApi } from '@/lib/api-client';
import { useCreateCheckoutSession } from '@/lib/hooks/use-deployments';

const deployFormSchema = z
  .object({
    botName: z.string().min(1, 'Bot name is required').max(64),
    platform: z.enum(['telegram', 'discord'], { required_error: 'Select a platform' }),
    platformToken: z.string().min(1, 'Bot token is required'),
    model: z.enum(['claude', 'gpt', 'gemini'], { required_error: 'Select a model' }),
    systemPrompt: z.string().max(4000).optional().or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.platform === 'telegram' && !/^\d+:[A-Za-z0-9_-]+$/.test(data.platformToken)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid Telegram bot token format',
        path: ['platformToken'],
      });
    }
  });

export type DeployFormValues = z.infer<typeof deployFormSchema>;

const PRO_PRICE_ID = process.env.NEXT_PUBLIC_STRIPE_PRO_PRICE_ID ?? '';

interface DeployFormProps {
  onSuccess?: () => void;
  mode?: 'default' | 'onboarding';
  defaultValues?: Partial<DeployFormValues>;
  onOnboardingSubmit?: (values: DeployFormValues) => void;
}

export function DeployForm({
  onSuccess,
  mode = 'default',
  defaultValues: defaultValuesProp,
  onOnboardingSubmit,
}: DeployFormProps) {
  const { data: models, isLoading: isLoadingModels } = useModels();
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
      model: defaultValuesProp?.model ?? 'claude',
      systemPrompt: defaultValuesProp?.systemPrompt ?? '',
    },
  });

  const selectedPlatform = watch('platform');
  const systemPrompt = watch('systemPrompt') ?? '';

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function onSubmit(values: DeployFormValues) {
    if (mode === 'onboarding' && onOnboardingSubmit) {
      onOnboardingSubmit(values);
      return;
    }

    // Default mode: register deployment → redirect to Stripe checkout
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const deployment = await deploymentsApi.register(values);
      const result = await checkoutMutation.mutateAsync({
        priceId: PRO_PRICE_ID,
        deploymentId: deployment.id,
      });
      window.location.href = result.url;
    } catch (error) {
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
          <div className="flex gap-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                value="telegram"
                className="accent-primary"
                {...register('platform')}
              />
              <span className="text-sm">Telegram</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                value="discord"
                className="accent-primary"
                {...register('platform')}
              />
              <span className="text-sm">Discord</span>
            </label>
          </div>
          {errors.platform && <p className="text-sm text-destructive">{errors.platform.message}</p>}
        </div>

        {/* AI Model */}
        <div className="space-y-2">
          <Label htmlFor="model">AI Model</Label>
          <select
            id="model"
            className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isLoadingModels}
            {...register('model')}
          >
            {models && models.length > 0 ? (
              models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))
            ) : (
              <>
                <option value="claude">Claude</option>
                <option value="gpt">GPT</option>
                <option value="gemini">Gemini</option>
              </>
            )}
          </select>
          {errors.model && <p className="text-sm text-destructive">{errors.model.message}</p>}
        </div>

        {/* Platform Bot Token */}
        <div className="space-y-2">
          <Label htmlFor="platformToken">
            {selectedPlatform === 'discord' ? 'Discord Bot Token' : 'Telegram Bot Token'}
          </Label>
          <Input
            id="platformToken"
            placeholder={
              selectedPlatform === 'discord'
                ? 'MTIzNDU2Nzg5MDEy...'
                : '123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ'
            }
            {...register('platformToken')}
          />
          {errors.platformToken && (
            <p className="text-sm text-destructive">{errors.platformToken.message}</p>
          )}

          {/* Platform-specific guide */}
          <div className="bg-muted rounded-lg p-4 border mt-2">
            <div className="flex items-center gap-2 mb-2">
              <Bot className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">How to get your bot token</span>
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

        {/* System Prompt */}
        <div className="space-y-2">
          <Label htmlFor="systemPrompt">
            System Prompt <span className="text-muted-foreground font-normal">(optional)</span>
          </Label>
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
              Redirecting to payment...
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
