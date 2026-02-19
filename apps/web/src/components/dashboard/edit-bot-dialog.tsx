'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Pencil, Loader2 } from 'lucide-react';
import type { Deployment } from '@startclaw/shared';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useModels, useTemplates, useUpdateDeployment } from '@/lib/hooks/use-deployments';
import { ApiClientError } from '@/lib/api-client';

const editFormSchema = z.object({
  botName: z.string().min(1, 'Bot name is required').max(64),
  model: z.enum(['claude', 'gpt', 'gemini'], { required_error: 'Select a model' }),
  systemPrompt: z.string().max(4000).optional().or(z.literal('')),
});

type EditFormValues = z.infer<typeof editFormSchema>;

interface EditBotDialogProps {
  deployment: Deployment;
}

export function EditBotDialog({ deployment }: EditBotDialogProps) {
  const [open, setOpen] = useState(false);
  const { data: models, isLoading: isLoadingModels } = useModels();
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
      model: deployment.model as 'claude' | 'gpt' | 'gemini',
      systemPrompt: deployment.systemPrompt ?? '',
    },
  });

  const systemPrompt = watch('systemPrompt') ?? '';

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      reset({
        botName: deployment.botName,
        model: deployment.model as 'claude' | 'gpt' | 'gemini',
        systemPrompt: deployment.systemPrompt ?? '',
      });
      setSubmitError(null);
    }
  }

  async function onSubmit(values: EditFormValues) {
    setSubmitError(null);
    try {
      await updateMutation.mutateAsync({
        id: deployment.id,
        input: {
          botName: values.botName,
          model: values.model,
          systemPrompt: values.systemPrompt || null,
        },
      });
      setOpen(false);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSubmitError(error.message);
      } else {
        setSubmitError('Something went wrong. Please try again.');
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil className="h-4 w-4 mr-1" />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>Edit Bot</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col min-h-0 flex-1">
          <div className="space-y-6 overflow-y-auto flex-1 px-1 -mx-1">
            {/* Bot Name */}
            <div className="space-y-2">
              <Label htmlFor="edit-botName">Bot Name</Label>
              <Input id="edit-botName" placeholder="My AI Bot" {...register('botName')} />
              {errors.botName && (
                <p className="text-sm text-destructive">{errors.botName.message}</p>
              )}
            </div>

            {/* AI Model */}
            <div className="space-y-2">
              <Label htmlFor="edit-model">AI Model</Label>
              <select
                id="edit-model"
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

            {/* System Prompt */}
            <div className="space-y-2">
              <Label htmlFor="edit-systemPrompt">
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
                id="edit-systemPrompt"
                placeholder="You are a helpful assistant..."
                rows={4}
                {...register('systemPrompt')}
              />
              <p className="text-xs text-muted-foreground text-right">
                {systemPrompt.length} / 4000
              </p>
              {errors.systemPrompt && (
                <p className="text-sm text-destructive">{errors.systemPrompt.message}</p>
              )}
            </div>

            {/* Error */}
            {submitError && <p className="text-sm text-destructive">{submitError}</p>}
          </div>

          {/* Submit */}
          <div className="border-t pt-4 mt-auto shrink-0">
            <Button
              type="submit"
              disabled={updateMutation.isPending || !isDirty}
              className="w-full"
            >
              {updateMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Changes'
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
