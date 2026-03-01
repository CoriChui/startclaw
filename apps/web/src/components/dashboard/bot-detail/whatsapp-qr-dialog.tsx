import { useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useWhatsAppQr, useWhatsAppStatus } from '@/lib/hooks/use-deployments';

type PairingState = 'loading' | 'scanning' | 'connected' | 'error';

interface WhatsAppQrDialogProps {
  deploymentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function WhatsAppQrDialog({ deploymentId, open, onOpenChange }: WhatsAppQrDialogProps) {
  const [state, setState] = useState<PairingState>('loading');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const queryClient = useQueryClient();
  const { mutate: startQr, isPending } = useWhatsAppQr();
  const { data: status } = useWhatsAppStatus(deploymentId, open && state === 'scanning');

  const requestQr = useCallback(
    (options: { showLoading?: boolean; force?: boolean } = {}) => {
      const { showLoading = true, force = false } = options;
      if (showLoading) setState('loading');
      setErrorMessage('');
      startQr(
        { id: deploymentId, force },
        {
          onSuccess: (data) => {
            if (data.alreadyLinked) {
              setState('connected');
            } else if (data.qrDataUrl) {
              setQrDataUrl(data.qrDataUrl);
              setState('scanning');
            } else if (force) {
              // Only show error on explicit user actions (first open / retry),
              // not on background auto-refreshes which may fail during container restart.
              setErrorMessage(data.message || 'No QR code received');
              setState('error');
            }
          },
          onError: (err) => {
            if (force) {
              setErrorMessage(err.message || 'Failed to start pairing');
              setState('error');
            }
            // Silently ignore auto-refresh errors — the QR stays visible and
            // status polling will detect success even if the refresh failed.
          },
        },
      );
    },
    [deploymentId, startQr],
  );

  // Request QR when dialog opens (force=true to clear stale creds), reset on close
  useEffect(() => {
    if (open) {
      void queryClient.resetQueries({ queryKey: ['whatsapp-status', deploymentId] });
      requestQr({ force: true });
    } else {
      setState('loading');
      setQrDataUrl('');
      setErrorMessage('');
    }
  }, [open, requestQr, deploymentId, queryClient]);

  // Auto-refresh QR every 15s (Baileys QR expires ~20s) — no spinner, no force
  useEffect(() => {
    if (!open || state !== 'scanning') return;
    const interval = setInterval(() => {
      requestQr({ showLoading: false, force: false });
    }, 15_000);
    return () => clearInterval(interval);
  }, [open, state, requestQr]);

  // Watch for connected status from polling — auto-close on success
  useEffect(() => {
    if (status?.connected) {
      setState('connected');
      const timer = setTimeout(() => onOpenChange(false), 2_000);
      return () => clearTimeout(timer);
    }
  }, [status, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Link WhatsApp</DialogTitle>
          <DialogDescription>
            Scan the QR code with your WhatsApp app to link this bot.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-4">
          {/* Loading */}
          {state === 'loading' && (
            <div className="flex flex-col items-center gap-3 py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Generating QR code...</p>
            </div>
          )}

          {/* Scanning — show QR */}
          {state === 'scanning' && (
            <>
              <div className="rounded-lg border bg-white p-2">
                <img src={qrDataUrl} alt="WhatsApp QR Code" className="h-64 w-64" />
              </div>
              <div className="text-center space-y-1">
                <p className="text-sm font-medium">Scan with WhatsApp</p>
                <p className="text-xs text-muted-foreground">
                  Open WhatsApp → Settings → Linked Devices → Link a Device
                </p>
              </div>
            </>
          )}

          {/* Connected */}
          {state === 'connected' && (
            <div className="flex flex-col items-center gap-3 py-8">
              <CheckCircle2 className="h-12 w-12 text-green-500" />
              <p className="text-sm font-medium">WhatsApp linked successfully!</p>
              <p className="text-xs text-muted-foreground">
                Your bot is now connected and ready to receive messages.
              </p>
            </div>
          )}

          {/* Error */}
          {state === 'error' && (
            <div className="flex flex-col items-center gap-3 py-8">
              <AlertCircle className="h-12 w-12 text-destructive" />
              <p className="text-sm font-medium">Pairing failed</p>
              <p className="text-xs text-muted-foreground text-center">{errorMessage}</p>
              <Button variant="outline" size="sm" onClick={() => requestQr({ force: true })}>
                <RefreshCw className="h-4 w-4 mr-1" />
                Retry
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
