import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../features/auth/auth-context';
import { hasRequiredRole } from '../../lib/roles';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
  adminOnly?: boolean;
  demoOnly?: boolean;
}

const DEMO_ENABLED = (import.meta.env.VITE_DEMO_MODE ?? 'true') !== 'false';

const NAV_ITEMS: NavItem[] = [
  { to: '/app', label: 'Dashboard', end: true },
  { to: '/app/services', label: 'Services' },
  { to: '/app/incidents', label: 'Incidents' },
  { to: '/app/graph', label: 'Graph' },
  { to: '/app/demo', label: 'Demo Lab', demoOnly: true },
  { to: '/app/users', label: 'Users', adminOnly: true },
];

export function AppLayout() {
  const { user, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.adminOnly && (!user || !hasRequiredRole(user.role, 'admin'))) {
      return false;
    }
    if (item.demoOnly && !DEMO_ENABLED) {
      return false;
    }
    return true;
  });

  const renderLinks = (onNavigate?: () => void) => (
    <nav aria-label="Console navigation" className="flex flex-col gap-1">
      {visibleItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            clsx(
              'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              isActive
                ? 'bg-sky-500/15 text-sky-300'
                : 'text-muted hover:bg-surface-elevated hover:text-text',
            )
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-canvas text-text">
      {/* Desktop sidebar */}
      <aside className="hidden w-56 shrink-0 border-r border-border bg-surface p-4 md:flex md:flex-col">
        <Link
          to="/app"
          className="mb-6 flex items-center gap-2 px-2 text-sm font-semibold text-text"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
          <span>ContextOps</span>
        </Link>
        {renderLinks()}
        <div className="mt-auto border-t border-border pt-4 text-xs text-muted">
          <Link to="/status" className="block px-2 py-1 hover:text-text">
            Public status ↗
          </Link>
          <Link to="/" className="block px-2 py-1 hover:text-text">
            Ecosystem portal ↗
          </Link>
        </div>
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 flex w-64 flex-col border-r border-border bg-surface p-4">
            <div className="mb-6 flex items-center justify-between px-2">
              <span className="flex items-center gap-2 text-sm font-semibold text-text">
                <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
                ContextOps
              </span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setDrawerOpen(false)}
                className="rounded px-2 py-1 text-muted hover:text-text"
              >
                ✕
              </button>
            </div>
            {renderLinks(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 sm:px-6">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={() => setDrawerOpen(true)}
            className="rounded-lg border border-border px-2.5 py-1.5 text-sm text-text hover:bg-surface-elevated md:hidden"
          >
            Menu
          </button>
          <div className="hidden text-xs font-medium uppercase tracking-wider text-muted md:block">
            Console
          </div>

          {user && (
            <div className="flex items-center gap-3">
              <div className="hidden text-right sm:block">
                <p className="text-sm font-medium leading-tight text-text">{user.name}</p>
                <p className="text-xs text-muted">{user.email}</p>
              </div>
              <Badge variant={user.role}>{user.role}</Badge>
              <Button variant="ghost" size="sm" onClick={logout}>
                Log out
              </Button>
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
