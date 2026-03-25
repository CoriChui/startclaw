import { useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ChatInputProps {
  onSend: (message: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

export function ChatInput({ onSend, disabled, placeholder }: ChatInputProps) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  function handleSubmit() {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setValue('');
    inputRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }

  const canSend = value.trim() && !disabled;

  return (
    <div
      className={cn(
        'flex items-end gap-2 rounded-xl border bg-card px-3 py-2',
        'transition-all duration-150',
        'focus-within:border-primary/30 focus-within:shadow-[0_0_0_1px_hsl(var(--primary)/0.15)]',
      )}
    >
      <textarea
        ref={inputRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder ?? 'Ask anything...'}
        disabled={disabled}
        rows={1}
        enterKeyHint="send"
        className="flex-1 resize-none bg-transparent text-[14px] leading-relaxed placeholder:text-muted-foreground/50 focus:outline-none disabled:opacity-40 max-h-32 min-h-[36px] py-1.5"
        style={{ fieldSizing: 'content' } as React.CSSProperties}
      />
      <button
        type="button"
        onClick={handleSubmit}
        disabled={!canSend}
        className={cn(
          'flex items-center justify-center h-8 w-8 rounded-lg transition-all duration-150 shrink-0',
          canSend
            ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/20 hover:shadow-md hover:shadow-primary/30 active:scale-95'
            : 'bg-muted/50 text-muted-foreground/30',
        )}
      >
        <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}
