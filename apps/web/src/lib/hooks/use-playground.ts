import { useCallback, useRef, useState } from 'react';

export interface PlaygroundMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isStreaming?: boolean;
  toolName?: string;
}

interface UsePlaygroundReturn {
  messages: PlaygroundMessage[];
  isConnected: boolean;
  isResponding: boolean;
  error: string | null;
  sendMessage: (content: string) => void;
  messageCount: number;
  maxMessages: number;
  isLimitReached: boolean;
}

const MAX_MESSAGES = 5;
const STORAGE_KEY = 'startclaw_playground_used';
const DAILY_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;

interface PlaygroundUsage {
  count: number;
  resetAt: number;
}

function loadUsage(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return 0;

    // Migrate legacy boolean format
    if (raw === 'true') {
      localStorage.removeItem(STORAGE_KEY);
      return MAX_MESSAGES;
    }

    const usage = JSON.parse(raw) as PlaygroundUsage;
    if (Date.now() > usage.resetAt) {
      localStorage.removeItem(STORAGE_KEY);
      return 0;
    }
    return usage.count;
  } catch {
    return 0;
  }
}

function saveUsage(count: number): void {
  try {
    const existing = localStorage.getItem(STORAGE_KEY);
    let resetAt: number;

    if (existing && existing !== 'true') {
      const usage = JSON.parse(existing) as PlaygroundUsage;
      if (Date.now() <= usage.resetAt) {
        resetAt = usage.resetAt;
      } else {
        resetAt = Date.now() + DAILY_LIMIT_WINDOW_MS;
      }
    } else {
      resetAt = Date.now() + DAILY_LIMIT_WINDOW_MS;
    }

    const usage: PlaygroundUsage = { count, resetAt };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(usage));
  } catch {
    // localStorage unavailable
  }
}

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const playgroundUrl = import.meta.env.VITE_PLAYGROUND_WS_URL as string | undefined;
  if (playgroundUrl) return playgroundUrl;
  // Default: same host, port 3002 for dev, /api/playground/ws for production (Nginx proxy)
  const hostname = window.location.hostname;
  if (window.location.port === '3001' || window.location.port === '3000') {
    return `${proto}//${hostname}:3002`;
  }
  return `${proto}//${window.location.host}/api/playground/ws`;
}

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function usePlayground(): UsePlaygroundReturn {
  const [messages, setMessages] = useState<PlaygroundMessage[]>([]);
  const [isResponding, setIsResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messageCount, setMessageCount] = useState(loadUsage);

  const wsRef = useRef<WebSocket | null>(null);

  const isLimitReached = messageCount >= MAX_MESSAGES;

  // Each message opens a fresh WS connection (avoids multi-turn history bugs, saves tokens)
  const sendMessage = useCallback(
    (content: string) => {
      const trimmed = content.trim();
      if (!trimmed || isResponding || isLimitReached) return;

      const newCount = messageCount + 1;
      setMessageCount(newCount);
      saveUsage(newCount);

      setMessages((prev) => [...prev, { id: uid(), role: 'user', content: trimmed }]);
      setIsResponding(true);
      setError(null);

      // Close any previous connection
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'message', content: trimmed }));
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as {
            type: string;
            content?: string;
            full_response?: string;
            message?: string;
            name?: string;
          };

          if (data.type === 'chunk') {
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && last.isStreaming) {
                return [
                  ...prev.slice(0, -1),
                  { ...last, content: last.content + (data.content ?? '') },
                ];
              }
              return [
                ...prev,
                { id: uid(), role: 'assistant', content: data.content ?? '', isStreaming: true },
              ];
            });
          }

          if (data.type === 'tool_call') {
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && last.isStreaming) {
                return [...prev.slice(0, -1), { ...last, toolName: data.name }];
              }
              return [
                ...prev,
                {
                  id: uid(),
                  role: 'assistant',
                  content: '',
                  isStreaming: true,
                  toolName: data.name,
                },
              ];
            });
          }

          if (data.type === 'tool_result') {
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && last.isStreaming) {
                return [...prev.slice(0, -1), { ...last, toolName: undefined }];
              }
              return prev;
            });
          }

          if (data.type === 'done') {
            const finalContent = data.full_response ?? '';
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'assistant' && last.isStreaming) {
                return [
                  ...prev.slice(0, -1),
                  { ...last, content: finalContent, isStreaming: false, toolName: undefined },
                ];
              }
              return [
                ...prev,
                { id: uid(), role: 'assistant', content: finalContent, isStreaming: false },
              ];
            });
            setIsResponding(false);
            ws.close();
          }

          if (data.type === 'error') {
            setError(data.message ?? 'Something went wrong');
            setIsResponding(false);
            ws.close();
          }
        } catch {
          // Non-JSON — ignore
        }
      };

      ws.onclose = () => {
        setIsResponding(false);
      };

      ws.onerror = () => {
        setError('Connection failed. Please try again.');
        setIsResponding(false);
      };
    },
    [messageCount, isResponding, isLimitReached],
  );

  return {
    messages,
    isConnected: true, // Always "connected" since we connect on demand
    isResponding,
    error,
    sendMessage,
    messageCount,
    maxMessages: MAX_MESSAGES,
    isLimitReached,
  };
}
