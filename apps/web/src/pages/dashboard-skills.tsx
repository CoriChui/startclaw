import { useState, useMemo, useEffect, useCallback } from 'react';
import { Loader2, Download, Star, Check, X } from 'lucide-react';
import type { ClawHubSkill } from '@startclaw/shared';
import { Button } from '@/components/ui/button';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { useSkillsInfinite, useUserSkills, useSaveUserSkills } from '@/lib/hooks/use-skills';

const MAX_SKILLS = 3;

const CATEGORY_LABELS: Record<string, string> = {
  development: 'Development',
  devops: 'DevOps',
  research: 'Research',
  productivity: 'Productivity',
  communication: 'Communication',
  marketing: 'Marketing',
  integrations: 'Integrations',
  automation: 'Automation',
  security: 'Security',
  other: 'Other',
};

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export default function SkillsPage() {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [selected, setSelected] = useState<ClawHubSkill[]>([]);

  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useSkillsInfinite(activeCategory);

  const { data: savedSkills, isLoading: isLoadingSaved } = useUserSkills();
  const saveMutation = useSaveUserSkills();

  // Initialize selection from saved skills
  useEffect(() => {
    if (savedSkills) {
      setSelected(savedSkills);
    }
  }, [savedSkills]);

  const savedSlugs = useMemo(() => new Set((savedSkills ?? []).map((s) => s.slug)), [savedSkills]);
  const selectedSlugs = useMemo(() => new Set(selected.map((s) => s.slug)), [selected]);

  const isDirty = useMemo(() => {
    if (!savedSkills) return false;
    if (selected.length !== savedSkills.length) return true;
    return selected.some((s) => !savedSlugs.has(s.slug));
  }, [selected, savedSkills, savedSlugs]);

  const allSkills = useMemo(() => data?.pages.flatMap((p) => p.skills) ?? [], [data]);
  const total = data?.pages[0]?.total ?? 0;

  const categories = useMemo(() => {
    if (!allSkills.length || activeCategory !== null) return [];
    const counts = new Map<string, number>();
    for (const skill of allSkills) {
      counts.set(skill.category, (counts.get(skill.category) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => {
        if (a[0] === 'other') return 1;
        if (b[0] === 'other') return -1;
        return b[1] - a[1];
      })
      .map(([cat, count]) => ({ cat, count }));
  }, [allSkills, activeCategory]);

  const filteredSkills = useMemo(() => {
    if (!search) return allSkills;
    const q = search.toLowerCase();
    return allSkills.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.summary.toLowerCase().includes(q),
    );
  }, [allSkills, search]);

  const remaining = total - allSkills.length;

  const toggleSkill = useCallback((skill: ClawHubSkill) => {
    setSelected((prev) => {
      if (prev.some((s) => s.slug === skill.slug)) {
        return prev.filter((s) => s.slug !== skill.slug);
      }
      if (prev.length >= MAX_SKILLS) return prev;
      return [...prev, skill];
    });
  }, []);

  const removeSkill = useCallback((slug: string) => {
    setSelected((prev) => prev.filter((s) => s.slug !== slug));
  }, []);

  const isAtMax = selected.length >= MAX_SKILLS;

  if (isLoading || isLoadingSaved) {
    return (
      <>
        <DashboardHeader title="Skills" />
        <div className="flex justify-center items-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </>
    );
  }

  return (
    <>
      <DashboardHeader title="Skills" />
      <div className="p-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Skills Marketplace</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Save up to {MAX_SKILLS} skills. Activate them per bot in deploy settings.
          </p>
        </div>

        {/* Selected skills bar */}
        <div className="mb-6 rounded-lg border border-border bg-muted/30 p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium">
              Saved{' '}
              <span className="text-muted-foreground tabular-nums">
                {selected.length} / {MAX_SKILLS}
              </span>
            </span>
            <Button
              size="sm"
              disabled={!isDirty || saveMutation.isPending}
              onClick={() => saveMutation.mutate(selected.map((s) => s.slug))}
            >
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save'
              )}
            </Button>
          </div>
          {selected.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No skills saved. Click on a skill below to add it.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {selected.map((skill) => {
                const isSaved = savedSlugs.has(skill.slug);
                return (
                  <span
                    key={skill.slug}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ${
                      isSaved
                        ? 'bg-primary/15 text-primary border border-primary/30'
                        : 'bg-muted text-foreground border border-border'
                    }`}
                  >
                    {isSaved && <Check className="h-3 w-3" />}
                    {skill.displayName}
                    <button
                      type="button"
                      onClick={() => removeSkill(skill.slug)}
                      className="ml-0.5 rounded-full p-0.5 hover:bg-background/50 transition-colors"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Category tabs */}
        <div className="flex gap-2 overflow-x-auto pb-3 mb-4 scrollbar-hide">
          <button
            type="button"
            onClick={() => setActiveCategory(null)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
              activeCategory === null
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            All
            {activeCategory === null && <span className="ml-1.5 text-xs opacity-70">{total}</span>}
          </button>
          {categories.map(({ cat, count }) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
                activeCategory === cat
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {CATEGORY_LABELS[cat] ?? cat}
              <span className="ml-1.5 text-xs opacity-70">{count}</span>
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="mb-4">
          <input
            type="text"
            placeholder="Search skills..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex h-9 w-full max-w-sm rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>

        {/* Skills grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredSkills.map((skill) => {
            const isSelected = selectedSlugs.has(skill.slug);
            const isSaved = savedSlugs.has(skill.slug);
            const isDisabled = !isSelected && isAtMax;

            return (
              <button
                key={skill.slug}
                type="button"
                onClick={() => toggleSkill(skill)}
                disabled={isDisabled}
                className={`group relative flex flex-col rounded-lg border p-4 text-left transition-all ${
                  isSaved
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                    : isSelected
                      ? 'border-primary/60 bg-primary/5'
                      : isDisabled
                        ? 'opacity-50 cursor-not-allowed border-border'
                        : 'border-border hover:border-muted-foreground/30 hover:bg-muted/50 cursor-pointer'
                }`}
              >
                {isSaved && (
                  <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                    <Check className="h-2.5 w-2.5" />
                    Saved
                  </span>
                )}
                {isSelected && !isSaved && (
                  <span className="absolute top-2 right-2 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    Selected
                  </span>
                )}

                <span className="text-sm font-semibold pr-16">{skill.displayName}</span>
                <p className="mt-1 text-xs text-muted-foreground line-clamp-2 flex-1">
                  {skill.summary}
                </p>
                <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground">
                  {skill.stats.downloads > 0 && (
                    <span className="flex items-center gap-1">
                      <Download className="h-3 w-3" />
                      {formatNumber(skill.stats.downloads)}
                    </span>
                  )}
                  {skill.stats.stars > 0 && (
                    <span className="flex items-center gap-1">
                      <Star className="h-3 w-3" />
                      {formatNumber(skill.stats.stars)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Load more */}
        {hasNextPage && !search && (
          <div className="flex justify-center mt-6">
            <Button variant="outline" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
              {isFetchingNextPage ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading...
                </>
              ) : (
                `Show more (${remaining} remaining)`
              )}
            </Button>
          </div>
        )}

        {filteredSkills.length === 0 && (
          <p className="text-center text-sm text-muted-foreground py-8">
            No skills found matching your search.
          </p>
        )}
      </div>
    </>
  );
}
