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
  Search,
} from 'lucide-react';
import { useState, useMemo, useDeferredValue } from 'react';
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
import { useDeploymentUsage } from '@/lib/hooks/use-deployments';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

function formatRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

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
    <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-muted-foreground">
      <span>
        {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          disabled={page === 0}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="min-w-[4rem] text-center tabular-nums">
          {page + 1} / {totalPages}
        </span>
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          disabled={page >= totalPages - 1}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const { isAdmin } = useAuth();

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  return (
    <>
      <DashboardHeader title="Admin" />
      <div className="p-4 sm:p-6 lg:p-8">
        <Tabs defaultValue="bots">
          <TabsList>
            <TabsTrigger value="bots">Bots</TabsTrigger>
            <TabsTrigger value="users">Users</TabsTrigger>
            <TabsTrigger value="site-apis">Site APIs</TabsTrigger>
          </TabsList>

          <TabsContent value="bots" className="mt-6">
            <BotsTab />
          </TabsContent>
          <TabsContent value="users" className="mt-6">
            <UsersTab />
          </TabsContent>
          <TabsContent value="site-apis" className="mt-6">
            <SiteApisTab />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}

function BotsTab() {
  const [botSearch, setBotSearch] = useState('');
  const [runningOnly, setRunningOnly] = useState(false);
  const deferredBotSearch = useDeferredValue(botSearch);
  const { data: deployments, isLoading } = useAdminDeployments(deferredBotSearch);
  const restartMutation = useAdminRestartDeployment();
  const stopMutation = useAdminStopDeployment();
  const deleteMutation = useAdminDeleteDeployment();
  const refreshAllMutation = useAdminRefreshAllConfigs();
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!deployments) return [];
    let list = deployments;
    if (runningOnly) list = list.filter((d) => d.status === 'RUNNING');
    return list;
  }, [deployments, runningOnly]);

  const { paged, page, setPage, total, totalPages } = usePagination(filtered);

  // Reset page on filter change
  const [prevFilterKey, setPrevFilterKey] = useState('');
  const filterKey = `${botSearch}|${runningOnly}`;
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setPage(0);
  }

  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        <h2 className="text-lg font-semibold tracking-tight">All Bots</h2>
        {deployments && deployments.length > 0 && (
          <Badge variant="secondary" className="tabular-nums">
            {filtered.length !== deployments.length
              ? `${filtered.length}/${deployments.length}`
              : deployments.length}
          </Badge>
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
              ? `Restarting...`
              : refreshAllMutation.isSuccess
                ? `Restarted ${refreshAllMutation.data?.refreshed ?? 0} bots`
                : 'Restart All Bots'}
          </Button>
        </div>
      </div>

      <div className="mb-4 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by name, owner..."
            value={botSearch}
            onChange={(e) => setBotSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Button
          variant={runningOnly ? 'default' : 'outline'}
          size="sm"
          onClick={() => setRunningOnly((v) => !v)}
          className="shrink-0"
        >
          Running
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : !deployments || deployments.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">No deployments found.</p>
      ) : (
        <div className="rounded-lg border">
          <Table className="text-[13px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-3">Bot</TableHead>
                <TableHead className="px-3">Owner</TableHead>
                <TableHead className="px-3">Platform</TableHead>
                <TableHead className="px-3">Model</TableHead>
                <TableHead className="px-3">Status</TableHead>
                <TableHead className="px-3">Usage</TableHead>
                <TableHead className="px-3">Active</TableHead>
                <TableHead className="px-3 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paged.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="px-3">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium">{d.botName}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 opacity-0 group-hover:opacity-100"
                        onClick={() => {
                          const name = `bot_${d.id}`;
                          void navigator.clipboard.writeText(name).then(() => {
                            setCopiedId(d.id);
                            setTimeout(() => setCopiedId(null), 2000);
                          });
                        }}
                        title="Copy container name"
                      >
                        {copiedId === d.id ? (
                          <Check className="h-3 w-3 text-green-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell className="px-3 text-muted-foreground">
                    {d.ownerName || d.ownerEmail.split('@')[0]}
                  </TableCell>
                  <TableCell className="px-3">
                    <Badge variant="secondary" className="text-[11px]">
                      {d.platform}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-3 text-muted-foreground">{d.model}</TableCell>
                  <TableCell className="px-3">
                    <Badge variant={STATUS_VARIANT[d.status] ?? 'outline'} className="text-[11px]">
                      {d.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-3">
                    <BotUsageCell deploymentId={d.id} />
                  </TableCell>
                  <TableCell className="px-3 text-muted-foreground">
                    {formatRelativeTime(d.updatedAt)}
                  </TableCell>
                  <TableCell className="px-3 text-right">
                    <div className="flex items-center justify-end gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={d.status === 'DEPLOYING' || restartMutation.isPending}
                        onClick={() => restartMutation.mutate(d.id)}
                        title="Restart"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={
                          d.status === 'STOPPED' ||
                          d.status === 'FAILED' ||
                          d.status === 'PENDING_PAYMENT' ||
                          stopMutation.isPending
                        }
                        onClick={() => stopMutation.mutate(d.id)}
                        title="Stop"
                      >
                        <Square className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        disabled={deleteMutation.isPending}
                        onClick={() => setDeleteTarget({ id: d.id, name: d.botName })}
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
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

function BotUsageCell({ deploymentId }: { deploymentId: string }) {
  const { data: usage } = useDeploymentUsage(deploymentId);

  if (!usage) return <span className="text-muted-foreground">—</span>;

  const { estimatedCostUsd, limitUsd, usagePercent } = usage;

  if (limitUsd === 0) {
    return (
      <span className="tabular-nums text-sm text-muted-foreground">
        ${estimatedCostUsd.toFixed(2)}
      </span>
    );
  }

  const colorClass =
    usagePercent > 80 ? 'text-red-500' : usagePercent >= 50 ? 'text-yellow-500' : 'text-green-500';

  return (
    <div className="flex flex-col gap-0.5">
      <span className="tabular-nums text-sm">
        ${estimatedCostUsd.toFixed(2)} <span className="text-muted-foreground">/ ${limitUsd}</span>
      </span>
      <div className="flex items-center gap-1.5">
        <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden">
          <div
            className={`h-full rounded-full ${
              usagePercent > 80
                ? 'bg-red-500'
                : usagePercent >= 50
                  ? 'bg-yellow-500'
                  : 'bg-green-500'
            }`}
            style={{ width: `${Math.min(usagePercent, 100)}%` }}
          />
        </div>
        <span className={`tabular-nums text-xs ${colorClass}`}>{usagePercent.toFixed(0)}%</span>
      </div>
    </div>
  );
}

function UsersTab() {
  const [searchQuery, setSearchQuery] = useState('');
  const [botsOnly, setBotsOnly] = useState(false);
  const deferredSearch = useDeferredValue(searchQuery);
  const { data: result, isLoading } = useAdminUsers(0, 100, deferredSearch);
  const allUsers = result?.data ?? [];
  const userTotal = result?.pagination.total ?? 0;

  const filteredAndSorted = useMemo(() => {
    let users = allUsers;

    // Filter: only users with bots (client-side, not worth a backend param)
    if (botsOnly) {
      users = users.filter((u) => u.deployments.length > 0);
    }

    // Sort: users with bots first, then users without bots
    return [...users].sort((a, b) => {
      const aHasBots = a.deployments.length > 0 ? 0 : 1;
      const bHasBots = b.deployments.length > 0 ? 0 : 1;
      return aHasBots - bHasBots;
    });
  }, [allUsers, botsOnly]);

  const {
    paged: pagedUsers,
    page: userPage,
    setPage: setUserPage,
    total: filteredTotal,
    totalPages: userTotalPages,
  } = usePagination(filteredAndSorted);

  // Reset to page 0 when search query changes
  const [prevQuery, setPrevQuery] = useState(searchQuery);
  if (searchQuery !== prevQuery) {
    setPrevQuery(searchQuery);
    setUserPage(0);
  }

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
    if (!filteredAndSorted.length) return;
    const emails = filteredAndSorted.map((u) => u.email).join('\n');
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
      <div className="mb-6 flex items-center gap-3">
        <h2 className="text-lg font-semibold tracking-tight">All Users</h2>
        {userTotal > 0 && (
          <Badge variant="secondary" className="tabular-nums">
            {userTotal}
          </Badge>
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

      <div className="mb-4 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by email or name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <Button
          variant={botsOnly ? 'default' : 'outline'}
          size="sm"
          onClick={() => setBotsOnly((v) => !v)}
          className="shrink-0"
        >
          With bots
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : pagedUsers.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">
          {searchQuery.trim() ? 'No users match your search.' : 'No users found.'}
        </p>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4">Email</TableHead>
                <TableHead className="px-4">Name</TableHead>
                <TableHead className="px-4">Registered</TableHead>
                <TableHead className="px-4">Bots</TableHead>
                <TableHead className="px-4">Bonus Credits</TableHead>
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
            total={filteredTotal}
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
      <TableCell className="px-4">
        <div className="flex items-center gap-1.5">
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
      <TableCell className="px-4 text-sm">{user.name ?? '—'}</TableCell>
      <TableCell className="px-4 text-sm tabular-nums text-muted-foreground">
        {new Date(user.createdAt).toLocaleDateString()}
      </TableCell>
      <TableCell className="px-4">
        {user.botCount > 0 ? (
          <div className="space-y-1">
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
      <TableCell className="px-4">
        {user.deployments.length > 0 ? (
          <div className="space-y-1">
            {user.deployments.map((d) => (
              <div key={d.id} className="flex items-center gap-1">
                <span className="text-sm tabular-nums">${d.bonusLimitUsd}</span>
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
  const [apiSearch, setApiSearch] = useState('');
  const allApis = (data as { apis: Record<string, unknown>[] } | undefined)?.apis ?? [];
  const apis = useMemo(() => {
    if (!apiSearch.trim()) return allApis;
    const q = apiSearch.trim().toLowerCase();
    return allApis.filter(
      (a) =>
        String(a.domain ?? '')
          .toLowerCase()
          .includes(q) ||
        String(a.match ?? '')
          .toLowerCase()
          .includes(q) ||
        String(a.note ?? a.hint ?? '')
          .toLowerCase()
          .includes(q),
    );
  }, [allApis, apiSearch]);
  const {
    paged: pagedApis,
    page: apiPage,
    setPage: setApiPage,
    total: apiTotal,
    totalPages: apiTotalPages,
  } = usePagination(apis);

  return (
    <>
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Site API Registry</h2>
          {apis.length > 0 && (
            <Badge variant="secondary" className="tabular-nums">
              {apis.length}
            </Badge>
          )}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          APIs that bypass Playwright — sidecar routes matching domains to these APIs automatically.
        </p>
        <div className="relative mt-3 max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search APIs..."
            value={apiSearch}
            onChange={(e) => setApiSearch(e.target.value)}
            className="h-9 w-full rounded-md border bg-background pl-9 pr-3 text-sm outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4">Domain</TableHead>
                <TableHead className="px-4">Match</TableHead>
                <TableHead className="px-4">Type</TableHead>
                <TableHead className="px-4">Notes</TableHead>
                <TableHead className="w-[60px] px-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedApis.map((api, i) => (
                <TableRow key={i}>
                  <TableCell className="px-4">
                    <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                      {String(api.domain ?? '')}
                    </code>
                  </TableCell>
                  <TableCell className="px-4 text-xs text-muted-foreground">
                    {String(api.match ?? '')}
                  </TableCell>
                  <TableCell className="px-4">
                    <Badge variant="outline" className="text-xs font-normal">
                      {api.rewrite ? 'rewrite' : api.rewrite_rules ? 'rules' : 'base'}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-[300px] truncate px-4 text-xs text-muted-foreground">
                    {String(api.notes ?? '')}
                  </TableCell>
                  <TableCell className="px-4">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={() => deleteMutation.mutate(String(api.domain))}
                      disabled={deleteMutation.isPending}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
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
        </div>
      )}
    </>
  );
}
