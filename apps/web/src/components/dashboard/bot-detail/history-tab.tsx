import { useState, useMemo } from 'react';
import Markdown from 'react-markdown';
import {
  Loader2,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Wrench,
  Clock,
  Zap,
  MessageSquare,
  User,
  RefreshCw,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useQuery } from '@tanstack/react-query';
import { useSessionHistory } from '@/lib/hooks/use-deployments';
import { sharedBotApi } from '@/lib/api-client';
import type { SessionTurnResponse, SessionToolCall } from '@startclaw/shared';

const PAGE_SIZE = 50;
const BOT_RESPONSE_COLLAPSE_LINES = 6;
const TOOL_RESULT_COLLAPSE_CHARS = 300;

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatBytes(chars: number): string {
  if (chars >= 1024) return `${(chars / 1024).toFixed(1)}KB`;
  return `${chars}B`;
}

function formatDuration(ms: number): string {
  if (ms >= 60_000) return `${(ms / 60_000).toFixed(1)}m`;
  if (ms >= 1_000) return `${(ms / 1_000).toFixed(1)}s`;
  return `${ms}ms`;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  const now = Date.now();
  const diffMs = now - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return d.toLocaleDateString();
}

function formatFullTimestamp(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max) + '…';
}

function tryFormatJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

interface Session {
  id: string;
  startedAt: string;
  turns: SessionTurnResponse[];
}

const SESSION_GAP_MS = 30 * 60 * 1000;

function groupIntoSessions(turns: SessionTurnResponse[]): Session[] {
  if (turns.length === 0) return [];

  const sessions: Session[] = [];
  let current: SessionTurnResponse[] = [turns[0]];
  let sessionIdx = 0;

  for (let i = 1; i < turns.length; i++) {
    const prev = new Date(turns[i - 1].timestamp).getTime();
    const curr = new Date(turns[i].timestamp).getTime();
    const gap = Math.abs(curr - prev);

    if (gap >= SESSION_GAP_MS) {
      sessions.push({
        id: `session-${sessionIdx}`,
        startedAt: current[0].timestamp,
        turns: current,
      });
      sessionIdx++;
      current = [turns[i]];
    } else {
      current.push(turns[i]);
    }
  }

  sessions.push({
    id: `session-${sessionIdx}`,
    startedAt: current[0].timestamp,
    turns: current,
  });

  return sessions;
}

function CollapsibleResponse({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const lines = text.split('\n');
  const isLong = lines.length > BOT_RESPONSE_COLLAPSE_LINES;
  const displayText =
    isLong && !expanded ? lines.slice(0, BOT_RESPONSE_COLLAPSE_LINES).join('\n') : text;

  return (
    <div>
      <div className="prose prose-sm dark:prose-invert max-w-none prose-p:my-1 prose-li:my-0.5 prose-ul:my-1 prose-ol:my-1 prose-pre:my-1 prose-headings:my-2 prose-code:text-xs prose-code:before:content-none prose-code:after:content-none">
        <Markdown>{displayText}</Markdown>
      </div>
      {isLong && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="text-xs text-primary hover:underline mt-1"
        >
          {expanded
            ? 'Show less'
            : `Show more (${lines.length - BOT_RESPONSE_COLLAPSE_LINES} more lines)`}
        </button>
      )}
    </div>
  );
}

/** Collapsible pre block for tool arguments/results. Shows summary by default for large content. */
function CollapsiblePre({ label, text }: { label: string; text: string }) {
  const [expanded, setExpanded] = useState(false);
  const formatted = label === 'Arguments' ? tryFormatJson(text) : text;
  const isLong = formatted.length > TOOL_RESULT_COLLAPSE_CHARS;

  if (!isLong) {
    return (
      <pre className="text-xs border rounded p-2 overflow-x-auto max-h-[150px] overflow-y-auto whitespace-pre-wrap break-all font-mono">
        {formatted}
      </pre>
    );
  }

  if (!expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        className="text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        {label} ({formatBytes(text.length)}) — click to expand
      </button>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-end mb-1">
        <button
          onClick={() => setExpanded(false)}
          className="text-[10px] text-primary hover:underline"
        >
          Collapse
        </button>
      </div>
      <pre className="text-xs border rounded p-2 overflow-x-auto max-h-[150px] overflow-y-auto whitespace-pre-wrap break-all font-mono">
        {formatted}
      </pre>
    </div>
  );
}

function ToolCallBlock({ toolCall }: { toolCall: SessionToolCall }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div>
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-1.5 w-full text-left text-xs py-0.5 hover:text-foreground transition-colors text-muted-foreground"
      >
        <Wrench className="h-3 w-3 shrink-0" />
        <span className="font-mono font-medium text-foreground">{toolCall.tool}</span>
        <span className="ml-auto flex items-center gap-2">
          {toolCall.durationMs > 0 && <span>{formatDuration(toolCall.durationMs)}</span>}
          {toolCall.success ? (
            <CheckCircle2 className="h-3 w-3 text-green-500" />
          ) : (
            <XCircle className="h-3 w-3 text-red-500" />
          )}
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </span>
      </button>
      {expanded && (
        <div className="ml-[18px] mt-1.5 mb-2 space-y-1.5">
          {toolCall.arguments && (
            <div>
              <p className="text-[10px] text-muted-foreground mb-0.5">input</p>
              <CollapsiblePre label="Input" text={toolCall.arguments} />
            </div>
          )}
          {toolCall.output && (
            <div>
              <p className="text-[10px] text-muted-foreground mb-0.5">output</p>
              <CollapsiblePre label="Output" text={toolCall.output} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TurnCard({ turn, isLast }: { turn: SessionTurnResponse; isLast: boolean }) {
  const [expanded, setExpanded] = useState(!!turn.inProgress);
  const isCommand = turn.userMessage.trim().startsWith('/');

  return (
    <div className="relative flex gap-3">
      {/* Thread line + avatar */}
      <div className="flex flex-col items-center shrink-0">
        <div className="h-6 w-6 rounded-full bg-muted/60 flex items-center justify-center mt-1 shrink-0">
          <User className="h-3 w-3 text-muted-foreground" />
        </div>
        {!isLast && (
          <div
            className={`w-px flex-1 mt-1 transition-colors duration-150 ${expanded ? 'bg-green-500/60' : 'bg-muted-foreground/30'}`}
          />
        )}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0 pb-6">
        {/* Clickable header */}
        <button onClick={() => setExpanded(!expanded)} className="w-full text-left">
          {/* Name + timestamp row */}
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{turn.sender}</span>
            <span className="text-[11px] text-muted-foreground">
              {formatTimestamp(turn.timestamp)}
            </span>
            <span className="ml-auto text-muted-foreground shrink-0">
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </span>
          </div>

          {/* Message preview */}
          <p className={`text-sm text-muted-foreground mt-0.5 ${isCommand ? 'font-mono' : ''}`}>
            {truncate(turn.userMessage, 140)}
          </p>

          {/* Stats + tool summary — always visible */}
          {!expanded && (
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              {(turn.inputTokens > 0 || turn.outputTokens > 0) && (
                <span className="text-[11px] text-muted-foreground flex items-center gap-0.5">
                  <Zap className="h-2.5 w-2.5" />
                  {formatTokens(turn.inputTokens)} in / {formatTokens(turn.outputTokens)} out
                  {turn.cachedInputTokens > 0 && (
                    <span className="text-green-500 ml-0.5">
                      ({formatTokens(turn.cachedInputTokens)} cached)
                    </span>
                  )}
                </span>
              )}
              {turn.durationMs > 0 && (
                <span className="text-[11px] text-muted-foreground flex items-center gap-0.5">
                  <Clock className="h-2.5 w-2.5" />
                  {formatDuration(turn.durationMs)}
                </span>
              )}
              {turn.iterations > 1 && (
                <span className="text-[11px] text-muted-foreground">
                  {turn.iterations} iterations
                </span>
              )}
              {turn.toolCalls.length > 0 &&
                (() => {
                  const grouped = new Map<string, number>();
                  for (const tc of turn.toolCalls) {
                    grouped.set(tc.tool, (grouped.get(tc.tool) ?? 0) + 1);
                  }
                  return Array.from(grouped.entries()).map(([tool, count]) => (
                    <span
                      key={tool}
                      className="text-[11px] text-muted-foreground flex items-center gap-0.5"
                    >
                      <Wrench className="h-2.5 w-2.5" />
                      {tool}
                      {count > 1 ? ` x${count}` : ''}
                    </span>
                  ));
                })()}
              {turn.inProgress && (
                <Badge
                  variant="outline"
                  className="text-[10px] px-1.5 py-0 border-yellow-500/50 text-yellow-500"
                >
                  <Loader2 className="h-2.5 w-2.5 animate-spin mr-1" />
                  Processing
                </Badge>
              )}
              {!turn.success && !turn.inProgress && (
                <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                  Error
                </Badge>
              )}
            </div>
          )}
        </button>

        {/* Expanded details — animated via grid row transition */}
        <div
          className="grid transition-[grid-template-rows] duration-150 ease-in-out"
          style={{ gridTemplateRows: expanded ? '1fr' : '0fr' }}
        >
          <div className="overflow-hidden">
            <div className="mt-3 space-y-4">
              {/* Stats row */}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Zap className="h-3 w-3" />
                  {formatTokens(turn.inputTokens)} in / {formatTokens(turn.outputTokens)} out
                  {turn.cachedInputTokens > 0 && (
                    <span className="text-green-500">
                      ({formatTokens(turn.cachedInputTokens)} cached)
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatDuration(turn.durationMs)}
                </span>
                {turn.iterations > 1 && <span>{turn.iterations} iterations</span>}
              </div>

              {/* Tool calls */}
              {turn.toolCalls.length > 0 && (
                <div className="space-y-1">
                  {turn.toolCalls.map((tc, i) => (
                    <ToolCallBlock key={i} toolCall={tc} />
                  ))}
                </div>
              )}

              {/* Bot response */}
              <div className="border-l-2 border-muted-foreground/20 pl-3">
                {turn.inProgress && !turn.botResponse ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground py-1">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Generating response... (iter {turn.iterations})</span>
                  </div>
                ) : (
                  <CollapsibleResponse text={turn.botResponse} />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SessionBlock({ session, index }: { session: Session; index: number }) {
  const totalTokens = session.turns.reduce((sum, t) => sum + t.inputTokens + t.outputTokens, 0);
  const totalCached = session.turns.reduce((sum, t) => sum + (t.cachedInputTokens || 0), 0);
  const totalTools = session.turns.reduce((sum, t) => sum + t.toolCalls.length, 0);

  return (
    <div>
      {/* Session header — text + horizontal rule */}
      <div className="flex items-center gap-2 mb-4 min-w-0">
        <MessageSquare className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <span className="text-xs font-medium whitespace-nowrap">Session {index + 1}</span>
        <span className="text-xs text-muted-foreground whitespace-nowrap hidden sm:inline">
          {formatFullTimestamp(session.startedAt)}
        </span>
        <div className="flex-1 h-px bg-border min-w-4 hidden sm:block" />
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground whitespace-nowrap ml-auto shrink-0">
          <span>
            {session.turns.length} turn{session.turns.length !== 1 ? 's' : ''}
          </span>
          <span>
            {formatTokens(totalTokens)} tokens
            {totalCached > 0 && (
              <span className="text-green-500 ml-1">({formatTokens(totalCached)} cached)</span>
            )}
          </span>
          {totalTools > 0 && (
            <span>
              {totalTools} tool{totalTools !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      </div>

      {/* Thread */}
      <div className="ml-1">
        {session.turns.map((turn, i) => (
          <TurnCard key={turn.turnId} turn={turn} isLast={i === session.turns.length - 1} />
        ))}
      </div>
    </div>
  );
}

export function HistoryTab({ deploymentId }: { deploymentId: string }) {
  const [offset, setOffset] = useState(0);
  const {
    data: turns,
    isLoading,
    refetch,
    isFetching,
  } = useSessionHistory(deploymentId, PAGE_SIZE, offset);

  const sessions = useMemo(() => {
    if (!turns || turns.length === 0) return [];
    return groupIntoSessions(turns);
  }, [turns]);

  const hasInProgress = turns?.some((t) => t.inProgress);

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!turns || turns.length === 0) {
    return (
      <div>
        <div className="flex justify-end mb-4">
          <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
        <p className="text-sm text-muted-foreground text-center py-12">
          No conversation history yet. History appears after your bot processes messages.
        </p>
      </div>
    );
  }

  const hasMore = turns.length === PAGE_SIZE;

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-end">
        {hasInProgress && (
          <span className="text-xs text-yellow-500 flex items-center gap-1 mr-auto">
            <Loader2 className="h-3 w-3 animate-spin" />
            Bot is processing a message...
          </span>
        )}
        <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {sessions.map((session, i) => (
        <SessionBlock key={session.id} session={session} index={i} />
      ))}

      <div className="flex items-center justify-between pt-2">
        <Button
          variant="outline"
          size="sm"
          disabled={offset === 0}
          onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
        >
          Previous
        </Button>
        <span className="text-xs text-muted-foreground">
          Showing {offset + 1}–{offset + turns.length}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={!hasMore}
          onClick={() => setOffset(offset + PAGE_SIZE)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

/** Shared bot variant — uses /shared-bot/history endpoint instead of /deployments/:id/history. */
export function SharedBotHistoryTab() {
  const [offset, setOffset] = useState(0);
  const {
    data: turns,
    isLoading,
    refetch,
    isFetching,
  } = useQuery<SessionTurnResponse[]>({
    queryKey: ['shared-bot-history', PAGE_SIZE, offset],
    queryFn: () => sharedBotApi.getSessionHistory({ limit: PAGE_SIZE, offset }),
    refetchInterval: 30_000,
  });

  const sessions = useMemo(() => {
    if (!turns || turns.length === 0) return [];
    return groupIntoSessions(turns);
  }, [turns]);

  const hasInProgress = turns?.some((t) => t.inProgress);

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!turns || turns.length === 0) {
    return (
      <div>
        <div className="flex justify-end mb-4">
          <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
        <p className="text-sm text-muted-foreground text-center py-12">
          No conversation history yet. Chat with your bot in Telegram to see sessions here.
        </p>
      </div>
    );
  }

  const hasMore = turns.length === PAGE_SIZE;

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-end">
        {hasInProgress && (
          <span className="text-xs text-yellow-500 flex items-center gap-1 mr-auto">
            <Loader2 className="h-3 w-3 animate-spin" />
            Bot is processing a message...
          </span>
        )}
        <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {sessions.map((session, si) => (
        <SessionBlock key={session.id} session={session} index={si} />
      ))}

      <div className="flex items-center justify-center gap-3 pt-2">
        <Button
          variant="outline"
          size="sm"
          disabled={offset === 0}
          onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
        >
          Previous
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {offset + 1}–{offset + turns.length}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={!hasMore}
          onClick={() => setOffset(offset + PAGE_SIZE)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
