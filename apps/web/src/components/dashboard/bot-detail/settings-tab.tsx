import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2 } from 'lucide-react';
import type { DeploymentResponse } from '@startclaw/shared';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { /* useModels, */ useTemplates, useUpdateDeployment } from '@/lib/hooks/use-deployments';
import { ApiClientError } from '@/lib/api-client';
// import { cn } from '@/lib/utils';

const editFormSchema = z
  .object({
    botName: z.string().min(1, 'Bot name is required').max(64),
    model: z.string().min(1, 'Select a model'),
    systemPrompt: z.string().max(4000).optional().or(z.literal('')),
    soulMd: z.string().max(4000).optional().or(z.literal('')),
    userMd: z.string().max(4000).optional().or(z.literal('')),
    platformToken: z.string().optional().or(z.literal('')),
    slackAppToken: z.string().optional().or(z.literal('')),
    ownerChatId: z.string().optional().or(z.literal('')),
    _platform: z.string(),
  })
  .superRefine((data, ctx) => {
    const token = data.platformToken;
    if (!token) return;

    switch (data._platform) {
      case 'TELEGRAM':
        if (!/^\d+:[A-Za-z0-9_-]{35,}$/.test(token)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['platformToken'],
            message: 'Invalid Telegram bot token format',
          });
        }
        break;
      case 'DISCORD':
        if (token.length < 50) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['platformToken'],
            message: 'Invalid Discord bot token',
          });
        }
        break;
      case 'WHATSAPP':
        if (!/^\+\d{10,15}$/.test(token)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['platformToken'],
            message: 'Phone number must be in E.164 format (e.g. +1234567890)',
          });
        }
        break;
      case 'SLACK':
        if (!token.startsWith('xoxb-')) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['platformToken'],
            message: 'Slack bot token must start with xoxb-',
          });
        }
        break;
    }

    if (
      data._platform === 'SLACK' &&
      data.slackAppToken &&
      !data.slackAppToken.startsWith('xapp-')
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['slackAppToken'],
        message: 'Slack app token must start with xapp-',
      });
    }

    if (data.ownerChatId && !/^\d{5,15}$/.test(data.ownerChatId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ownerChatId'],
        message: 'Must be a numeric Telegram user ID (5-15 digits)',
      });
    }
  });

type EditFormValues = z.infer<typeof editFormSchema>;

interface SettingsTabProps {
  deployment: DeploymentResponse;
}

export function SettingsTab({ deployment }: SettingsTabProps) {
  // const { data: models } = useModels();
  const { data: templates } = useTemplates();
  const updateMutation = useUpdateDeployment();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isDirty },
  } = useForm<EditFormValues>({
    resolver: zodResolver(editFormSchema),
    defaultValues: {
      botName: deployment.botName,
      model: deployment.model,
      systemPrompt: deployment.systemPrompt ?? '',
      soulMd: deployment.soulMd ?? '',
      userMd: deployment.userMd ?? '',
      platformToken: '',
      slackAppToken: '',
      ownerChatId: deployment.ownerChatId ?? '',
      _platform: deployment.platform,
    },
  });

  const dep = deployment;

  // Reset form when deployment changes (e.g. after save + refetch)
  useEffect(() => {
    reset({
      botName: deployment.botName,
      model: deployment.model,
      systemPrompt: deployment.systemPrompt ?? '',
      soulMd: deployment.soulMd ?? '',
      userMd: deployment.userMd ?? '',
      platformToken: '',
      slackAppToken: '',
      ownerChatId: dep.ownerChatId ?? '',
      _platform: deployment.platform,
    });
  }, [
    deployment.botName,
    deployment.model,
    deployment.systemPrompt,
    deployment.platform,
    dep.ownerChatId,
    reset,
  ]);

  const systemPrompt = watch('systemPrompt') ?? '';
  const soulMd = watch('soulMd') ?? '';
  const userMd = watch('userMd') ?? '';

  async function onSubmit(values: EditFormValues) {
    setSubmitError(null);
    try {
      const input: Record<string, unknown> = {
        botName: values.botName,
        model: values.model,
        systemPrompt: values.systemPrompt || null,
        soulMd: values.soulMd || null,
        userMd: values.userMd || null,
      };
      if (values.platformToken) input.platformToken = values.platformToken;
      if (values.slackAppToken) input.slackAppToken = values.slackAppToken;
      if (values.ownerChatId !== undefined) input.ownerChatId = values.ownerChatId;

      await updateMutation.mutateAsync({
        id: deployment.id,
        input: input as Parameters<typeof updateMutation.mutateAsync>[0]['input'],
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSubmitError(error.message);
      } else {
        setSubmitError('Something went wrong. Please try again.');
      }
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 max-w-2xl">
      {/* Bot Name */}
      <div className="space-y-2">
        <Label htmlFor="settings-botName">Bot Name</Label>
        <Input id="settings-botName" placeholder="My AI Bot" {...register('botName')} />
        {errors.botName && <p className="text-sm text-destructive">{errors.botName.message}</p>}
      </div>

      {/* AI Model — hardcoded to Claude, not user-selectable */}
      <input type="hidden" value="claude" {...register('model')} />
      {/* {models && models.length > 0 && (
        <div className="space-y-2">
          <Label>AI Model</Label>
          <div className="grid grid-cols-4 gap-2">
            {models.map((m) => {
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
      )} */}

      {/* Bot Instructions */}
      <div className="space-y-2">
        <Label htmlFor="settings-systemPrompt">
          Bot Instructions <span className="text-muted-foreground font-normal">(optional)</span>
        </Label>
        <p className="text-xs text-muted-foreground">
          Tell your bot what it should do and how it should behave
        </p>
        {templates && templates.length > 0 && (
          <select
            className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            value={templates.find((t) => t.content === systemPrompt)?.id ?? ''}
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
          id="settings-systemPrompt"
          placeholder="You are a helpful assistant..."
          rows={5}
          {...register('systemPrompt')}
        />
        <p className="text-xs text-muted-foreground text-right">{systemPrompt.length} / 4000</p>
        {errors.systemPrompt && (
          <p className="text-sm text-destructive">{errors.systemPrompt.message}</p>
        )}
      </div>

      {/* Personality */}
      <div className="space-y-2">
        <Label htmlFor="settings-soulMd">
          Personality
          <span className="text-muted-foreground font-normal ml-1">(optional)</span>
        </Label>
        <p className="text-xs text-muted-foreground">
          Define your bot's tone, style, and boundaries
        </p>
        <Textarea
          id="settings-soulMd"
          placeholder="- Friendly and concise&#10;- Never discuss competitors&#10;- Use emojis sparingly"
          rows={4}
          {...register('soulMd')}
        />
        <p className="text-xs text-muted-foreground text-right">{soulMd.length} / 4000</p>
        {errors.soulMd && <p className="text-sm text-destructive">{errors.soulMd.message}</p>}
      </div>

      {/* Business Context */}
      <div className="space-y-2">
        <Label htmlFor="settings-userMd">
          Business Context
          <span className="text-muted-foreground font-normal ml-1">(optional)</span>
        </Label>
        <p className="text-xs text-muted-foreground">
          Give your bot context about you or your business
        </p>
        <Textarea
          id="settings-userMd"
          placeholder="- Company: Acme Corp&#10;- Industry: E-commerce&#10;- Support hours: 9am-5pm EST"
          rows={4}
          {...register('userMd')}
        />
        <p className="text-xs text-muted-foreground text-right">{userMd.length} / 4000</p>
        {errors.userMd && <p className="text-sm text-destructive">{errors.userMd.message}</p>}
      </div>

      {/* Platform Credentials */}
      <div className="space-y-4 border-t pt-6">
        <div>
          <h3 className="text-sm font-medium">Platform Credentials</h3>
          <p className="text-xs text-muted-foreground mt-1">
            Leave empty to keep current. Changing tokens will restart your bot.
          </p>
        </div>

        {/* Platform Token */}
        <div className="space-y-2">
          <Label htmlFor="settings-platformToken">
            {deployment.platform === 'TELEGRAM' && 'Bot Token'}
            {deployment.platform === 'DISCORD' && 'Bot Token'}
            {deployment.platform === 'WHATSAPP' && 'Phone Number'}
            {deployment.platform === 'SLACK' && 'Bot Token'}
            {dep.platformTokenHint && (
              <span className="text-muted-foreground font-normal ml-1">(current: ••••••••)</span>
            )}
          </Label>
          <Input
            id="settings-platformToken"
            type="password"
            placeholder={deployment.platform === 'WHATSAPP' ? '+1234567890' : 'Enter new token...'}
            {...register('platformToken')}
          />
          {errors.platformToken && (
            <p className="text-sm text-destructive">{errors.platformToken.message}</p>
          )}
        </div>

        {/* Slack App Token */}
        {deployment.platform === 'SLACK' && (
          <div className="space-y-2">
            <Label htmlFor="settings-slackAppToken">
              App Token
              {dep.slackAppTokenHint && (
                <span className="text-muted-foreground font-normal ml-1">(current: ••••••••)</span>
              )}
            </Label>
            <Input
              id="settings-slackAppToken"
              type="password"
              placeholder="xapp-..."
              {...register('slackAppToken')}
            />
            {errors.slackAppToken && (
              <p className="text-sm text-destructive">{errors.slackAppToken.message}</p>
            )}
          </div>
        )}

        {/* Owner Chat ID (Telegram only) */}
        {deployment.platform === 'TELEGRAM' && (
          <div className="space-y-2">
            <Label htmlFor="settings-ownerChatId">
              Your Telegram User ID
              <span className="text-muted-foreground font-normal ml-1">(optional)</span>
            </Label>
            <p className="text-xs text-muted-foreground">
              Used for admin notifications. Get it from @userinfobot on Telegram.
            </p>
            <Input id="settings-ownerChatId" placeholder="123456789" {...register('ownerChatId')} />
            {errors.ownerChatId && (
              <p className="text-sm text-destructive">{errors.ownerChatId.message}</p>
            )}
          </div>
        )}
      </div>

      {/* Error */}
      {submitError && <p className="text-sm text-destructive">{submitError}</p>}

      {/* Save */}
      <Button type="submit" disabled={updateMutation.isPending || !isDirty}>
        {updateMutation.isPending ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Saving...
          </>
        ) : (
          'Save Changes'
        )}
      </Button>
    </form>
  );
}
