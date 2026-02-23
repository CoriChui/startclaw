import { useState, useEffect, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import type { Deployment } from '@startclaw/shared';

import { Button } from '@/components/ui/button';
import { useUpdateDeployment } from '@/lib/hooks/use-deployments';
import { useUserSkills } from '@/lib/hooks/use-skills';
import { ApiClientError } from '@/lib/api-client';
import { SkillSelector } from '@/components/dashboard/skill-selector';

const SKILLS_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour

interface SkillsTabProps {
  deployment: Deployment;
}

export function SkillsTab({ deployment }: SkillsTabProps) {
  const { data: savedSkills, isLoading: isLoadingSkills } = useUserSkills();
  const updateMutation = useUpdateDeployment();
  const [selected, setSelected] = useState<string[]>(deployment.skills ?? []);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Reset when deployment changes
  useEffect(() => {
    setSelected(deployment.skills ?? []);
  }, [deployment.skills]);

  const isDirty = useMemo(() => {
    const current = deployment.skills ?? [];
    if (selected.length !== current.length) return true;
    return selected.some((s, i) => s !== current[i]);
  }, [selected, deployment.skills]);

  // Skills cooldown
  const cooldownRemaining = useMemo(() => {
    if (!deployment.lastSkillsChangedAt) return 0;
    const elapsed = Date.now() - new Date(deployment.lastSkillsChangedAt).getTime();
    return Math.max(0, SKILLS_COOLDOWN_MS - elapsed);
  }, [deployment.lastSkillsChangedAt]);
  const isOnCooldown = cooldownRemaining > 0;
  const cooldownMinutes = Math.ceil(cooldownRemaining / 60_000);

  async function onSave() {
    setSubmitError(null);
    try {
      await updateMutation.mutateAsync({
        id: deployment.id,
        input: { skills: selected },
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSubmitError(error.message);
      } else {
        setSubmitError('Something went wrong. Please try again.');
      }
    }
  }

  if (isLoadingSkills) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl">
      {savedSkills && (
        <SkillSelector skills={savedSkills} selected={selected} onChange={setSelected} />
      )}

      <p className="text-xs text-muted-foreground">Changing skills will restart your bot</p>

      {isOnCooldown && (
        <p className="text-sm text-amber-500">Skills can be changed in {cooldownMinutes} min</p>
      )}

      {submitError && <p className="text-sm text-destructive">{submitError}</p>}

      <Button onClick={onSave} disabled={updateMutation.isPending || !isDirty || isOnCooldown}>
        {updateMutation.isPending ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Saving...
          </>
        ) : (
          'Save Skills'
        )}
      </Button>
    </div>
  );
}
