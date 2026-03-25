import { useState } from 'react';
import { Plus } from 'lucide-react';
import { GA4_ID } from '@/lib/tracking';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { DeployForm } from '@/components/dashboard/deploy-form';

export function DeployDialog() {
  const [open, setOpen] = useState(false);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      gtag('event', 'deploy_form_open', { send_to: GA4_ID });
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-2 h-4 w-4" />
          New Bot
        </Button>
      </DialogTrigger>
      <DialogContent className="max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:max-h-[85vh] max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=closed]:slide-out-to-bottom sm:max-w-2xl max-h-[90vh] !flex !flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>Deploy New Bot</DialogTitle>
        </DialogHeader>
        <DeployForm onSuccess={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
