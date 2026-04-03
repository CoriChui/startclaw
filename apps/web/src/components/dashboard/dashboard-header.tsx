import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSidebar } from '@/lib/sidebar-context';

interface DashboardHeaderProps {
  title: string;
}

export function DashboardHeader({ title }: DashboardHeaderProps) {
  const { toggle } = useSidebar();

  return (
    <header className="flex h-14 items-center gap-3 border-b border-border px-4 md:hidden">
      <Button variant="ghost" size="icon" className="shrink-0" onClick={toggle}>
        <Menu className="h-5 w-5" />
        <span className="sr-only">Toggle sidebar</span>
      </Button>
      <h1 className="text-lg font-display font-semibold text-foreground truncate">{title}</h1>
    </header>
  );
}
