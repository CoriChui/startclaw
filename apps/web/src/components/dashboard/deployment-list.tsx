'use client';
import { RotateCcw, Trash2, Loader2 } from 'lucide-react';
import { DeploymentStatus } from '@startclaw/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useDeployments, useRestartDeployment, useDeleteDeployment } from '@/lib/hooks/use-deployments';

function StatusBadge({ status }: { status: DeploymentStatus }) {
  if (status === DeploymentStatus.DEPLOYING) {
    return (
      <Badge className="bg-yellow-500/10 text-yellow-500 border-yellow-500/20">
        Deploying
      </Badge>
    );
  }
  if (status === DeploymentStatus.RUNNING) {
    return (
      <Badge className="bg-green-500/10 text-green-500 border-green-500/20">
        Running
      </Badge>
    );
  }
  if (status === DeploymentStatus.STOPPED) {
    return (
      <Badge className="bg-muted text-muted-foreground">
        Stopped
      </Badge>
    );
  }
  if (status === DeploymentStatus.FAILED) {
    return (
      <Badge className="bg-red-500/10 text-red-500 border-red-500/20">
        Failed
      </Badge>
    );
  }
  return <Badge>{status}</Badge>;
}

function DeploymentCard({ deployment }: { deployment: ReturnType<typeof useDeployments>['data'] extends (infer T)[] | undefined ? T : never }) {
  const { mutate: restart, isPending: isRestarting } = useRestartDeployment();
  const { mutate: remove, isPending: isDeleting } = useDeleteDeployment();

  const canRestart =
    deployment.status === DeploymentStatus.STOPPED ||
    deployment.status === DeploymentStatus.FAILED;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base font-semibold">{deployment.botName}</CardTitle>
        <StatusBadge status={deployment.status} />
      </CardHeader>
      <CardContent>
        <div className="text-sm text-muted-foreground mb-4 space-y-1">
          <p>Model: {deployment.model}</p>
          <p>Created: {new Date(deployment.createdAt).toLocaleDateString()}</p>
        </div>
        <div className="flex gap-2">
          {canRestart && (
            <Button
              variant="outline"
              size="sm"
              disabled={isRestarting}
              onClick={() => restart(deployment.id)}
            >
              <RotateCcw className="h-4 w-4 mr-1" />
              Restart
            </Button>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" size="sm" disabled={isDeleting}>
                <Trash2 className="h-4 w-4 mr-1" />
                Delete
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete Bot</AlertDialogTitle>
                <AlertDialogDescription>
                  Are you sure? This will stop and permanently remove the bot. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => remove(deployment.id)}>
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  );
}

export default function DeploymentList() {
  const { data: deployments, isLoading } = useDeployments();

  if (isLoading) {
    return (
      <div className="flex justify-center items-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!deployments || deployments.length === 0) {
    return (
      <p className="text-center text-muted-foreground py-12">
        No bots deployed yet. Create your first bot above!
      </p>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {deployments.map((deployment) => (
        <DeploymentCard key={deployment.id} deployment={deployment} />
      ))}
    </div>
  );
}
