import { Navigate } from 'react-router-dom';
import { RotateCw, Square, Trash2, Loader2, Copy, Check, RefreshCcw } from 'lucide-react';
import { useState } from 'react';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { useAuth } from '@/lib/auth-context';
import {
  useAdminDeployments,
  useAdminRestartDeployment,
  useAdminStopDeployment,
  useAdminDeleteDeployment,
  useAdminRefreshAllConfigs,
} from '@/lib/hooks/use-admin';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  RUNNING: 'default',
  DEPLOYING: 'secondary',
  STOPPED: 'outline',
  FAILED: 'destructive',
  PENDING_PAYMENT: 'outline',
};

export default function AdminPage() {
  const { isAdmin } = useAuth();
  const { data: deployments, isLoading } = useAdminDeployments();
  const restartMutation = useAdminRestartDeployment();
  const stopMutation = useAdminStopDeployment();
  const deleteMutation = useAdminDeleteDeployment();
  const refreshAllMutation = useAdminRefreshAllConfigs();
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  return (
    <>
      <DashboardHeader title="Admin" />
      <div className="p-4 sm:p-6">
        <div className="mb-6 flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">All Bots</h1>
          {deployments && deployments.length > 0 && (
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-medium text-muted-foreground">
              {deployments.length}
            </span>
          )}
          <div className="ml-auto">
            <Button
              variant="outline"
              size="sm"
              disabled={refreshAllMutation.isPending}
              onClick={() => refreshAllMutation.mutate()}
            >
              {refreshAllMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCcw className="mr-2 h-4 w-4" />
              )}
              {refreshAllMutation.isPending
                ? `Refreshing...`
                : refreshAllMutation.isSuccess
                  ? `Refreshed ${refreshAllMutation.data?.refreshed ?? 0} bots`
                  : 'Refresh All Configs'}
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : !deployments || deployments.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">No deployments found.</p>
        ) : (
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bot Name</TableHead>
                  <TableHead>Container</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Platform</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deployments.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium">{d.botName}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <code className="text-xs text-muted-foreground">
                          bot_{d.id.slice(0, 8)}
                        </code>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          onClick={() => {
                            const name = `bot_${d.id}`;
                            void navigator.clipboard.writeText(name).then(() => {
                              setCopiedId(d.id);
                              setTimeout(() => setCopiedId(null), 2000);
                            });
                          }}
                          title="Copy full container name"
                        >
                          {copiedId === d.id ? (
                            <Check className="h-3 w-3 text-green-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="text-sm">{d.ownerEmail}</span>
                        {d.ownerName && (
                          <span className="text-xs text-muted-foreground">{d.ownerName}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{d.platform}</Badge>
                    </TableCell>
                    <TableCell>{d.model}</TableCell>
                    <TableCell>
                      <Badge variant={STATUS_VARIANT[d.status] ?? 'outline'}>{d.status}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {new Date(d.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={d.status === 'DEPLOYING' || restartMutation.isPending}
                          onClick={() => restartMutation.mutate(d.id)}
                          title="Restart"
                        >
                          <RotateCw className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={
                            d.status === 'STOPPED' ||
                            d.status === 'FAILED' ||
                            d.status === 'PENDING_PAYMENT' ||
                            stopMutation.isPending
                          }
                          onClick={() => stopMutation.mutate(d.id)}
                          title="Stop"
                        >
                          <Square className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          disabled={deleteMutation.isPending}
                          onClick={() => setDeleteTarget({ id: d.id, name: d.botName })}
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete bot "{deleteTarget?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently stop the container, remove all data, and delete the deployment
              record. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteTarget) {
                  deleteMutation.mutate(deleteTarget.id);
                  setDeleteTarget(null);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
