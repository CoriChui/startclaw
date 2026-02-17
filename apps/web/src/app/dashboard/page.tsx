'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { CreditCard, LogOut, Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useCreatePortalSession } from '@/lib/hooks/use-deployments';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { DeployForm } from '@/components/dashboard/deploy-form';
import DeploymentList from '@/components/dashboard/deployment-list';

export default function DashboardPage() {
  const { user, isLoading, isAuthenticated, logout } = useAuth();
  const router = useRouter();
  const portalMutation = useCreatePortalSession();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated, isLoading, router]);

  async function handleManageSubscription() {
    const result = await portalMutation.mutateAsync();
    window.location.href = result.url;
  }

  function handleSignOut() {
    logout();
    router.replace('/login');
  }

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </main>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground">
            Welcome, {user?.name || user?.email}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleManageSubscription}
            disabled={portalMutation.isPending}
          >
            {portalMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CreditCard className="h-4 w-4" />
            )}
            Manage Subscription
          </Button>
          <Button variant="ghost" size="sm" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </div>

      <Separator className="my-6" />

      <DeployForm />

      <Separator className="my-6" />

      <div className="mb-4">
        <h2 className="text-xl font-semibold tracking-tight">Your Bots</h2>
      </div>

      <DeploymentList />
    </main>
  );
}
