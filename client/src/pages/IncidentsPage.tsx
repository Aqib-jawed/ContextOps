import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Select } from '../components/ui/Select';
import { Skeleton } from '../components/ui/Skeleton';
import { Table, TableContainer, TableHead, Td, Th } from '../components/ui/Table';
import { formatDuration, formatTimestamp } from '../lib/format';
import type { CursorMeta, Incident, Service } from '../types/api';

export function IncidentsPage() {
  const [status, setStatus] = useState('');
  const [severity, setSeverity] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [extraItems, setExtraItems] = useState<Incident[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);

  const buildQs = (cursor?: string | null) => {
    const params = new URLSearchParams({ limit: '20' });
    if (status) params.set('status', status);
    if (severity) params.set('severity', severity);
    if (serviceId) params.set('serviceId', serviceId);
    if (cursor) params.set('cursor', cursor);
    return params.toString();
  };

  const servicesQuery = useQuery({
    queryKey: queryKeys.services({}),
    queryFn: async () => (await apiGet<Service[]>('/services?limit=100')).data,
  });

  const query = useQuery({
    queryKey: queryKeys.incidents({ status, severity, serviceId }),
    queryFn: async () => apiGet<Incident[], CursorMeta>(`/incidents?${buildQs()}`),
    refetchInterval: 10_000,
  });

  const combined = [...(query.data?.data ?? []), ...extraItems];
  // Active-first ordering while preserving newest-first within each group.
  const sorted = [...combined].sort((a, b) => Number(b.active) - Number(a.active));
  const nextCursor =
    extraCursor !== undefined ? extraCursor : (query.data?.meta?.nextCursor ?? null);

  const resetFilters = (nextStatus: string, nextSeverity: string, nextServiceId: string) => {
    setStatus(nextStatus);
    setSeverity(nextSeverity);
    setServiceId(nextServiceId);
    setExtraItems([]);
    setExtraCursor(undefined);
  };

  const handleLoadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await apiGet<Incident[], CursorMeta>(`/incidents?${buildQs(nextCursor)}`);
      setExtraItems((prev) => [...prev, ...res.data]);
      setExtraCursor(res.meta?.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-text">Incidents</h1>
        <p className="mt-1 text-sm text-muted">
          Active incidents appear first. Auto-refreshes every 10 seconds.
        </p>
      </div>

      <div className="grid gap-3 sm:max-w-2xl sm:grid-cols-3">
        <Select
          label="Status"
          value={status}
          onChange={(e) => resetFilters(e.target.value, severity, serviceId)}
          options={[
            { value: '', label: 'All statuses' },
            { value: 'open', label: 'Open' },
            { value: 'acknowledged', label: 'Acknowledged' },
            { value: 'resolved', label: 'Resolved' },
          ]}
        />
        <Select
          label="Severity"
          value={severity}
          onChange={(e) => resetFilters(status, e.target.value, serviceId)}
          options={[
            { value: '', label: 'All severities' },
            { value: 'critical', label: 'Critical' },
            { value: 'high', label: 'High' },
            { value: 'medium', label: 'Medium' },
            { value: 'low', label: 'Low' },
          ]}
        />
        <Select
          label="Service"
          value={serviceId}
          onChange={(e) => resetFilters(status, severity, e.target.value)}
          options={[
            { value: '', label: 'All services' },
            ...(servicesQuery.data ?? []).map((svc) => ({ value: svc.id, label: svc.name })),
          ]}
        />
      </div>

      {query.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : query.isError ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : 'Failed to load incidents'}
          onRetry={() => void query.refetch()}
        />
      ) : sorted.length === 0 ? (
        <EmptyState
          title="No incidents found"
          description="No incidents match the selected filters."
        />
      ) : (
        <>
          <TableContainer>
            <Table>
              <TableHead>
                <tr>
                  <Th>Incident</Th>
                  <Th>Service</Th>
                  <Th>Severity</Th>
                  <Th>Status</Th>
                  <Th>Duration</Th>
                  <Th>Started</Th>
                </tr>
              </TableHead>
              <tbody>
                {sorted.map((inc) => (
                  <tr key={inc.id} className="hover:bg-surface-elevated/40">
                    <Td>
                      <Link
                        to={`/app/incidents/${inc.code}`}
                        className="font-mono text-xs font-medium text-accent hover:underline"
                      >
                        {inc.code}
                      </Link>
                      <p className="mt-0.5 text-sm text-text">{inc.title}</p>
                    </Td>
                    <Td>
                      {inc.service ? (
                        <Link
                          to={`/app/services/${inc.service.slug}`}
                          className="text-sm text-text hover:text-accent hover:underline"
                        >
                          {inc.service.name}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </Td>
                    <Td>
                      <Badge variant={inc.severity}>{inc.severity}</Badge>
                    </Td>
                    <Td>
                      <Badge variant={inc.status}>{inc.status}</Badge>
                    </Td>
                    <Td className="font-mono text-xs text-muted">
                      {formatDuration(inc.startedAt, inc.resolvedAt)}
                    </Td>
                    <Td className="font-mono text-xs text-muted">
                      {formatTimestamp(inc.startedAt)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableContainer>

          {nextCursor && (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                loading={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
