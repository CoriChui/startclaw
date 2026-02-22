import { Hash, MessageCircle, MessageSquare, Phone } from 'lucide-react';
import { Platform } from '@startclaw/shared';
import { Badge } from '@/components/ui/badge';

export function PlatformBadge({ platform }: { platform?: string }) {
  if (platform === Platform.DISCORD) {
    return (
      <Badge variant="outline" className="gap-1">
        <Hash className="h-3 w-3" />
        Discord
      </Badge>
    );
  }
  if (platform === Platform.WHATSAPP) {
    return (
      <Badge variant="outline" className="gap-1">
        <Phone className="h-3 w-3" />
        WhatsApp
      </Badge>
    );
  }
  if (platform === Platform.SLACK) {
    return (
      <Badge variant="outline" className="gap-1">
        <MessageSquare className="h-3 w-3" />
        Slack
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1">
      <MessageCircle className="h-3 w-3" />
      Telegram
    </Badge>
  );
}
