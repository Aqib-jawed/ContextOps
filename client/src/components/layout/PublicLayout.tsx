import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../../features/auth/auth-context';

export function PublicLayout() {
  const { user } = useAuth();

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-text">
      <header className="border-b border-border bg-surface/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
            <span>ContextOps</span>
          </Link>

          <nav aria-label="Public navigation" className="flex items-center gap-3 text-sm sm:gap-4">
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

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>

      <footer className="border-t border-border bg-surface/60">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>Unofficial candidate project, not affiliated with or endorsed by Frigga Cloud.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/" className="transition-colors hover:text-text">
              Ecosystem Portal
            </Link>
            <Link to="/status" className="transition-colors hover:text-text">
              Status Page
            </Link>
            <Link to="/code0" className="transition-colors hover:text-text">
              Built with Code0
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
