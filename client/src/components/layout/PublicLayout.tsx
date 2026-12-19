import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../../features/auth/auth-context';

export function PublicLayout() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-canvas text-text">
      <header className="border-b border-border bg-surface/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-text"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
            <span>ContextOps</span>
          </Link>

          <nav aria-label="Public navigation" className="flex items-center gap-4 text-sm">
            <Link to="/" className="text-muted transition-colors hover:text-text">
              Portal
            </Link>
            <Link to="/status" className="text-muted transition-colors hover:text-text">
              Status
            </Link>
            <Link
              to="/code0"
              className="hidden text-muted transition-colors hover:text-text sm:inline"
            >
              Code0
            </Link>
            {user ? (
              <Link
                to="/app"
                className="rounded-lg bg-sky-500 px-3 py-1.5 font-medium text-slate-950 transition-colors hover:bg-sky-400"
              >
                Console
              </Link>
            ) : (
              <Link
                to="/login"
                className="rounded-lg border border-border bg-surface-elevated px-3 py-1.5 font-medium text-text transition-colors hover:bg-slate-800"
              >
                Sign in
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
