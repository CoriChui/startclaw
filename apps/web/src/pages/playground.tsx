import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Globe,
  Mic,
  BrainCircuit,
  Video,
  Link2,
  UserPen,
  MessageCircle,
  Search,
  Zap,
  MousePointerClick,
  Image,
  FileText,
  Clock,
  Puzzle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePlayground } from '@/lib/hooks/use-playground';
import { ChatMessage } from '@/components/playground/chat-message';
import { ChatInput } from '@/components/playground/chat-input';
import { SuggestionChips } from '@/components/playground/suggestion-chips';

export default function PlaygroundPage() {
  const { messages, isResponding, error, sendMessage, messageCount, maxMessages, isLimitReached } =
    usePlayground();

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const isEmpty = messages.length === 0;
  const remainingMessages = maxMessages - messageCount;

  return (
    <div className="flex flex-col h-dvh bg-background">
      {/* Header — minimal, stays out of the way */}
      <header className="flex items-center justify-between px-4 sm:px-8 h-14 border-b border-border/50 shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[13px] font-medium tracking-tight text-foreground/80">
              Playground
            </span>
          </div>
          <span className="text-border">|</span>
          <span className="text-[13px] text-muted-foreground">
            {isResponding ? 'Working' : 'Ready'}
          </span>
        </div>
        <Link to="/onboard" viewTransition>
          <Button size="sm" className="gap-1.5 text-[13px]">
            Deploy your own bot
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </Link>
      </header>

      {/* Chat area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="max-w-[640px] mx-auto px-4 py-6 space-y-5">
          {/* Empty state — bold, direct */}
          {isEmpty && !isLimitReached && (
            <div className="flex flex-col items-center pt-[8vh] sm:pt-[10vh] gap-10">
              <div className="text-center space-y-3 max-w-lg">
                <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-tight leading-tight">
                  Try a StartClaw bot
                </h1>
                <p className="text-[14px] text-muted-foreground leading-relaxed">
                  This is a live demo running the same runtime your deployed bot will use. Ask it
                  anything — it browses the web, fetches live data, and responds in real time.
                </p>
              </div>

              {/* Capabilities */}
              <div className="w-full max-w-lg space-y-4">
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium uppercase tracking-widest text-muted-foreground/50 px-1">
                    Try now in the web
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-[13px]">
                    {[
                      { icon: Globe, label: 'Browse any website' },
                      { icon: Search, label: 'Search the web' },
                      { icon: Zap, label: 'Live prices, weather, news' },
                      { icon: MousePointerClick, label: 'Fill forms, click buttons' },
                      { icon: Image, label: 'Generate images from text' },
                      { icon: Video, label: 'Summarize videos & audio' },
                    ].map(({ icon: Icon, label }) => (
                      <div
                        key={label}
                        className="flex items-center gap-2.5 rounded-lg border border-border/40 bg-card/50 px-3.5 py-2.5"
                      >
                        <Icon className="h-4 w-4 text-primary/70 shrink-0" />
                        <span className="text-foreground/80">{label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="relative rounded-xl border border-primary/30 bg-primary/[0.04] p-4 space-y-3 shadow-[0_0_30px_-5px_rgba(99,102,241,0.25)]">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium uppercase tracking-widest text-primary/70">
                      Deploy your own bot
                    </p>
                    <Link
                      to="/onboard"
                      className="text-[12px] text-primary hover:text-primary/80 font-medium flex items-center gap-1 transition-colors"
                    >
                      Get started <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[13px]">
                    {[
                      { icon: BrainCircuit, label: 'Persistent memory' },
                      { icon: Mic, label: 'Voice transcription' },
                      { icon: Clock, label: 'Scheduled tasks (cron)' },
                      { icon: Link2, label: 'Gmail, Slack, Calendar' },
                      { icon: Puzzle, label: '5,000+ community skills' },
                      { icon: UserPen, label: 'Custom persona' },
                      { icon: FileText, label: 'Read PDF, Word, Excel files' },
                      { icon: MessageCircle, label: 'Telegram, Discord, WhatsApp' },
                    ].map(({ icon: Icon, label }) => (
                      <div key={label} className="flex items-center gap-2.5 px-3 py-2">
                        <Icon className="h-4 w-4 text-primary/50 shrink-0" />
                        <span className="text-foreground/70">{label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <SuggestionChips onSelect={sendMessage} />
            </div>
          )}

          {messages.map((msg) => (
            <ChatMessage key={msg.id} message={msg} />
          ))}

          {isResponding && !messages.some((m) => m.isStreaming) && (
            <ChatMessage
              message={{ id: 'typing', role: 'assistant', content: '', isStreaming: true }}
            />
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="shrink-0 border-t border-border/50">
        <div className="max-w-[640px] mx-auto px-4 py-4 space-y-2">
          {isLimitReached ? (
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-[14px] font-medium">Demo complete</p>
                <p className="text-[13px] text-muted-foreground">
                  Deploy your own bot for unlimited conversations.
                </p>
              </div>
              <Link to="/onboard" viewTransition className="shrink-0">
                <Button className="gap-1.5">
                  Get started
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          ) : (
            <>
              <ChatInput
                onSend={sendMessage}
                disabled={isResponding || isLimitReached}
                placeholder="Ask anything..."
              />
              <div className="flex items-center justify-between text-[11px] text-muted-foreground/60 px-1">
                <span>
                  {remainingMessages}/{maxMessages} remaining
                </span>
                {error && <span className="text-destructive">{error}</span>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
