import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Skeleton } from '../components/ui/Skeleton';
import { formatTimestamp, shortSha, useSecondsAgo } from '../lib/format';
import type { DashboardSummary, Service } from '../types/api';

const POLL_MS = 10_000;

export function DashboardPage() {
  const summaryQuery = useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: async () => (await apiGet<DashboardSummary>('/dashboard/summary')).data,
    refetchInterval: POLL_MS,
  });

  const servicesQuery = useQuery({
    queryKey: queryKeys.services({}),
    queryFn: async () => (await apiGet<Service[]>('/services?limit=50')).data,
    refetchInterval: POLL_MS,
  });

  const secondsAgo = useSecondsAgo(summaryQuery.dataUpdatedAt);

  if (summaryQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (summaryQuery.isError) {
    return (
      <ErrorState
        message={
          summaryQuery.error instanceof Error
            ? summaryQuery.error.message
            : 'Failed to load dashboard'
        }
        onRetry={() => void summaryQuery.refetch()}
      />
    );
  }

  const summary = summaryQuery.data;
  if (!summary) return null;

  const totalOpen =
    summary.openIncidentsBySeverity.low +
    summary.openIncidentsBySeverity.medium +
    summary.openIncidentsBySeverity.high +
    summary.openIncidentsBySeverity.critical;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-text">Dashboard</h1>
          <p className="mt-1 text-sm text-muted">
            Live operational overview of incidents, service health, and recent changes.
          </p>
        </div>
        <Badge variant="neutral">Updated {secondsAgo}s ago</Badge>
      </div>

      {/* Summary cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">Open incidents</p>
          <p className="mt-2 text-3xl font-semibold text-text">{totalOpen}</p>
          <p className="mt-2 text-xs text-muted">
            {summary.openIncidentsBySeverity.critical} critical ·{' '}
            {summary.openIncidentsBySeverity.high} high
          </p>
        </Card>

        <Card>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">Services health</p>
          <p className="mt-2 text-3xl font-semibold text-healthy">
            {summary.servicesByHealth.healthy}
            <span className="text-sm font-normal text-muted"> healthy</span>
          </p>
          <p className="mt-2 text-xs text-muted">
            {summary.servicesByHealth.degraded} degraded · {summary.servicesByHealth.down} down
          </p>
        </Card>

        <Card>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">MTTR (30d)</p>
          <p className="mt-2 text-3xl font-semibold text-text">
            {summary.mttrMinutes30d !== null ? `${summary.mttrMinutes30d}m` : '—'}
          </p>
          <p className="mt-2 text-xs text-muted">Mean time to resolve</p>
        </Card>

        <Card>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">
            Noise reduction (24h)
          </p>
          <p className="mt-2 text-3xl font-semibold text-accent">
            {summary.noiseReductionPercent}%
          </p>
          <p className="mt-2 text-xs text-muted">
            {summary.rawAlertEvents24h} raw → {summary.uniqueAlerts24h} unique alerts
          </p>
        </Card>
      </div>

      {/* Services health grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-text">Services health</h2>
          <Link to="/app/services" className="text-xs font-medium text-accent hover:underline">
            View all →
          </Link>
        </div>
        {(servicesQuery.data ?? []).length === 0 ? (
          <EmptyState
            title="No services registered"
            description="Create a service or run the seed script to populate the catalog."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(servicesQuery.data ?? []).map((svc) => (
              <Link key={svc.id} to={`/app/services/${svc.slug}`} className="block">
                <Card className="h-full transition-colors hover:border-slate-600">
                  <div className="flex items-start justify-between gap-2">
                    <span className="truncate text-sm font-medium text-text">{svc.name}</span>
                    <Badge variant={svc.health ?? 'healthy'}>{svc.health ?? 'healthy'}</Badge>
                  </div>
                  <p className="mt-1 font-mono text-xs text-muted">{svc.slug}</p>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent incidents */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-text">Recent incidents</h2>
            <Link to="/app/incidents" className="text-xs font-medium text-accent hover:underline">
              View all →
            </Link>
          </div>
          {summary.recentIncidents.length === 0 ? (
            <EmptyState title="No incidents" description="All quiet across your services." />
          ) : (
            <div className="space-y-2">
              {summary.recentIncidents.map((inc) => (
                <Link key={inc.id} to={`/app/incidents/${inc.code}`} className="block">
                  <Card className="flex items-center justify-between gap-3 py-3 transition-colors hover:border-slate-600">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-accent">{inc.code}</span>
                        <Badge variant={inc.severity}>{inc.severity}</Badge>
                        <Badge variant={inc.status}>{inc.status}</Badge>
                      </div>
                      <p className="mt-1 truncate text-sm text-text">{inc.title}</p>
                    </div>
                    <span className="shrink-0 text-xs text-muted">{inc.service?.slug ?? '—'}</span>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Recent deployments */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-text">Recent deployments</h2>
          {summary.recentDeployments.length === 0 ? (
            <EmptyState
              title="No deployments yet"
              description="Send a signed deploy webhook to populate the stream."
            />
          ) : (
            <div className="space-y-2">
              {summary.recentDeployments.map((dep) => (
                <Card key={dep.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-text">
                      {dep.service?.slug ?? 'service'}{' '}
                      <span className="font-mono text-xs text-accent">{dep.version}</span>
                    </p>
                    <p className="text-xs text-muted">
                      <code>{shortSha(dep.commitSha)}</code> by {dep.author} · {dep.env}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-muted">
                    {formatTimestamp(dep.deployedAt)}
                  </span>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
