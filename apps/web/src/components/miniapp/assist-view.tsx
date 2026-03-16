import { useCallback, useEffect, useRef, useState } from 'react';
import { miniappApi, type AssistScreenshot } from '@/lib/miniapp-api-client';

interface AssistViewProps {
  deploymentId: string;
}

export function AssistView({ deploymentId }: AssistViewProps) {
  const [screenshot, setScreenshot] = useState<AssistScreenshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [clicking, setClicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [inputPlaceholder, setInputPlaceholder] = useState('Type here...');
  const [inputValue, setInputValue] = useState('');

  const imgRef = useRef<HTMLImageElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const typeBufRef = useRef('');
  const typeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingRef = useRef(false);

  const fetchScreenshot = useCallback(async () => {
    try {
      const data = await miniappApi.assistScreenshot(deploymentId);
      setScreenshot(data);
      setError(null);
      setLoading(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      if (loading) {
        setError(msg);
        setLoading(false);
      }
    }
  }, [deploymentId, loading]);

  // Poll for screenshots
  useEffect(() => {
    if (done) return;

    void fetchScreenshot();
    pollRef.current = setInterval(() => {
      if (!clicking && !typingRef.current) void fetchScreenshot();
    }, 1500);

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [done, clicking, fetchScreenshot]);

  const mapCoordinates = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      if (!imgRef.current || !screenshot) return null;
      const rect = imgRef.current.getBoundingClientRect();
      const scaleX = screenshot.viewport.width / rect.width;
      const scaleY = screenshot.viewport.height / rect.height;
      return {
        x: Math.round((clientX - rect.left) * scaleX),
        y: Math.round((clientY - rect.top) * scaleY),
      };
    },
    [screenshot],
  );

  const handleClick = useCallback(
    async (e: React.PointerEvent<HTMLImageElement>) => {
      const coords = mapCoordinates(e.clientX, e.clientY);
      if (!coords || clicking) return;

      setClicking(true);
      try {
        const data = await miniappApi.assistClick(deploymentId, coords.x, coords.y);
        setScreenshot(data);

        // Check if click landed on a form field
        if (data.focusedInput) {
          setInputFocused(true);
          setInputValue(data.focusedInput.value || '');
          typeBufRef.current = '';
          setInputPlaceholder(
            data.focusedInput.placeholder ||
              (data.focusedInput.type === 'password' ? 'Enter password...' : 'Type here...'),
          );
          setTimeout(() => inputRef.current?.focus(), 100);
        } else {
          setInputFocused(false);
        }
      } catch {
        // Will recover on next poll
      } finally {
        setClicking(false);
      }
    },
    [deploymentId, mapCoordinates, clicking],
  );

  // Set the remote field's value by selecting all and replacing
  const syncRemoteValue = useCallback(
    async (value: string, pressEnter = false) => {
      typingRef.current = true;
      try {
        const data = await miniappApi.assistSetValue(deploymentId, value, pressEnter);
        setScreenshot(data);
      } catch {
        // Will recover on next poll
      } finally {
        typingRef.current = false;
      }
    },
    [deploymentId],
  );

  // Debounce sync to remote on input change
  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value;
      setInputValue(val);
      typingRef.current = true;

      if (typeTimerRef.current) clearTimeout(typeTimerRef.current);
      typeTimerRef.current = setTimeout(() => void syncRemoteValue(val), 300);
    },
    [syncRemoteValue],
  );

  // Handle Enter key
  const handleKeyDown = useCallback(
    async (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (typeTimerRef.current) clearTimeout(typeTimerRef.current);
        await syncRemoteValue(inputValue, true);
        setInputFocused(false);
        setInputValue('');
      }
    },
    [inputValue, syncRemoteValue],
  );

  const handleDone = useCallback(() => {
    setDone(true);
    const tg = window.Telegram?.WebApp;
    if (tg) {
      tg.close();
    }
  }, []);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center text-muted-foreground">
        <div className="text-center">
          <div className="mb-2 h-6 w-6 mx-auto animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm">Connecting to browser...</p>
        </div>
      </div>
    );
  }

  if (error && !screenshot) {
    return (
      <div className="flex h-screen items-center justify-center text-muted-foreground">
        <div className="text-center px-4">
          <p className="text-sm text-destructive mb-2">No active browser session</p>
          <p className="text-xs">{error}</p>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="flex h-screen items-center justify-center text-muted-foreground">
        <div className="text-center">
          <p className="text-lg font-semibold mb-1">Done!</p>
          <p className="text-sm">You can close this window.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between border-b px-3 py-2 shrink-0">
        <div className="min-w-0 flex-1 mr-2">
          <p className="text-xs font-medium truncate">{screenshot?.title || 'Browser'}</p>
          <p className="text-[10px] text-muted-foreground truncate">{screenshot?.url}</p>
        </div>
        <button
          onClick={handleDone}
          className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          Done
        </button>
      </header>

      {/* Screenshot */}
      <div className="relative flex-1 overflow-hidden bg-muted">
        {clicking && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/30">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        )}
        {screenshot && (
          <img
            ref={imgRef}
            src={`data:image/jpeg;base64,${screenshot.screenshot}`}
            alt="Browser view"
            className="w-full h-full object-contain object-top select-none"
            style={{ touchAction: 'none' }}
            onPointerUp={handleClick}
            draggable={false}
          />
        )}
      </div>

      {/* Text input — appears when a form field is focused */}
      {inputFocused && (
        <div className="flex items-center gap-2 border-t border-border/50 bg-background px-3 py-2.5 shrink-0">
          <div className="relative flex-1">
            <input
              ref={inputRef}
              type="text"
              autoComplete="off"
              value={inputValue}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder={inputPlaceholder}
              className="w-full rounded-lg border border-border/60 bg-muted/50 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
            />
          </div>
          <button
            type="button"
            onClick={() => setInputFocused(false)}
            className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-muted transition-colors"
            aria-label="Close keyboard"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
