'use client';

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2 } from 'lucide-react';
import type { Deployment } from '@startclaw/shared';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  useModels,
  useTemplates,
  useUpdateDeployment,
  useWorkspaceFiles,
} from '@/lib/hooks/use-deployments';
import { ApiClientError } from '@/lib/api-client';

const editFormSchema = z.object({
  botName: z.string().min(1, 'Bot name is required').max(64),
  model: z.string().min(1, 'Select a model'),
  systemPrompt: z.string().max(4000).optional().or(z.literal('')),
  soulMd: z.string().max(4000).optional().or(z.literal('')),
  userMd: z.string().max(4000).optional().or(z.literal('')),
});

type EditFormValues = z.infer<typeof editFormSchema>;

interface SettingsTabProps {
  deployment: Deployment;
}

/** OpenClaw ships default SOUL.md / USER.md templates — treat them as empty. */
const OPENCLAW_DEFAULT_PREFIXES = ['# SOUL.md', '# USER.md'];

function stripDefaultContent(content: string): string {
  const trimmed = content.trimStart();
  if (OPENCLAW_DEFAULT_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) {
    return '';
  }
  return content;
}

export function SettingsTab({ deployment }: SettingsTabProps) {
  const { data: models } = useModels();
  const { data: templates } = useTemplates();
  const { data: workspaceFiles } = useWorkspaceFiles(deployment.id);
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
      soulMd: '',
      userMd: '',
    },
  });

  // Reset form when deployment changes (e.g. after save + refetch)
  useEffect(() => {
    reset({
      botName: deployment.botName,
      model: deployment.model,
      systemPrompt: deployment.systemPrompt ?? '',
      soulMd: stripDefaultContent(workspaceFiles?.soulMd ?? ''),
      userMd: stripDefaultContent(workspaceFiles?.userMd ?? ''),
    });
  }, [deployment.botName, deployment.model, deployment.systemPrompt, workspaceFiles, reset]);

  const systemPrompt = watch('systemPrompt') ?? '';
  const soulMd = watch('soulMd') ?? '';
  const userMd = watch('userMd') ?? '';

  async function onSubmit(values: EditFormValues) {
    setSubmitError(null);
    try {
      await updateMutation.mutateAsync({
        id: deployment.id,
        input: {
          botName: values.botName,
          model: values.model,
          systemPrompt: values.systemPrompt || null,
          soulMd: values.soulMd || null,
          userMd: values.userMd || null,
        },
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

      {/* AI Model */}
      {models && models.length > 0 && (
        <div className="space-y-2">
          <Label>AI Model</Label>
          <div className="flex gap-3">
            {models.map((m) => (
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
      )}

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
