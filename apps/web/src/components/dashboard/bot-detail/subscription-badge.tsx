import type { AuthUserSubscription } from '@startclaw/shared';
import { Badge } from '@/components/ui/badge';

export function SubscriptionBadge({ subscription }: { subscription?: AuthUserSubscription }) {
  if (!subscription) return null;

  if (subscription.cancelAtPeriodEnd) {
    return (
      <Badge className="bg-yellow-500/10 text-yellow-500 border-yellow-500/20">Canceling</Badge>
    );
  }

  if (subscription.status === 'active') {
    return <Badge className="bg-green-500/10 text-green-500 border-green-500/20">Active</Badge>;
  }

  return <Badge className="bg-muted text-muted-foreground">{subscription.status}</Badge>;
}
