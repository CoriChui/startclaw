import { Navigate } from 'react-router-dom';
import {
  RotateCw,
  Square,
  Trash2,
  Loader2,
  Copy,
  Check,
  RefreshCcw,
  Mail,
  Pencil,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useState, useMemo } from 'react';
import type { AdminUserResponse } from '@startclaw/shared';
import { DashboardHeader } from '@/components/dashboard/dashboard-header';
import { useAuth } from '@/lib/auth-context';
import {
  useAdminDeployments,
  useAdminRestartDeployment,
  useAdminStopDeployment,
  useAdminDeleteDeployment,
  useAdminRefreshAllConfigs,
  useAdminUsers,
  useAdminSetBonusCredits,
  useAdminSiteApis,
  useAdminDeleteSiteApi,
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
import { Input } from '@/components/ui/input';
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

const PAGE_SIZE = 100;

function usePagination<T>(items: T[] | undefined) {
  const [page, setPage] = useState(0);
  const total = items?.length ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safeePage = Math.min(page, totalPages - 1);
  const paged = useMemo(
    () => items?.slice(safeePage * PAGE_SIZE, (safeePage + 1) * PAGE_SIZE) ?? [],
    [items, safeePage],
  );
  return { paged, page: safeePage, setPage, total, totalPages };
}

function PaginationBar({
  page,
  totalPages,
  total,
  setPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  setPage: (p: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
      <span>
        {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          disabled={page === 0}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="px-2">
          {page + 1} / {totalPages}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          disabled={page >= totalPages - 1}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

type Tab = 'bots' | 'users' | 'site-apis';

export default function AdminPage() {
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState<Tab>('bots');

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  return (
    <>
      <DashboardHeader title="Admin" />
      <div className="p-4 sm:p-6">
        <div className="mb-6 flex items-center gap-1 border-b border-border">
          <button
            onClick={() => setTab('bots')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              tab === 'bots'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Bots
          </button>
          <button
            onClick={() => setTab('users')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              tab === 'users'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Users
          </button>
          <button
            onClick={() => setTab('site-apis')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              tab === 'site-apis'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Site APIs
          </button>
        </div>

        {tab === 'bots' ? <BotsTab /> : tab === 'users' ? <UsersTab /> : <SiteApisTab />}
      </div>
    </>
  );
}

function BotsTab() {
  const { data: deployments, isLoading } = useAdminDeployments();
  const { paged, page, setPage, total, totalPages } = usePagination(deployments);
  const restartMutation = useAdminRestartDeployment();
  const stopMutation = useAdminStopDeployment();
  const deleteMutation = useAdminDeleteDeployment();
  const refreshAllMutation = useAdminRefreshAllConfigs();
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <h2 className="text-xl font-bold tracking-tight">All Bots</h2>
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
              {paged.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.botName}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <code className="text-xs text-muted-foreground">bot_{d.id.slice(0, 8)}</code>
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
          <PaginationBar page={page} totalPages={totalPages} total={total} setPage={setPage} />
        </div>
      )}

      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete bot &quot;{deleteTarget?.name}&quot;?</AlertDialogTitle>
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

function UsersTab() {
  const [userPage, setUserPage] = useState(0);
  const { data: result, isLoading } = useAdminUsers(userPage * PAGE_SIZE, PAGE_SIZE);
  const pagedUsers = result?.data ?? [];
  const userTotal = result?.pagination.total ?? 0;
  const userTotalPages = Math.max(1, Math.ceil(userTotal / PAGE_SIZE));
  const bonusMutation = useAdminSetBonusCredits();
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<{
    deploymentId: string;
    botName: string;
    current: number;
  } | null>(null);
  const [editValue, setEditValue] = useState('');

  function handleCopyEmail(email: string) {
    void navigator.clipboard.writeText(email).then(() => {
      setCopiedEmail(email);
      setTimeout(() => setCopiedEmail(null), 2000);
    });
  }

  function handleCopyAllEmails() {
    if (!pagedUsers.length) return;
    const emails = pagedUsers.map((u) => u.email).join('\n');
    void navigator.clipboard.writeText(emails).then(() => {
      setCopiedEmail('__all__');
      setTimeout(() => setCopiedEmail(null), 2000);
    });
  }

  function openBonusEditor(deploymentId: string, botName: string, current: number) {
    setEditTarget({ deploymentId, botName, current });
    setEditValue(String(current));
  }

  function saveBonusCredits() {
    if (!editTarget) return;
    const value = parseFloat(editValue);
    if (!Number.isFinite(value) || value < 0) return;
    bonusMutation.mutate(
      { deploymentId: editTarget.deploymentId, bonusLimitUsd: value },
      { onSuccess: () => setEditTarget(null) },
    );
  }

  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <h2 className="text-xl font-bold tracking-tight">All Users</h2>
        {userTotal > 0 && (
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-medium text-muted-foreground">
            {userTotal}
          </span>
        )}
        <div className="ml-auto">
          <Button variant="outline" size="sm" onClick={handleCopyAllEmails}>
            {copiedEmail === '__all__' ? (
              <Check className="mr-2 h-4 w-4 text-green-500" />
            ) : (
              <Mail className="mr-2 h-4 w-4" />
            )}
            {copiedEmail === '__all__' ? 'Copied!' : 'Copy All Emails'}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : pagedUsers.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No users found.</p>
      ) : (
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Registered</TableHead>
                <TableHead>Bots</TableHead>
                <TableHead>Bonus Credits</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedUsers.map((u) => (
                <UserRow
                  key={u.id}
                  user={u}
                  copiedEmail={copiedEmail}
                  onCopyEmail={handleCopyEmail}
                  onEditBonus={openBonusEditor}
                />
              ))}
            </TableBody>
          </Table>
          <PaginationBar
            page={userPage}
            totalPages={userTotalPages}
            total={userTotal}
            setPage={setUserPage}
          />
        </div>
      )}

      {/* Bonus credits editor dialog */}
      <AlertDialog open={!!editTarget} onOpenChange={() => setEditTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Set Bonus Credits</AlertDialogTitle>
            <AlertDialogDescription>
              Adjust bonus credits for <strong>{editTarget?.botName}</strong>. Current: $
              {editTarget?.current ?? 0}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">$</span>
              <Input
                type="number"
                min="0"
                step="1"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && saveBonusCredits()}
              />
            </div>
            <div className="flex gap-2 mt-2">
              {[0, 5, 10, 20, 50].map((v) => (
                <Button key={v} variant="outline" size="sm" onClick={() => setEditValue(String(v))}>
                  ${v}
                </Button>
              ))}
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={saveBonusCredits} disabled={bonusMutation.isPending}>
              {bonusMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function UserRow({
  user,
  copiedEmail,
  onCopyEmail,
  onEditBonus,
}: {
  user: AdminUserResponse;
  copiedEmail: string | null;
  onCopyEmail: (email: string) => void;
  onEditBonus: (deploymentId: string, botName: string, current: number) => void;
}) {
  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-1">
          <span className="text-sm">{user.email}</span>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => onCopyEmail(user.email)}
          >
            {copiedEmail === user.email ? (
              <Check className="h-3 w-3 text-green-500" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </Button>
        </div>
      </TableCell>
      <TableCell className="text-sm">{user.name ?? '—'}</TableCell>
      <TableCell className="text-sm text-muted-foreground">
        {new Date(user.createdAt).toLocaleDateString()}
      </TableCell>
      <TableCell>
        {user.botCount > 0 ? (
          <div className="space-y-0.5">
            {user.deployments.map((d) => (
              <div key={d.id} className="flex items-center gap-1.5">
                <Badge variant={STATUS_VARIANT[d.status] ?? 'outline'} className="text-[10px]">
                  {d.status}
                </Badge>
                <span className="text-xs">{d.botName}</span>
              </div>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">No bots</span>
        )}
      </TableCell>
      <TableCell>
        {user.deployments.length > 0 ? (
          <div className="space-y-0.5">
            {user.deployments.map((d) => (
              <div key={d.id} className="flex items-center gap-1">
                <span className="text-sm">${d.bonusLimitUsd}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => onEditBonus(d.id, d.botName, d.bonusLimitUsd)}
                  title="Edit bonus credits"
                >
                  <Pencil className="h-3 w-3" />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </TableCell>
    </TableRow>
  );
}

function SiteApisTab() {
  const { data, isLoading } = useAdminSiteApis();
  const deleteMutation = useAdminDeleteSiteApi();
  const apis = (data as { apis: Record<string, unknown>[] } | undefined)?.apis ?? [];
  const {
    paged: pagedApis,
    page: apiPage,
    setPage: setApiPage,
    total: apiTotal,
    totalPages: apiTotalPages,
  } = usePagination(apis);

  return (
    <>
      <div className="mb-4">
        <h2 className="text-xl font-bold tracking-tight">
          Site API Registry ({apis.length} entries)
        </h2>
        <p className="text-sm text-muted-foreground">
          APIs that bypass Playwright — sidecar routes matching domains to these APIs automatically.
        </p>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading...
        </div>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Domain</TableHead>
                <TableHead>Match</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead className="w-[60px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedApis.map((api, i) => (
                <TableRow key={i}>
                  <TableCell className="font-mono text-xs">{String(api.domain ?? '')}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {String(api.match ?? '')}
                  </TableCell>
                  <TableCell className="text-xs">
                    {api.rewrite ? 'rewrite' : api.rewrite_rules ? 'rules' : 'base'}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-[300px] truncate">
                    {String(api.notes ?? '')}
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-destructive"
                      onClick={() => deleteMutation.mutate(String(api.domain))}
                      disabled={deleteMutation.isPending}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <PaginationBar
            page={apiPage}
            totalPages={apiTotalPages}
            total={apiTotal}
            setPage={setApiPage}
          />
        </>
      )}
    </>
  );
}
