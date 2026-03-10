import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Loader2, Puzzle, Trash2, Plus, ArrowUp } from 'lucide-react';
import { DeploymentStatus } from '@startclaw/shared';
import type { DeploymentResponse } from '@startclaw/shared';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useSkills, useInstallSkill, useRemoveSkill } from '@/lib/hooks/use-deployments';
import { ApiClientError } from '@/lib/api-client';
import { SkillsMarketplace } from './skills-marketplace';

interface SkillsTabProps {
  deployment: DeploymentResponse;
}

export function SkillsTab({ deployment }: SkillsTabProps) {
  const isRunning = deployment.status === DeploymentStatus.RUNNING;
  const { data: skills, isLoading, error } = useSkills(isRunning ? deployment.id : undefined);
  const installMutation = useInstallSkill();
  const removeMutation = useRemoveSkill();
  const HIDDEN_SKILLS = useMemo(() => new Set(['playwright-browser']), []);
  const visibleSkills = useMemo(
    () => skills?.filter((s) => !HIDDEN_SKILLS.has(s.name)),
    [skills, HIDDEN_SKILLS],
  );
  const [source, setSource] = useState('');
  const [installError, setInstallError] = useState<string | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const scrollContainerRef = useRef<HTMLElement | null>(null);

  const getScrollContainer = useCallback(() => {
    if (!scrollContainerRef.current) {
      scrollContainerRef.current = document.querySelector('main');
    }
    return scrollContainerRef.current;
  }, []);

  useEffect(() => {
    const container = getScrollContainer();
    if (!container) return;
    const onScroll = () => setShowScrollTop(container.scrollTop > 300);
    onScroll();
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      setShowScrollTop(false);
    };
  }, [getScrollContainer]);

  const handleInstall = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = source.trim();
    if (!trimmed) return;

    setInstallError(null);
    installMutation.mutate(
      { id: deployment.id, source: trimmed },
      {
        onSuccess: () => setSource(''),
        onError: (err) => {
          setInstallError(err instanceof ApiClientError ? err.message : 'Failed to install skill');
        },
      },
    );
  };

  if (!isRunning) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          <Puzzle className="h-10 w-10 mx-auto mb-3 opacity-40" />
          <p>Bot must be running to manage skills.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      {/* Installed Skills */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Installed Skills</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Install form */}
          <form onSubmit={handleInstall} className="flex gap-2">
            <Input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="GitHub URL or zip URL"
              disabled={installMutation.isPending}
              className="flex-1"
            />
            <Button type="submit" disabled={installMutation.isPending || !source.trim()}>
              {installMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : (
                <Plus className="h-4 w-4 mr-1" />
              )}
              Install
            </Button>
          </form>
          {installError && <p className="text-sm text-destructive">{installError}</p>}

          {/* Skills list */}
          {isLoading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <p className="text-sm text-destructive">
              {error instanceof ApiClientError ? error.message : 'Failed to load skills'}
            </p>
          ) : !visibleSkills || visibleSkills.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              No skills installed yet.
            </p>
          ) : (
            <div className="space-y-2 max-h-[300px] overflow-y-auto">
              {visibleSkills.map((skill) => (
                <div
                  key={skill.name}
                  className="flex items-center justify-between rounded-lg border p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium truncate">{skill.name}</span>
                      {skill.version && (
                        <span className="text-xs text-muted-foreground">v{skill.version}</span>
                      )}
                    </div>
                    {skill.description && !/^-+$/.test(skill.description.trim()) && (
                      <p className="text-sm text-muted-foreground mt-0.5 truncate">
                        {skill.description}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive shrink-0 ml-2"
                    disabled={removeMutation.isPending}
                    onClick={() => removeMutation.mutate({ id: deployment.id, name: skill.name })}
                  >
                    {removeMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Marketplace */}
      <SkillsMarketplace deploymentId={deployment.id} installedSkills={skills ?? []} />

      {/* Scroll to top */}
      {showScrollTop && (
        <button
          onClick={() => getScrollContainer()?.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-[90px] right-5 z-20 h-10 w-10 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center hover:bg-primary/90 transition-opacity"
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}
