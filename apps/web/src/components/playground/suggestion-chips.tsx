import { ArrowUpRight } from 'lucide-react';

const SUGGESTIONS = [
  'Generate an image of a futuristic city at sunset',
  'Search for the latest AI news today',
  'What is Bitcoin trading at right now?',
  'Find the weather in Tokyo',
];

interface SuggestionChipsProps {
  onSelect: (message: string) => void;
}

export function SuggestionChips({ onSelect }: SuggestionChipsProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-md">
      {SUGGESTIONS.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onSelect(s)}
          className="group flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-card px-3.5 py-2.5 text-left text-[13px] text-muted-foreground hover:text-foreground hover:border-border hover:bg-card/80 transition-all duration-150"
        >
          <span className="line-clamp-1">{s}</span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-0 -translate-y-0.5 translate-x-0.5 group-hover:opacity-50 group-hover:translate-y-0 group-hover:translate-x-0 transition-all duration-150" />
        </button>
      ))}
    </div>
  );
}
