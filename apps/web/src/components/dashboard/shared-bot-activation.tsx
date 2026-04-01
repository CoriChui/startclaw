import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Loader2, CheckCircle2 } from 'lucide-react';
import { sharedBotApi } from '@/lib/api-client';

export function SharedBotActivation() {
  const { data, isLoading } = useQuery({
    queryKey: ['shared-bot-link'],
    queryFn: () => sharedBotApi.getMyLink(),
    refetchInterval: (query) => (query.state.data?.paired ? false : 3_000),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (data?.paired) {
    return (
      <div className="mx-auto max-w-md p-8 text-center space-y-4">
        <CheckCircle2 className="mx-auto h-12 w-12 text-green-500" />
        <h2 className="text-xl font-semibold">You're connected!</h2>
        <p className="text-muted-foreground">Open Telegram and chat with your AI assistant.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md p-8 text-center space-y-6">
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Open your bot in Telegram</h2>
        <p className="text-sm text-muted-foreground">
          Click the link below to connect your AI assistant.
        </p>
      </div>
      {data?.deepLink && (
        <a
          href={data.deepLink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <ExternalLink className="h-4 w-4" />
          Open in Telegram
        </a>
      )}
      <p className="text-xs text-muted-foreground">Waiting for you to press Start in Telegram...</p>
    </div>
  );
}
