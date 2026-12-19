import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiGet, apiPatch } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Select } from '../components/ui/Select';
import { Skeleton } from '../components/ui/Skeleton';
import { Table, TableContainer, TableHead, Td, Th } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import { formatTimestamp } from '../lib/format';
import type { CursorMeta, Role, User } from '../types/api';

export function UsersPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [extraItems, setExtraItems] = useState<User[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pendingChange, setPendingChange] = useState<{ user: User; role: Role } | null>(null);

  const query = useQuery({
    queryKey: queryKeys.users({ limit: 20 }),
    queryFn: async () => apiGet<User[], CursorMeta>('/users?limit=20'),
  });

  const roleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: Role }) =>
      apiPatch<User>(`/users/${userId}/role`, { role }),
    onSuccess: (res) => {
      setPendingChange(null);
      setExtraItems([]);
      setExtraCursor(undefined);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      pushToast(`Updated ${res.data.email} to ${res.data.role}`, 'success');
    },
    onError: (err: unknown) => {
      setPendingChange(null);
      pushToast(err instanceof Error ? err.message : 'Failed to update role', 'error');
    },
  });

  const items = [...(query.data?.data ?? []), ...extraItems];
  const nextCursor =
    extraCursor !== undefined ? extraCursor : (query.data?.meta?.nextCursor ?? null);

  const handleLoadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await apiGet<User[], CursorMeta>(
        `/users?limit=20&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setExtraItems((prev) => [...prev, ...res.data]);
      setExtraCursor(res.meta?.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-text">Users</h1>
        <p className="mt-1 text-sm text-muted">
          Manage console access roles (changes take effect immediately on the next request).
        </p>
      </div>

      {query.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : query.isError ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : 'Failed to load users'}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState title="No users found" description="Registered users will appear here." />
      ) : (
        <>
          <TableContainer>
            <Table>
              <TableHead>
                <tr>
                  <Th>User</Th>
                  <Th>Role</Th>
                  <Th>Last login</Th>
                  <Th>Change role</Th>
                </tr>
              </TableHead>
              <tbody>
                {items.map((u) => (
                  <tr key={u.id}>
                    <Td>
                      <p className="font-medium text-text">{u.name}</p>
                      <p className="text-xs text-muted">{u.email}</p>
                    </Td>
                    <Td>
                      <Badge variant={u.role}>{u.role}</Badge>
                    </Td>
                    <Td className="font-mono text-xs text-muted">
                      {formatTimestamp(u.lastLoginAt)}
                    </Td>
                    <Td>
                      <div className="w-36">
                        <Select
                          label={`Role for ${u.name}`}
                          className="py-1 text-xs"
                          value={u.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as Role;
                            if (nextRole !== u.role) {
                              setPendingChange({ user: u, role: nextRole });
                            }
                          }}
                          options={[
                            { value: 'viewer', label: 'viewer' },
                            { value: 'member', label: 'member' },
                            { value: 'admin', label: 'admin' },
                          ]}
                        />
                      </div>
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

      <Dialog
        open={pendingChange !== null}
        onClose={() => setPendingChange(null)}
        title="Confirm role change"
        description={
          pendingChange
            ? `Change ${pendingChange.user.email} from ${pendingChange.user.role} to ${pendingChange.role}?`
            : undefined
        }
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPendingChange(null)}>
            Cancel
          </Button>
          <Button
            loading={roleMutation.isPending}
            onClick={() => {
              if (pendingChange) {
                roleMutation.mutate({ userId: pendingChange.user.id, role: pendingChange.role });
              }
            }}
          >
            Confirm
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
