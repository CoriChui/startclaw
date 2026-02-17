import Link from 'next/link';

export function Footer() {
  return (
    <footer className="border-t border-border bg-background py-12">
      <div className="mx-auto max-w-6xl px-6">
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-between">
          <p className="text-sm text-muted-foreground">© 2026 StartClaw.ai. All rights reserved.</p>
          <nav className="flex gap-6">
            <Link href="/login" className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              Login
            </Link>
            <a href="#" className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              GitHub
            </a>
            <a href="#" className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              Privacy
            </a>
            <a href="#" className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              Terms
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
