import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Skeleton } from '../components/ui/Skeleton';
import { Table, TableContainer, TableHead, Td, Th } from '../components/ui/Table';
import { useAuth } from '../features/auth/auth-context';
import { IncidentActions } from '../features/incidents/IncidentActions';
import { formatDuration, formatTimestamp, shortSha } from '../lib/format';
import { hasRequiredRole } from '../lib/roles';
import type { Alert, Incident } from '../types/api';

export function IncidentDetailPage() {
  const { number = '' } = useParams<{ number: string }>();
  const { user } = useAuth();
  const canAct = user ? hasRequiredRole(user.role, 'member') : false;
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const incidentQuery = useQuery({
    queryKey: queryKeys.incident(number),
    queryFn: async () => (await apiGet<Incident>(`/incidents/${number}`)).data,
    enabled: number.length > 0,
    refetchInterval: 10_000,
  });

  const incident = incidentQuery.data;

  const alertsQuery = useQuery({
    queryKey: queryKeys.alerts({ serviceId: incident?.serviceId, incidentId: incident?.id }),
    queryFn: async () => {
      if (!incident) return [];
      const res = await apiGet<Alert[]>(`/alerts?serviceId=${incident.serviceId}&limit=100`);
      return res.data.filter((alert) => alert.incidentId === incident.id);
    },
    enabled: Boolean(incident),
    refetchInterval: 10_000,
  });

  if (incidentQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (incidentQuery.isError || !incident) {
    return (
      <ErrorState
        message={
          incidentQuery.error instanceof Error ? incidentQuery.error.message : 'Incident not found'
        }
        onRetry={() => void incidentQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-3">
        <Link to="/app/incidents" className="text-xs text-muted hover:text-text">
          ← Back to incidents
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-sm font-semibold text-accent">{incident.code}</span>
          <Badge variant={incident.severity}>{incident.severity}</Badge>
          <Badge variant={incident.status}>{incident.status}</Badge>
          <span className="font-mono text-xs text-muted">
            Duration: {formatDuration(incident.startedAt, incident.resolvedAt)}
          </span>
        </div>
        <h1 className="text-2xl font-semibold text-text">{incident.title}</h1>
        <p className="text-sm text-muted">
          Service:{' '}
          {incident.service ? (
            <Link
              to={`/app/services/${incident.service.slug}`}
              className="text-accent hover:underline"
            >
              {incident.service.name}
            </Link>
          ) : (
            incident.serviceId
          )}{' '}
          · Started {formatTimestamp(incident.startedAt)}
          {incident.nextEscalationAt && incident.status === 'open' && (
            <> · Next escalation {formatTimestamp(incident.nextEscalationAt)}</>
          )}
        </p>
      </div>

      {conflictMessage && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          {conflictMessage}
        </div>
      )}

      {canAct && user && (
        <Card className="py-3">
          <IncidentActions
            incident={incident}
            currentUser={user}
            onConflictMessage={setConflictMessage}
          />
        </Card>
      )}

      {/* Suspected changes */}
      <section className="space-y-3" aria-labelledby="suspects-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="suspects-heading" className="text-lg font-semibold text-text">
            Suspected changes
          </h2>
          <span className="font-mono text-xs text-muted">
            Heuristic ranking · {incident.algorithmVersion ?? 'corr-v1'}
          </span>
        </div>

        {incident.suspectedChanges.length === 0 ? (
          <EmptyState
            title="No suspected deployments"
            description="No production deployments matched the lookback window on this service or upstream dependencies."
          />
        ) : (
          <div className="space-y-3">
            {incident.suspectedChanges.map((suspect, index) => {
              const pct = Math.max(2, Math.min(100, Math.round(suspect.score * 100)));
              return (
                <Card key={suspect.deploymentId} className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="accent">#{index + 1}</Badge>
                        {suspect.service ? (
                          <Link
                            to={`/app/services/${suspect.service.slug}`}
                            className="font-medium text-accent hover:underline"
                          >
                            {suspect.service.name}
                          </Link>
                        ) : (
                          <span className="font-mono text-xs text-text">{suspect.serviceId}</span>
                        )}
                        {suspect.deployment && (
                          <span className="font-mono text-xs text-muted">
                            v{suspect.deployment.version} · {shortSha(suspect.deployment.commitSha)}{' '}
                            by {suspect.deployment.author}
                          </span>
                        )}
                      </div>
                      {suspect.deployment && (
                        <p className="text-xs text-muted">
                          Deployed {formatTimestamp(suspect.deployment.deployedAt)}
                        </p>
                      )}
                    </div>
                    <div className="w-36 text-right">
                      <p className="font-mono text-sm font-semibold text-text">
                        {(suspect.score * 100).toFixed(1)}%
                      </p>
                      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-sky-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
                    {suspect.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Attached alerts */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-text">Attached alerts</h2>
          {(alertsQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No attached alerts"
              description="Alerts linked to this incident appear here."
            />
          ) : (
            <TableContainer>
              <Table>
                <TableHead>
                  <tr>
                    <Th>Alert</Th>
                    <Th>Severity</Th>
                    <Th>Count</Th>
                  </tr>
                </TableHead>
                <tbody>
                  {(alertsQuery.data ?? []).map((alert) => (
                    <tr key={alert.id}>
                      <Td>
                        <p className="text-sm text-text">{alert.title}</p>
                        <p className="text-xs text-muted">{alert.source}</p>
                      </Td>
                      <Td>
                        <Badge variant={alert.severity}>{alert.severity}</Badge>
                      </Td>
                      <Td>
                        {alert.count > 1 ? (
                          <Badge variant="high">x{alert.count} deduped</Badge>
                        ) : (
                          <span className="font-mono text-xs text-muted">1</span>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableContainer>
          )}
        </section>

        {/* Timeline */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-text">Timeline</h2>
          {incident.timeline.length === 0 ? (
            <EmptyState
              title="No timeline events"
              description="Updates will appear chronologically."
            />
          ) : (
            <div className="space-y-2">
              {incident.timeline.map((entry, idx) => (
                <Card key={`${entry.type}-${entry.at}-${idx}`} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="neutral">{entry.type.replace(/_/g, ' ')}</Badge>
                      {entry.public && <Badge variant="accent">public</Badge>}
                    </div>
                    <span className="font-mono text-xs text-muted">
                      {formatTimestamp(entry.at)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-text">{entry.message}</p>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
