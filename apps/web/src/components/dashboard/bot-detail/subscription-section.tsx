'use client';

import { CreditCard, ExternalLink, Loader2 } from 'lucide-react';
import type { AuthUserSubscription } from '@startclaw/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useCreatePortalSession } from '@/lib/hooks/use-deployments';
import { SubscriptionBadge } from './subscription-badge';

export function SubscriptionSection({ subscription }: { subscription: AuthUserSubscription }) {
  const portalMutation = useCreatePortalSession();

  const periodEnd = new Date(
    subscription.cancelAt ?? subscription.currentPeriodEnd,
  ).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  async function handleManage() {
    const result = await portalMutation.mutateAsync();
    window.location.href = result.url;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <CreditCard className="h-4 w-4" />
          Subscription
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-sm">$50/mo</span>
          <SubscriptionBadge subscription={subscription} />
        </div>
        <p className="text-xs text-muted-foreground">
          {subscription.cancelAtPeriodEnd ? `Cancels on ${periodEnd}` : `Renews ${periodEnd}`}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={portalMutation.isPending}
          onClick={handleManage}
        >
          {portalMutation.isPending ? (
            <Loader2 className="h-4 w-4 mr-1 animate-spin" />
          ) : (
            <ExternalLink className="h-4 w-4 mr-1" />
          )}
          Manage Subscription
        </Button>
      </CardContent>
    </Card>
  );
}
