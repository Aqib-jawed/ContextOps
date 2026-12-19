import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';

export function PublicHomePage() {
  return (
    <div className="space-y-6 py-6">
      <Card className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-widest text-accent">ContextOps</p>
        <h1 className="mt-2 text-3xl font-semibold text-text">
          Connected engineering context for incidents
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Link services, deployments, alerts, and incidents in one place to answer what changed when
          production breaks.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/login"
            className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-sky-400"
          >
            Sign in to Console
          </Link>
          <Link
            to="/status"
            className="rounded-lg border border-border bg-surface-elevated px-4 py-2 text-sm font-medium text-text hover:bg-slate-800"
          >
            View Status Page
          </Link>
        </div>
      </Card>
    </div>
  );
}
