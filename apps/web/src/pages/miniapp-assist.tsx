import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Crisp } from 'crisp-sdk-web';
import { useTelegramTheme } from '@/lib/hooks/use-miniapp';
import { AssistView } from '@/components/miniapp/assist-view';

export default function MiniAppAssistPage() {
  const { deploymentId } = useParams<{ deploymentId: string }>();

  useTelegramTheme();

  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (tg) {
      tg.ready();
      tg.expand();
    }
    // Hide Crisp widget in Mini App
    if (Crisp.isCrispInjected()) Crisp.chat.hide();
    // Also hide via CSS as fallback
    const style = document.createElement('style');
    style.textContent = '[class*="crisp"], #crisp-chatbox { display: none !important; }';
    document.head.appendChild(style);
    return () => {
      style.remove();
    };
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
      <AssistView deploymentId={deploymentId} />
    </div>
  );
}
