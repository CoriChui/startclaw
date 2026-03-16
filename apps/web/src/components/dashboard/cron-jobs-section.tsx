import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ChevronDown, ChevronRight, Clock, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import type { CronJob, CronJobSchedule } from '@startclaw/shared';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { useCronJobs, useUpdateCronJobs } from '@/lib/hooks/use-deployments';
import { ApiClientError } from '@/lib/api-client';

const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Moscow',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Australia/Sydney',
  'Pacific/Auckland',
];

const cronJobFormSchema = z
  .object({
    name: z.string().min(1, 'Name is required').max(100),
    scheduleKind: z.enum(['cron', 'every']),
    expr: z.string().max(100).optional().or(z.literal('')),
    intervalValue: z.coerce.number().int().min(1).optional(),
    intervalUnit: z.enum(['minutes', 'hours']).optional(),
    tz: z.string(),
    message: z.string().min(1, 'Message is required').max(2000),
  })
  .superRefine((data, ctx) => {
    if (data.scheduleKind === 'cron' && !data.expr) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Cron expression is required',
        path: ['expr'],
      });
    }
    if (data.scheduleKind === 'every') {
      if (!data.intervalValue || data.intervalValue < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Interval is required (min 1)',
          path: ['intervalValue'],
        });
      }
      if (data.intervalUnit === 'minutes' && data.intervalValue && data.intervalValue < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Minimum interval is 1 minute',
          path: ['intervalValue'],
        });
      }
    }
  });

type CronJobFormValues = z.infer<typeof cronJobFormSchema>;

function describeSchedule(schedule: CronJobSchedule): string {
  if (schedule.kind === 'cron') {
    return describeCronExpr(schedule.expr ?? '');
  }
  if (schedule.everyMs) {
    const minutes = schedule.everyMs / 60_000;
    if (minutes >= 60 && minutes % 60 === 0) {
      const hours = minutes / 60;
      return `Every ${hours} hour${hours > 1 ? 's' : ''}`;
    }
    return `Every ${minutes} minute${minutes > 1 ? 's' : ''}`;
  }
  return 'Unknown schedule';
}

/** Convert a 5-field cron expression to a human-readable string. */
function describeCronExpr(expr: string): string {
  if (!expr) return 'No schedule';
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return `Cron: ${expr}`;

  const [minute, hour, dayOfMonth, month, dayOfWeek] = parts;

  // Every minute
  if (minute === '*' && hour === '*') return 'Every minute';

  // Every N minutes
  if (minute?.startsWith('*/') && hour === '*') {
    return `Every ${minute.slice(2)} minutes`;
  }

  // Every hour at :MM
  if (minute !== '*' && hour === '*' && dayOfMonth === '*') {
    return `Every hour at :${minute!.padStart(2, '0')}`;
  }

  // Daily at HH:MM
  if (minute !== '*' && hour !== '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
    return `Daily at ${hour!.padStart(2, '0')}:${minute!.padStart(2, '0')}`;
  }

  // Specific weekdays
  if (dayOfWeek !== '*' && dayOfMonth === '*') {
    const dayNames: Record<string, string> = {
      '0': 'Sun',
      '1': 'Mon',
      '2': 'Tue',
      '3': 'Wed',
      '4': 'Thu',
      '5': 'Fri',
      '6': 'Sat',
      '7': 'Sun',
    };
    const days = dayOfWeek
      .split(',')
      .map((d) => dayNames[d] ?? d)
      .join(', ');
    if (minute !== '*' && hour !== '*') {
      return `${days} at ${hour!.padStart(2, '0')}:${minute!.padStart(2, '0')}`;
    }
    return `${days}`;
  }

  return `Cron: ${expr}`;
}

function formValuesToSchedule(values: CronJobFormValues): CronJobSchedule {
  if (values.scheduleKind === 'cron') {
    return { kind: 'cron', expr: values.expr, tz: values.tz };
  }
  const multiplier = values.intervalUnit === 'hours' ? 3_600_000 : 60_000;
  return { kind: 'every', everyMs: (values.intervalValue ?? 1) * multiplier, tz: values.tz };
}

function scheduleToFormValues(schedule: CronJobSchedule): Partial<CronJobFormValues> {
  if (schedule.kind === 'cron') {
    return { scheduleKind: 'cron', expr: schedule.expr ?? '', tz: schedule.tz ?? 'UTC' };
  }
  const totalMinutes = (schedule.everyMs ?? 60_000) / 60_000;
  if (totalMinutes >= 60 && totalMinutes % 60 === 0) {
    return {
      scheduleKind: 'every',
      intervalValue: totalMinutes / 60,
      intervalUnit: 'hours',
      tz: schedule.tz ?? 'UTC',
    };
  }
  return {
    scheduleKind: 'every',
    intervalValue: totalMinutes,
    intervalUnit: 'minutes',
    tz: schedule.tz ?? 'UTC',
  };
}

interface CronJobsSectionProps {
  deploymentId: string;
  collapsible?: boolean;
}

export function CronJobsSection({ deploymentId, collapsible = true }: CronJobsSectionProps) {
  const [expanded, setExpanded] = useState(!collapsible);
  const [editingJob, setEditingJob] = useState<CronJob | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { data: cronJobs = [], isLoading } = useCronJobs(deploymentId);
  const updateMutation = useUpdateCronJobs();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CronJobFormValues>({
    resolver: zodResolver(cronJobFormSchema),
    defaultValues: {
      name: '',
      scheduleKind: 'cron',
      expr: '',
      intervalValue: 60,
      intervalUnit: 'minutes',
      tz: 'UTC',
      message: '',
    },
  });

  const scheduleKind = watch('scheduleKind');
  const message = watch('message') ?? '';

  function openAddForm() {
    setEditingJob(null);
    reset({
      name: '',
      scheduleKind: 'cron',
      expr: '',
      intervalValue: 60,
      intervalUnit: 'minutes',
      tz: 'UTC',
      message: '',
    });
    setShowForm(true);
    setSaveError(null);
  }

  function openEditForm(job: CronJob) {
    setEditingJob(job);
    const scheduleValues = scheduleToFormValues(job.schedule);
    reset({
      name: job.name,
      scheduleKind: scheduleValues.scheduleKind ?? 'cron',
      expr: scheduleValues.expr ?? '',
      intervalValue: scheduleValues.intervalValue ?? 60,
      intervalUnit: scheduleValues.intervalUnit ?? 'minutes',
      tz: scheduleValues.tz ?? 'UTC',
      message: job.message,
    });
    setShowForm(true);
    setSaveError(null);
  }

  function closeForm() {
    setShowForm(false);
    setEditingJob(null);
    setSaveError(null);
  }

  async function saveJobs(updatedJobs: CronJob[]) {
    setSaveError(null);
    try {
      await updateMutation.mutateAsync({ id: deploymentId, jobs: updatedJobs });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSaveError(error.message);
      } else {
        setSaveError('Failed to save cron jobs');
      }
      throw error;
    }
  }

  async function onSubmitForm(values: CronJobFormValues) {
    const schedule = formValuesToSchedule(values);
    const updatedJobs = [...cronJobs];

    if (editingJob) {
      const idx = updatedJobs.findIndex((j) => j.jobId === editingJob.jobId);
      if (idx !== -1) {
        updatedJobs[idx] = {
          ...updatedJobs[idx],
          name: values.name,
          schedule,
          message: values.message,
        };
      }
    } else {
      updatedJobs.push({
        jobId: crypto.randomUUID(),
        name: values.name,
        enabled: true,
        schedule,
        message: values.message,
      });
    }

    try {
      await saveJobs(updatedJobs);
      closeForm();
    } catch {
      // error already set in saveJobs
    }
  }

  async function toggleJob(jobId: string) {
    const updatedJobs = cronJobs.map((j) =>
      j.jobId === jobId ? { ...j, enabled: !j.enabled } : j,
    );
    try {
      await saveJobs(updatedJobs);
    } catch {
      // error already set
    }
  }

  async function deleteJob(jobId: string) {
    const updatedJobs = cronJobs.filter((j) => j.jobId !== jobId);
    try {
      await saveJobs(updatedJobs);
    } catch {
      // error already set
    }
  }

  return (
    <div className={collapsible ? 'border rounded-md' : ''}>
      {collapsible && (
        <button
          type="button"
          className="flex items-center justify-between w-full px-4 py-3 text-sm font-medium text-left hover:bg-muted/50 transition-colors"
          onClick={() => setExpanded(!expanded)}
        >
          <span className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-muted-foreground" />
            Scheduled Tasks
            {cronJobs.length > 0 && (
              <span className="text-xs text-muted-foreground">({cronJobs.length})</span>
            )}
          </span>
          {expanded ? (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          )}
        </button>
      )}

      {expanded && (
        <div className={collapsible ? 'px-4 pb-4 border-t space-y-3 pt-3' : 'space-y-3'}>
          {isLoading && (
            <div className="flex items-center justify-center py-4">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            </div>
          )}

          {!isLoading && cronJobs.length === 0 && !showForm && (
            <p className="text-sm text-muted-foreground py-2">
              No scheduled tasks yet. Add one to have your bot run actions automatically.
            </p>
          )}

          {/* Job list */}
          {!isLoading &&
            cronJobs.map((job) => (
              <div
                key={job.jobId}
                className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3 rounded-md border px-3 py-2.5"
              >
                <div className="flex-1 min-w-0 space-y-1">
                  <span className="text-sm font-medium">{job.name}</span>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3 shrink-0" />
                    <span>{describeSchedule(job.schedule)}</span>
                    {job.schedule.tz && (
                      <span className="text-muted-foreground/60">{job.schedule.tz}</span>
                    )}
                    {job.schedule.kind === 'cron' && job.schedule.expr && (
                      <code className="bg-muted px-1 py-0.5 rounded text-[10px] font-mono">
                        {job.schedule.expr}
                      </code>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground/80 line-clamp-2">{job.message}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0 sm:mt-0.5">
                  <Switch
                    checked={job.enabled}
                    onCheckedChange={() => void toggleJob(job.jobId)}
                    disabled={updateMutation.isPending}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 sm:h-7 sm:w-7"
                    onClick={() => openEditForm(job)}
                    disabled={updateMutation.isPending}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 sm:h-7 sm:w-7 text-destructive hover:text-destructive"
                    onClick={() => void deleteJob(job.jobId)}
                    disabled={updateMutation.isPending}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}

          {/* Add / Edit form */}
          {showForm && (
            <div className="space-y-3 rounded-md border p-3">
              <div className="space-y-1.5">
                <Label htmlFor="cron-name">Name</Label>
                <Input id="cron-name" placeholder="Daily Summary" {...register('name')} />
                {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label>Schedule Type</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={scheduleKind}
                  onChange={(e) =>
                    setValue('scheduleKind', e.target.value as 'cron' | 'every', {
                      shouldValidate: true,
                    })
                  }
                >
                  <option value="cron">Cron Expression</option>
                  <option value="every">Interval</option>
                </select>
              </div>

              {scheduleKind === 'cron' && (
                <div className="space-y-1.5">
                  <Label htmlFor="cron-expr">Cron Expression</Label>
                  <Input id="cron-expr" placeholder="0 9 * * *" {...register('expr')} />
                  <p className="text-xs text-muted-foreground">
                    5-field format: minute hour day month weekday
                  </p>
                  {errors.expr && <p className="text-xs text-destructive">{errors.expr.message}</p>}
                </div>
              )}

              {scheduleKind === 'every' && (
                <div className="space-y-1.5">
                  <Label>Interval</Label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      type="number"
                      min={1}
                      className="w-full sm:w-24"
                      {...register('intervalValue', { valueAsNumber: true })}
                    />
                    <select
                      className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      {...register('intervalUnit')}
                    >
                      <option value="minutes">minutes</option>
                      <option value="hours">hours</option>
                    </select>
                  </div>
                  {errors.intervalValue && (
                    <p className="text-xs text-destructive">{errors.intervalValue.message}</p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label>Timezone</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  {...register('tz')}
                >
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cron-message">Message</Label>
                <Textarea
                  id="cron-message"
                  placeholder="What should the bot do?"
                  rows={3}
                  {...register('message')}
                />
                <p className="text-xs text-muted-foreground text-right">{message.length} / 2000</p>
                {errors.message && (
                  <p className="text-xs text-destructive">{errors.message.message}</p>
                )}
              </div>

              {saveError && <p className="text-xs text-destructive">{saveError}</p>}

              <div className="flex gap-2 justify-end">
                <Button type="button" variant="outline" size="sm" onClick={closeForm}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={updateMutation.isPending}
                  onClick={handleSubmit(onSubmitForm)}
                >
                  {updateMutation.isPending ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  {editingJob ? 'Update' : 'Add'}
                </Button>
              </div>
            </div>
          )}

          {/* Add button */}
          {!showForm && cronJobs.length < 20 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={openAddForm}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add Scheduled Task
            </Button>
          )}

          {cronJobs.length >= 20 && !showForm && (
            <p className="text-xs text-muted-foreground text-center">
              Maximum of 20 scheduled tasks reached
            </p>
          )}
        </div>
      )}
    </div>
  );
}
