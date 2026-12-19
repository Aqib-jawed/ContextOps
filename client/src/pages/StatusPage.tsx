import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Skeleton } from '../components/ui/Skeleton';
import { usePageTitle } from '../hooks/use-page-title';
import { formatDuration, formatTimestamp, useSecondsAgo } from '../lib/format';
import type { HealthStatus, PublicStatusIncident, PublicStatusResponse } from '../types/api';

const BANNER_STYLES: Record<HealthStatus, { label: string; className: string }> = {
  healthy: {
    label: 'All public systems operational',
    className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
  },
  degraded: {
    label: 'Degraded performance on some services',
    className: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  },
  down: {
    label: 'Major outage affecting one or more services',
    className: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
  },
};

function IncidentCard({ incident }: { incident: PublicStatusIncident }) {
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted">{incident.code}</span>
            <h3 className="text-base font-semibold text-text">{incident.title}</h3>
          </div>
          <p className="mt-1 text-xs text-muted">
            Service: <span className="text-text">{incident.serviceName}</span> · Started{' '}
            {formatTimestamp(incident.startedAt)}
            {incident.resolvedAt
              ? ` · Resolved ${formatTimestamp(incident.resolvedAt)} (${formatDuration(incident.startedAt, incident.resolvedAt)})`
              : ` · Ongoing (${formatDuration(incident.startedAt)})`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={incident.severity}>{incident.severity}</Badge>
          <Badge variant={incident.status}>{incident.status}</Badge>
        </div>
      </div>

      {incident.updates.length > 0 ? (
        <ul className="space-y-2 border-t border-border pt-3">
          {incident.updates.map((update, idx) => (
            <li key={`${update.at}-${idx}`} className="text-sm">
              <span className="mr-2 font-mono text-xs text-muted">
                {formatTimestamp(update.at)}
              </span>
              <span className="text-text">{update.message}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-border pt-3 text-xs text-muted">
          No public updates posted yet.
        </p>
      )}
    </Card>
  );
}

export function StatusPage() {
  usePageTitle('System Status');

  const query = useQuery({
    queryKey: queryKeys.publicStatus,
    queryFn: () => apiGet<PublicStatusResponse>('/public/status'),
    refetchInterval: 30_000,
  });

  const secondsAgo = useSecondsAgo(query.dataUpdatedAt);
  const statusData = query.data?.data;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text">Public Status</h1>
          <p className="mt-1 text-sm text-muted">
            Live health for public services and approved status updates only. Auto-refreshes every
            30s.
          </p>
        </div>
        {statusData ? (
          <p className="text-xs text-muted">
            Last updated {formatTimestamp(statusData.updatedAt)} ({secondsAgo}s ago)
          </p>
        ) : null}
      </div>

      {query.isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState
          message="Unable to fetch public status right now."
          onRetry={() => void query.refetch()}
        />
      ) : statusData ? (
        <>
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-5 py-4 text-base font-semibold ${BANNER_STYLES[statusData.status].className}`}
          >
            {BANNER_STYLES[statusData.status].label}
          </div>

          <section aria-labelledby="public-services-heading" className="space-y-3">
            <h2 id="public-services-heading" className="text-lg font-semibold text-text">
              Services
            </h2>
            {statusData.services.length === 0 ? (
              <EmptyState
                title="No public services"
                description="Services marked public will appear here."
              />
            ) : (
              <Card className="divide-y divide-border p-0">
                {statusData.services.map((service) => (
                  <div
                    key={service.slug}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-text">{service.name}</p>
                      <p className="font-mono text-xs text-muted">{service.slug}</p>
                    </div>
                    <Badge variant={service.status}>{service.status}</Badge>
                  </div>
                ))}
              </Card>
            )}
          </section>

          <section aria-labelledby="active-incidents-heading" className="space-y-3">
            <h2 id="active-incidents-heading" className="text-lg font-semibold text-text">
              Active Incidents
            </h2>
            {statusData.activeIncidents.length === 0 ? (
              <Card className="text-sm text-muted">No active public incidents.</Card>
            ) : (
              <div className="space-y-3">
                {statusData.activeIncidents.map((incident) => (
                  <IncidentCard key={incident.code} incident={incident} />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="resolved-incidents-heading" className="space-y-3">
            <h2 id="resolved-incidents-heading" className="text-lg font-semibold text-text">
              Resolved (Last 7 Days)
            </h2>
            {statusData.recentResolvedIncidents.length === 0 ? (
              <Card className="text-sm text-muted">
                No resolved public incidents in the last 7 days.
              </Card>
            ) : (
              <div className="space-y-3">
                {statusData.recentResolvedIncidents.map((incident) => (
                  <IncidentCard key={incident.code} incident={incident} />
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
