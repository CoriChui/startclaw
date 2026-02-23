import { useMemo } from 'react';
import { Check, Download } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ClawHubSkill } from '@startclaw/shared';

interface SkillSelectorProps {
  skills: ClawHubSkill[];
  selected: string[];
  onChange: (slugs: string[]) => void;
}

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function SkillSelector({ skills, selected, onChange }: SkillSelectorProps) {
  const savedSlugs = useMemo(() => new Set(skills.map((s) => s.slug)), [skills]);

  // Slugs in selected that exist in saved skills (can be toggled)
  const validSelected = useMemo(
    () => selected.filter((slug) => savedSlugs.has(slug)),
    [selected, savedSlugs],
  );

  // Slugs in selected that are NOT in saved skills (orphaned — active on bot but unsaved)
  const orphanedSelected = useMemo(
    () => selected.filter((slug) => !savedSlugs.has(slug)),
    [selected, savedSlugs],
  );

  function toggleSkill(slug: string) {
    if (validSelected.includes(slug)) {
      onChange([...orphanedSelected, ...validSelected.filter((s) => s !== slug)]);
    } else {
      onChange([...orphanedSelected, ...validSelected, slug]);
    }
  }

  if (skills.length === 0 && orphanedSelected.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-4 text-center">
        <p className="text-sm text-muted-foreground">
          No saved skills yet.{' '}
          <Link to="/dashboard/skills" className="underline hover:text-foreground">
            Browse the marketplace
          </Link>{' '}
          to add skills.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Activate skills from{' '}
          <Link to="/dashboard/skills" className="underline hover:text-foreground">
            your saved skills
          </Link>
        </p>
        <span className="text-sm font-medium tabular-nums">
          {validSelected.length + orphanedSelected.length} /{' '}
          {skills.length + orphanedSelected.length} active
        </span>
      </div>

      {/* Orphaned active skills (on bot but not in saved list) */}
      {orphanedSelected.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {orphanedSelected.map((slug) => (
            <span
              key={slug}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1.5 text-sm text-muted-foreground"
            >
              {slug}
              <span className="text-xs opacity-70">(unsaved)</span>
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {skills.map((skill) => {
          const isSelected = validSelected.includes(skill.slug);

          return (
            <button
              key={skill.slug}
              type="button"
              onClick={() => toggleSkill(skill.slug)}
              className={`relative flex items-start gap-3 rounded-lg border p-3 text-left transition-all ${
                isSelected
                  ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                  : 'border-border hover:border-muted-foreground/30 hover:bg-muted/50'
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium truncate">{skill.displayName}</span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{skill.summary}</p>
                {skill.stats.downloads > 0 && (
                  <div className="flex items-center gap-1 mt-1.5 text-xs text-muted-foreground">
                    <Download className="h-3 w-3" />
                    <span>{formatDownloads(skill.stats.downloads)}</span>
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
