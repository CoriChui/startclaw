import { Platform } from '@startclaw/shared';
import { Badge } from '@/components/ui/badge';
import {
  TelegramIcon,
  DiscordIcon,
  WhatsAppIcon,
  SlackIcon,
} from '@/components/icons/platform-icons';

export function PlatformBadge({ platform }: { platform?: string }) {
  if (platform === Platform.DISCORD) {
    return (
      <Badge variant="outline" className="gap-1">
        <DiscordIcon className="h-3 w-3" />
        Discord
      </Badge>
    );
  }
  if (platform === Platform.WHATSAPP) {
    return (
      <Badge variant="outline" className="gap-1">
        <WhatsAppIcon className="h-3 w-3" />
        WhatsApp
      </Badge>
    );
  }
  if (platform === Platform.SLACK) {
    return (
      <Badge variant="outline" className="gap-1">
        <SlackIcon className="h-3 w-3" />
        Slack
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1">
      <TelegramIcon className="h-3 w-3" />
      Telegram
    </Badge>
  );
}
