import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Skeleton } from '../components/ui/Skeleton';
import { Table, TableContainer, TableHead, Td, Th } from '../components/ui/Table';
import { useAuth } from '../features/auth/auth-context';
import { CreateServiceDialog } from '../features/services/CreateServiceDialog';
import { hasRequiredRole } from '../lib/roles';
import type { CursorMeta, Service } from '../types/api';

export function ServicesPage() {
  const { user } = useAuth();
  const isAdmin = user ? hasRequiredRole(user.role, 'admin') : false;

  const [search, setSearch] = useState('');
  const [tier, setTier] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [extraItems, setExtraItems] = useState<Service[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);

  const buildQueryString = (cursor?: string | null) => {
    const params = new URLSearchParams({ limit: '20' });
    if (search.trim()) params.set('q', search.trim());
    if (tier) params.set('tier', tier);
    if (cursor) params.set('cursor', cursor);
    return params.toString();
  };

  const query = useQuery({
    queryKey: queryKeys.services({ q: search.trim(), tier: tier ? Number(tier) : undefined }),
    queryFn: async () => apiGet<Service[], CursorMeta>(`/services?${buildQueryString()}`),
  });

  const allServicesQuery = useQuery({
    queryKey: queryKeys.services({}),
    queryFn: async () => (await apiGet<Service[]>('/services?limit=100')).data,
    enabled: createOpen,
  });

  const items = [...(query.data?.data ?? []), ...extraItems];
  const nextCursor =
    extraCursor !== undefined ? extraCursor : (query.data?.meta?.nextCursor ?? null);

  const handleFilterChange = (nextSearch: string, nextTier: string) => {
    setSearch(nextSearch);
    setTier(nextTier);
    setExtraItems([]);
    setExtraCursor(undefined);
  };

  const handleLoadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await apiGet<Service[], CursorMeta>(`/services?${buildQueryString(nextCursor)}`);
      setExtraItems((prev) => [...prev, ...res.data]);
      setExtraCursor(res.meta?.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-text">Services</h1>
          <p className="mt-1 text-sm text-muted">
            Service catalog with live health derived from active incidents.
          </p>
        </div>
        {isAdmin && <Button onClick={() => setCreateOpen(true)}>New service</Button>}
      </div>

      <div className="grid gap-3 sm:max-w-lg sm:grid-cols-2">
        <Input
          label="Search"
          placeholder="Filter by name…"
          value={search}
          onChange={(e) => handleFilterChange(e.target.value, tier)}
        />
        <Select
          label="Tier"
          value={tier}
          onChange={(e) => handleFilterChange(search, e.target.value)}
          options={[
            { value: '', label: 'All tiers' },
            { value: '1', label: 'Tier 1' },
            { value: '2', label: 'Tier 2' },
            { value: '3', label: 'Tier 3' },
          ]}
        />
      </div>

      {query.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : query.isError ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : 'Failed to load services'}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No matching services"
          description="Try clearing filters or create a new service."
        />
      ) : (
        <>
          <TableContainer>
            <Table>
              <TableHead>
                <tr>
                  <Th>Service</Th>
                  <Th>Health</Th>
                  <Th>Tier</Th>
                  <Th>Owner</Th>
                  <Th>Active incident</Th>
                </tr>
              </TableHead>
              <tbody>
                {items.map((svc) => (
                  <tr key={svc.id} className="hover:bg-surface-elevated/40">
                    <Td>
                      <Link
                        to={`/app/services/${svc.slug}`}
                        className="font-medium text-accent hover:underline"
                      >
                        {svc.name}
                      </Link>
                      <p className="font-mono text-xs text-muted">{svc.slug}</p>
                    </Td>
                    <Td>
                      <Badge variant={svc.health ?? 'healthy'}>{svc.health ?? 'healthy'}</Badge>
                    </Td>
                    <Td>Tier {svc.tier}</Td>
                    <Td className="text-muted">{svc.owner}</Td>
                    <Td>
                      {svc.activeIncidentNumber ? (
                        <Link
                          to={`/app/incidents/${svc.activeIncidentNumber}`}
                          className="font-mono text-xs text-rose-300 hover:underline"
                        >
                          {svc.activeIncidentNumber}
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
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

      {isAdmin && (
        <CreateServiceDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          allServices={allServicesQuery.data ?? items}
        />
      )}
    </div>
  );
}
