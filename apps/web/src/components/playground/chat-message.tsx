import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';
import { Globe } from 'lucide-react';
import type { PlaygroundMessage } from '@/lib/hooks/use-playground';

const TOOL_LABELS: Record<string, string> = {
  http_request: 'Fetching data',
  web_search: 'Searching the web',
  shell: 'Running command',
  memory_store: 'Saving to memory',
  memory_recall: 'Checking memory',
};

export function ChatMessage({ message }: { message: PlaygroundMessage }) {
  const isUser = message.role === 'user';

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary/10 border border-primary/10 px-4 py-2.5 text-[14px] leading-relaxed text-foreground">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {/* Tool call indicator */}
      {message.toolName && message.isStreaming && (
        <div className="flex items-center gap-2 text-[12px] text-muted-foreground/70 pl-0.5">
          <Globe className="h-3 w-3 animate-[pulse_2s_ease-in-out_infinite]" />
          <span>{TOOL_LABELS[message.toolName] ?? message.toolName}</span>
        </div>
      )}

      {/* Bot message content */}
      {message.content ? (
        <div
          className={cn(
            'max-w-[90%] text-[14px] leading-[1.7] text-foreground/90',
            '[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0',
            '[&_strong]:text-foreground [&_strong]:font-semibold',
            '[&_code]:text-[13px] [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded-md [&_code]:font-mono',
            '[&_pre]:my-3 [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-4 [&_pre]:overflow-x-auto [&_pre_code]:bg-transparent [&_pre_code]:p-0',
            '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2',
            '[&_ul]:my-2 [&_ul]:pl-4 [&_ul]:space-y-1 [&_li]:text-foreground/85',
            '[&_ol]:my-2 [&_ol]:pl-4 [&_ol]:space-y-1',
            '[&_h1]:text-lg [&_h1]:font-semibold [&_h1]:mt-4 [&_h1]:mb-2',
            '[&_h2]:text-base [&_h2]:font-semibold [&_h2]:mt-3 [&_h2]:mb-1.5',
            '[&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-2 [&_h3]:mb-1',
            '[&_hr]:my-4 [&_hr]:border-border/50',
            '[&_blockquote]:border-l-2 [&_blockquote]:border-primary/30 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground',
          )}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {message.content.replace(
              /\[IMAGE:[^\]]*\/screenshots\/([^\]]+)\]/g,
              (_match, filename: string) => {
                const base = import.meta.env.VITE_API_URL || '/api';
                return `![Generated image](${base}/screenshots/${filename})`;
              },
            )}
          </ReactMarkdown>
        </div>
      ) : null}

      {/* Typing indicator */}
      {message.isStreaming && !message.content && !message.toolName && (
        <div className="flex items-center gap-1.5 h-6">
          <span className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40"
                style={{
                  animation: 'pulse 1.4s ease-in-out infinite',
                  animationDelay: `${i * 0.2}s`,
                }}
              />
            ))}
          </span>
        </div>
      )}
    </div>
  );
}
