import { Link, useLocation } from 'react-router-dom';
import { Bot, BookOpen, Puzzle, Shield, LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useSidebar } from '@/lib/sidebar-context';
import { ThemeToggle } from '@/components/dashboard/theme-toggle';
import { cn } from '@/lib/utils';

const baseNavItems = [
  { icon: Bot, label: 'Bots', href: '/dashboard' },
  { icon: Puzzle, label: 'Skills', href: '/dashboard/skills' },
  { icon: BookOpen, label: 'Knowledge Base', href: '/dashboard/support' },
];

export function SidebarMobile() {
  const { pathname } = useLocation();
  const { user, isAdmin, logout } = useAuth();

  const navItems = isAdmin
    ? [...baseNavItems, { icon: Shield, label: 'Admin', href: '/dashboard/admin' }]
    : baseNavItems;
  const { isOpen, close } = useSidebar();

  function handleSignOut() {
    logout();
    window.location.href = 'https://startclaw.ai';
  }

  function isActive(href: string) {
    if (href === '/dashboard')
      return pathname === '/dashboard' || pathname.startsWith('/dashboard/bots');
    return pathname.startsWith(href);
  }

  const initials = user?.name
    ? user.name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    : (user?.email?.slice(0, 2).toUpperCase() ?? '??');

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && close()}>
      <SheetContent side="left" className="w-72 p-0 flex flex-col" aria-describedby={undefined}>
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <div className="flex h-16 items-center px-6 shrink-0">
          <Link
            to="/dashboard"
            className="flex items-center gap-2 text-lg font-bold tracking-tight"
            onClick={close}
          >
            <img src="/logo.png" alt="StartClaw" width={28} height={28} />
            StartClaw
          </Link>
        </div>

        <nav className="flex flex-col gap-1 px-3 py-2 flex-1 overflow-y-auto">
          {navItems.map((item) => (
            <Link
              key={item.href}
              to={item.href}
              onClick={close}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                isActive(item.href)
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="border-t border-border p-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
              {initials}
            </div>
            <div className="flex-1 truncate">
              <p className="truncate text-sm font-medium">{user?.name || user?.email}</p>
              <Badge variant="secondary" className="mt-0.5 text-xs">
                {(user?.activeSubscriptionCount ?? 0) > 0
                  ? `${user?.activeSubscriptionCount} bot(s)`
                  : 'No subscription'}
              </Badge>
            </div>
            <ThemeToggle />
            <Button variant="ghost" size="icon" className="shrink-0" onClick={handleSignOut}>
              <LogOut className="h-4 w-4" />
              <span className="sr-only">Sign out</span>
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
