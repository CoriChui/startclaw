'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Bot, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { useCreateDeployment, useModels } from '@/lib/hooks/use-deployments';
import { ApiClientError } from '@/lib/api-client';

const deployFormSchema = z.object({
  botName: z.string().min(1, 'Bot name is required').max(64),
  telegramToken: z
    .string()
    .min(1, 'Telegram bot token is required')
    .regex(/^\d+:[A-Za-z0-9_-]+$/, 'Invalid Telegram bot token format'),
  model: z.enum(['claude', 'gpt', 'gemini'], { required_error: 'Select a model' }),
  systemPrompt: z.string().max(4000).optional().or(z.literal('')),
});

type DeployFormValues = z.infer<typeof deployFormSchema>;

export function DeployForm() {
  const { data: models, isLoading: isLoadingModels } = useModels();
  const mutation = useCreateDeployment();

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<DeployFormValues>({
    resolver: zodResolver(deployFormSchema),
    defaultValues: {
      botName: '',
      telegramToken: '',
      model: 'claude',
      systemPrompt: '',
    },
  });

  const systemPrompt = watch('systemPrompt') ?? '';

  async function onSubmit(values: DeployFormValues) {
    await mutation.mutateAsync(values);
    reset();
    mutation.reset();
  }

  const mutationError =
    mutation.error instanceof ApiClientError ? mutation.error.message : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Deploy New Bot</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          {/* Bot Name */}
          <div className="space-y-2">
            <Label htmlFor="botName">Bot Name</Label>
            <Input
              id="botName"
              placeholder="My Telegram Bot"
              {...register('botName')}
            />
            {errors.botName && (
              <p className="text-sm text-destructive">{errors.botName.message}</p>
            )}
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
              {models && models.length > 0
                ? models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))
                : (
                  <>
                    <option value="claude">Claude</option>
                    <option value="gpt">GPT</option>
                    <option value="gemini">Gemini</option>
                  </>
                )}
            </select>
            {errors.model && (
              <p className="text-sm text-destructive">{errors.model.message}</p>
            )}
          </div>

          {/* Telegram Bot Token */}
          <div className="space-y-2">
            <Label htmlFor="telegramToken">Telegram Bot Token</Label>
            <Input
              id="telegramToken"
              placeholder="123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
              {...register('telegramToken')}
            />
            {errors.telegramToken && (
              <p className="text-sm text-destructive">{errors.telegramToken.message}</p>
            )}

            {/* BotFather mini-guide */}
            <div className="bg-muted rounded-lg p-4 border mt-2">
              <div className="flex items-center gap-2 mb-2">
                <Bot className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">How to get your bot token</span>
              </div>
              <ol className="text-sm text-muted-foreground space-y-1 list-decimal list-inside">
                <li>Open Telegram and search for @BotFather</li>
                <li>Send /newbot command</li>
                <li>Follow the prompts to name your bot</li>
                <li>Copy the token BotFather provides</li>
              </ol>
            </div>
          </div>

          {/* System Prompt */}
          <div className="space-y-2">
            <Label htmlFor="systemPrompt">
              System Prompt{' '}
              <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Textarea
              id="systemPrompt"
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

          {/* Mutation error */}
          {mutationError && (
            <p className="text-sm text-destructive">{mutationError}</p>
          )}

          {/* Submit */}
          <Button type="submit" disabled={mutation.isPending} className="w-full">
            {mutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Deploying...
              </>
            ) : (
              'Deploy Bot'
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
