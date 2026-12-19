import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { Skeleton } from '../components/ui/Skeleton';
import type { User } from '../types/api';

export function DashboardPage() {
  const meQuery = useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => (await apiGet<User>('/auth/me')).data,
  });

  if (meQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-28 w-full max-w-lg" />
      </div>
    );
  }

  if (meQuery.isError) {
    return (
      <ErrorState
        message={meQuery.error instanceof Error ? meQuery.error.message : 'Failed to load profile'}
        onRetry={() => void meQuery.refetch()}
      />
    );
  }

  const user = meQuery.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-text">Dashboard</h1>
        <p className="mt-1 text-sm text-muted">
          Authenticated console shell ready (Phase 12 adds live metrics and operational views).
        </p>
      </div>

      {user && (
        <Card className="max-w-lg">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted">Signed in as</p>
              <p className="mt-1 text-lg font-medium text-text">{user.name}</p>
              <p className="text-sm text-muted">{user.email}</p>
            </div>
            <Badge variant={user.role}>{user.role}</Badge>
          </div>
        </Card>
      )}
    </div>
  );
}
