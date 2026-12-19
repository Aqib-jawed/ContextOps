import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../features/auth/auth-context';
import {
  ServiceDependenciesTab,
  ServiceEscalationTab,
  ServiceIntegrationTab,
  ServiceOverviewTab,
  ServiceTimelineTab,
} from '../features/services/ServiceTabs';
import { hasRequiredRole } from '../lib/roles';
import type { Service } from '../types/api';

type TabId = 'overview' | 'timeline' | 'dependencies' | 'integration' | 'escalation';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'dependencies', label: 'Dependencies' },
  { id: 'integration', label: 'Integration' },
  { id: 'escalation', label: 'Escalation' },
];

export function ServiceDetailPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const isAdmin = user ? hasRequiredRole(user.role, 'admin') : false;
  const [activeTab, setActiveTab] = useState<TabId>('overview');

  const query = useQuery({
    queryKey: queryKeys.service(slug),
    queryFn: async () => (await apiGet<Service>(`/services/${slug}`)).data,
    enabled: slug.length > 0,
  });

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <ErrorState
        message={query.error instanceof Error ? query.error.message : 'Service not found'}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const service = query.data;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link to="/app/services" className="text-xs text-muted hover:text-text">
          ← Back to services
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-text">{service.name}</h1>
          <Badge variant={service.health ?? 'healthy'}>{service.health ?? 'healthy'}</Badge>
          <Badge variant="neutral">Tier {service.tier}</Badge>
        </div>
        <p className="font-mono text-xs text-muted">{service.slug}</p>
      </div>

      <div
        role="tablist"
        aria-label="Service sections"
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={clsx(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              activeTab === tab.id
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-text',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div>
        {activeTab === 'overview' && <ServiceOverviewTab service={service} />}
        {activeTab === 'timeline' && <ServiceTimelineTab serviceId={service.id} />}
        {activeTab === 'dependencies' && (
          <ServiceDependenciesTab service={service} isAdmin={isAdmin} />
        )}
        {activeTab === 'integration' && (
          <ServiceIntegrationTab service={service} isAdmin={isAdmin} />
        )}
        {activeTab === 'escalation' && <ServiceEscalationTab service={service} isAdmin={isAdmin} />}
      </div>
    </div>
  );
}
