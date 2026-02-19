'use client';

import { LogOut } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { DeployForm } from '@/components/dashboard/deploy-form';
import { useAuth } from '@/lib/auth-context';
import type { DeployFormValues } from '@/components/dashboard/deploy-form';

interface OnboardingModalProps {
  onSubmit: (values: DeployFormValues) => void;
}

export function OnboardingModal({ onSubmit }: OnboardingModalProps) {
  const { logout } = useAuth();

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        className="sm:max-w-lg max-h-[90vh] flex flex-col [&>button:last-child]:hidden"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>Deploy Your First Bot</DialogTitle>
          <DialogDescription>
            Configure your bot below. You&apos;ll be redirected to complete payment before
            deployment.
          </DialogDescription>
        </DialogHeader>
        <DeployForm mode="onboarding" onOnboardingSubmit={onSubmit} />
        <div className="mt-2 flex justify-center">
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={logout}>
            <LogOut className="mr-2 h-4 w-4" />
            Sign out
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
