import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useTelegramTheme } from '@/lib/hooks/use-miniapp';
import { HistoryView } from '@/components/miniapp/history-view';

export default function MiniAppHistoryPage() {
  const { deploymentId } = useParams<{ deploymentId: string }>();

  useTelegramTheme();

  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (tg) {
      tg.ready();
      tg.expand();
    }
  }, []);

  if (!deploymentId) {
    return (
      <div className="flex h-screen items-center justify-center text-muted-foreground">
        <p>Invalid deployment</p>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-background">
      <header className="flex items-center justify-center border-b px-4 py-3">
        <h1 className="text-sm font-semibold">Conversation History</h1>
      </header>
      <HistoryView deploymentId={deploymentId} />
    </div>
  );
}
