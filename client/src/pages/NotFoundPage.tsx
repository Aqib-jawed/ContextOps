import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md py-16">
      <Card className="text-center">
        <p className="font-mono text-sm text-accent">404</p>
        <h1 className="mt-2 text-xl font-semibold text-text">Page not found</h1>
        <p className="mt-2 text-sm text-muted">The page you requested does not exist.</p>
        <Link
          to="/"
          className="mt-5 inline-flex rounded-lg border border-border bg-surface-elevated px-4 py-2 text-sm font-medium text-text hover:bg-slate-800"
        >
          Go home
        </Link>
      </Card>
    </div>
  );
}
