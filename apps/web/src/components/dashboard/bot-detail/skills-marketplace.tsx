import { useState, useMemo, useRef, useCallback } from 'react';
import { Check, Loader2, Package, Search, Download, X } from 'lucide-react';
import type { SkillInfo } from '@startclaw/shared';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useSkillsCatalog, useInstallSkill } from '@/lib/hooks/use-deployments';
import { ApiClientError } from '@/lib/api-client';

const PAGE_SIZE = 30;

interface SkillsMarketplaceProps {
  deploymentId: string;
  installedSkills: SkillInfo[];
}

export function SkillsMarketplace({ deploymentId, installedSkills }: SkillsMarketplaceProps) {
  const { data: catalog, isLoading, error } = useSkillsCatalog();
  const installMutation = useInstallSkill();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const installedNames = useMemo(
    () => new Set(installedSkills.map((s) => s.name)),
    [installedSkills],
  );

  const categories = useMemo(() => {
    if (!catalog) return ['All'];
    const cats = [...new Set(catalog.map((s) => s.category))].sort();
    return ['All', ...cats];
  }, [catalog]);

  const filtered = useMemo(() => {
    if (!catalog) return [];
    return catalog.filter((skill) => {
      if (category !== 'All' && skill.category !== category) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          skill.name.toLowerCase().includes(q) ||
          skill.description.toLowerCase().includes(q) ||
          skill.author.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [catalog, search, category]);

  // Reset visible count when filters change
  const prevFilterKey = useRef('');
  const filterKey = `${category}|${search}`;
  if (filterKey !== prevFilterKey.current) {
    prevFilterKey.current = filterKey;
    if (visibleCount !== PAGE_SIZE) {
      setVisibleCount(PAGE_SIZE);
    }
  }

  const visibleSkills = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;

  // Intersection observer for infinite scroll
  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (observerRef.current) observerRef.current.disconnect();
      if (!node || !hasMore) return;

      observerRef.current = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting) {
            setVisibleCount((prev) => prev + PAGE_SIZE);
          }
        },
        { threshold: 0.1 },
      );
      observerRef.current.observe(node);
    },
    [hasMore],
  );

  const toggleSelect = (name: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const handleBatchInstall = async () => {
    if (selected.size === 0) return;
    setInstalling(true);
    setInstallError(null);

    try {
      for (const name of selected) {
        const skill = catalog?.find((s) => s.name === name);
        if (!skill) continue;
        await installMutation.mutateAsync({ id: deploymentId, source: skill.url });
      }
      setSelected(new Set());
    } catch (err) {
      setInstallError(
        err instanceof ApiClientError ? err.message : 'Failed to install some skills',
      );
    } finally {
      setInstalling(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-8 text-center text-muted-foreground">
        <p className="text-sm">Failed to load skill catalog.</p>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      {/* Sticky toolbar */}
      <div className="sticky top-0 z-10 bg-background pt-3 pb-3 space-y-3 border-b min-w-0">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold shrink-0">
            Skill Marketplace
            {catalog && (
              <span className="text-xs font-normal text-muted-foreground ml-2">
                {catalog.length} skills
              </span>
            )}
          </h3>

          {/* Install action — appears inline when skills selected */}
          {selected.size > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setSelected(new Set())}
                disabled={installing}
              >
                <X className="h-4 w-4" />
              </Button>
              <Button size="sm" disabled={installing} onClick={handleBatchInstall}>
                {installing ? (
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <Download className="h-4 w-4 mr-1" />
                )}
                Install {selected.size}
              </Button>
            </div>
          )}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search skills..."
            className="pl-9"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto scrollbar-thin max-w-full">
          {categories.map((cat) => (
            <Badge
              key={cat}
              variant={category === cat ? 'default' : 'outline'}
              className="cursor-pointer select-none text-xs whitespace-nowrap shrink-0"
              onClick={() => setCategory(cat)}
            >
              {cat}
            </Badge>
          ))}
        </div>
      </div>

      {installError && <p className="text-sm text-destructive mt-3">{installError}</p>}

      {/* Skills grid */}
      <div className="pt-4">
        {filtered.length === 0 ? (
          <div className="py-8 text-center text-muted-foreground">
            <Package className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm">No skills found.</p>
          </div>
        ) : (
          <div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleSkills.map((skill) => {
                const isInstalled = installedNames.has(skill.name);
                const isSelected = selected.has(skill.name);

                return (
                  <button
                    key={skill.name}
                    type="button"
                    disabled={isInstalled}
                    onClick={() => toggleSelect(skill.name)}
                    className={`relative text-left rounded-lg border p-3 transition-colors ${
                      isInstalled
                        ? 'opacity-50 cursor-not-allowed bg-muted/30'
                        : isSelected
                          ? 'border-primary bg-primary/5 ring-1 ring-primary'
                          : 'hover:border-muted-foreground/30 cursor-pointer'
                    }`}
                  >
                    {isSelected && (
                      <div className="absolute top-2 right-2">
                        <Check className="h-4 w-4 text-primary" />
                      </div>
                    )}
                    <div className="font-medium text-sm truncate pr-6">{skill.name}</div>
                    {skill.description && (
                      <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                        {skill.description}
                      </p>
                    )}
                    <div className="flex items-center gap-2 mt-2">
                      <span className="text-xs text-muted-foreground">by {skill.author}</span>
                      {isInstalled && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                          Installed
                        </Badge>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {hasMore && (
              <div ref={sentinelRef} className="flex justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            )}

            {!hasMore && filtered.length > PAGE_SIZE && (
              <p className="text-xs text-muted-foreground text-center pt-4">
                Showing all {filtered.length} skills
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
