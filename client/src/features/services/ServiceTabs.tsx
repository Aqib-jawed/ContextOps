import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet, apiPatch, apiPost, apiPut } from '../../api/client';
import { queryKeys } from '../../api/keys';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Skeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';
import { copyToClipboard, formatTimestamp } from '../../lib/format';
import type {
  CursorMeta,
  EscalationStep,
  Service,
  ServiceImpact,
  ServiceTimelineItem,
} from '../../types/api';
import { SecretOncePanel } from './SecretOncePanel';

export function ServiceOverviewTab({ service }: { service: Service }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Metadata</h2>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Slug</dt>
            <dd className="font-mono text-text">{service.slug}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Owner</dt>
            <dd className="text-text">{service.owner}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Tier</dt>
            <dd className="text-text">Tier {service.tier}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Visibility</dt>
            <dd>{service.isPublic ? 'Public status page' : 'Internal only'}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Secret rotated</dt>
            <dd className="text-text">{formatTimestamp(service.secretRotatedAt)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Repository</dt>
            <dd>
              <a
                href={service.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="text-accent hover:underline"
              >
                Open repo ↗
              </a>
            </dd>
          </div>
        </dl>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">
          Current Health
        </h2>
        <div className="flex items-center gap-3">
          <Badge variant={service.health ?? 'healthy'}>{service.health ?? 'healthy'}</Badge>
          {service.activeIncidentNumber && (
            <Link
              to={`/app/incidents/${service.activeIncidentNumber}`}
              className="text-sm font-medium text-accent hover:underline"
            >
              Active: {service.activeIncidentNumber} →
            </Link>
          )}
        </div>
        <p className="text-sm text-muted">
          {service.description || 'No description provided for this service.'}
        </p>
      </Card>
    </div>
  );
}

const TIMELINE_BADGE: Record<
  ServiceTimelineItem['type'],
  { label: string; variant: 'accent' | 'high' | 'critical' }
> = {
  deployment: { label: 'DEPLOY', variant: 'accent' },
  alert: { label: 'ALERT', variant: 'high' },
  incident: { label: 'INCIDENT', variant: 'critical' },
};

export function ServiceTimelineTab({ serviceId }: { serviceId: string }) {
  const [extraItems, setExtraItems] = useState<ServiceTimelineItem[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);

  const firstPage = useQuery({
    queryKey: queryKeys.serviceTimeline(serviceId),
    queryFn: async () =>
      apiGet<ServiceTimelineItem[], CursorMeta>(`/services/${serviceId}/timeline?limit=5`),
  });

  if (firstPage.isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }

  if (firstPage.isError) {
    return (
      <ErrorState
        message={
          firstPage.error instanceof Error ? firstPage.error.message : 'Failed to load timeline'
        }
        onRetry={() => void firstPage.refetch()}
      />
    );
  }

  const items = [...(firstPage.data?.data ?? []), ...extraItems];
  const nextCursor =
    extraCursor !== undefined ? extraCursor : (firstPage.data?.meta?.nextCursor ?? null);

  const handleLoadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await apiGet<ServiceTimelineItem[], CursorMeta>(
        `/services/${serviceId}/timeline?limit=5&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setExtraItems((prev) => [...prev, ...res.data]);
      setExtraCursor(res.meta?.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  };

  if (items.length === 0) {
    return (
      <EmptyState
        title="No timeline events yet"
        description="Deployments, alerts, and incident updates for this service will appear here."
      />
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const badge = TIMELINE_BADGE[item.type];
        return (
          <Card
            key={`${item.type}-${item.refId}`}
            className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={badge.variant}>{badge.label}</Badge>
                {item.severity && <Badge variant={item.severity}>{item.severity}</Badge>}
                <span className="text-sm font-medium text-text">{item.title}</span>
              </div>
              <p className="text-xs text-muted">{item.detail}</p>
            </div>
            <span className="shrink-0 font-mono text-xs text-muted">
              {formatTimestamp(item.at)}
            </span>
          </Card>
        );
      })}

      {nextCursor && (
        <div className="flex justify-center pt-2">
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
    </div>
  );
}

export function ServiceDependenciesTab({
  service,
  isAdmin,
}: {
  service: Service;
  isAdmin: boolean;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [selected, setSelected] = useState<string[]>(service.dependsOn);
  const [error, setError] = useState<string | null>(null);

  const impactQuery = useQuery({
    queryKey: queryKeys.serviceImpact(service.id),
    queryFn: async () => (await apiGet<ServiceImpact>(`/services/${service.id}/impact`)).data,
  });

  const allServicesQuery = useQuery({
    queryKey: queryKeys.services({}),
    queryFn: async () => (await apiGet<Service[]>('/services?limit=100')).data,
    enabled: isAdmin,
  });

  const saveDeps = useMutation({
    mutationFn: async () => apiPatch<Service>(`/services/${service.id}`, { dependsOn: selected }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.service(service.slug) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.serviceImpact(service.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.graph });
      pushToast('Dependencies updated', 'success');
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Failed to update dependencies';
      setError(msg);
      pushToast(msg, 'error');
    },
  });

  if (impactQuery.isLoading) {
    return <Skeleton className="h-36 w-full" />;
  }
  if (impactQuery.isError) {
    return (
      <ErrorState
        message="Failed to load dependency impact"
        onRetry={() => void impactQuery.refetch()}
      />
    );
  }

  const impact = impactQuery.data;
  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2">
          <h2 className="text-sm font-semibold text-text">Upstream dependencies</h2>
          {impact && impact.upstream.length > 0 ? (
            <ul className="space-y-1.5 text-sm">
              {impact.upstream.map((node) => (
                <li key={node.id} className="flex items-center justify-between gap-2">
                  <Link to={`/app/services/${node.slug}`} className="text-accent hover:underline">
                    {node.name}
                  </Link>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted">{node.hops} hop</span>
                    <Badge variant={node.health}>{node.health}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No upstream dependencies.</p>
          )}
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-text">Downstream dependents</h2>
            <Badge variant={(impact?.downstreamAtRisk ?? 0) > 0 ? 'degraded' : 'healthy'}>
              {impact?.downstreamAtRisk ?? 0} at risk
            </Badge>
          </div>
          {impact && impact.downstream.length > 0 ? (
            <ul className="space-y-1.5 text-sm">
              {impact.downstream.map((node) => (
                <li key={node.id} className="flex items-center justify-between gap-2">
                  <Link to={`/app/services/${node.slug}`} className="text-accent hover:underline">
                    {node.name}
                  </Link>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted">{node.hops} hop</span>
                    <Badge variant={node.health}>{node.health}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No downstream dependents.</p>
          )}
        </Card>
      </div>

      {isAdmin && (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-text">Edit upstream dependencies (admin)</h2>
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-sm text-rose-300"
            >
              {error}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            {(allServicesQuery.data ?? [])
              .filter((item) => item.id !== service.id)
              .map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2 rounded-lg border border-border bg-canvas px-3 py-2 text-xs text-text"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(item.id)}
                    onChange={() => toggle(item.id)}
                    className="h-3.5 w-3.5 accent-sky-500"
                  />
                  <span>{item.slug}</span>
                </label>
              ))}
          </div>
          <Button size="sm" loading={saveDeps.isPending} onClick={() => saveDeps.mutate()}>
            Save dependencies
          </Button>
        </Card>
      )}
    </div>
  );
}

export function ServiceIntegrationTab({
  service,
  isAdmin,
}: {
  service: Service;
  isAdmin: boolean;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [rotatedSecret, setRotatedSecret] = useState<string | null>(null);

  const origin = window.location.origin;
  const deployUrl = `${origin}/api/v1/webhooks/${service.slug}/deployments`;
  const alertUrl = `${origin}/api/v1/webhooks/${service.slug}/alerts`;
  const cliCommand = `npm run webhook:send -- --url ${origin} --slug ${service.slug} --secret <whsec_...> --kind deployment`;

  const rotateMutation = useMutation({
    mutationFn: async () =>
      (await apiPost<{ webhookSecret: string }>(`/services/${service.id}/rotate-secret`)).data,
    onSuccess: (data) => {
      setConfirmOpen(false);
      setRotatedSecret(data.webhookSecret);
      void queryClient.invalidateQueries({ queryKey: queryKeys.service(service.slug) });
      pushToast('Webhook secret rotated', 'success');
    },
    onError: (err: unknown) => {
      pushToast(err instanceof Error ? err.message : 'Failed to rotate secret', 'error');
    },
  });

  return (
    <div className="space-y-4">
      <Card className="space-y-3 text-sm">
        <h2 className="font-semibold text-text">Signed webhook endpoints</h2>
        <div className="space-y-2 font-mono text-xs">
          <div className="rounded-lg border border-border bg-canvas p-2.5 text-sky-300">
            POST {deployUrl}
          </div>
          <div className="rounded-lg border border-border bg-canvas p-2.5 text-sky-300">
            POST {alertUrl}
          </div>
        </div>
        <p className="text-xs text-muted">
          Required headers: <code>X-ContextOps-Timestamp</code> (unix seconds) and{' '}
          <code>X-ContextOps-Signature: v1=&lt;hmac-sha256-hex&gt;</code> over{' '}
          <code>timestamp.rawBody</code>.
        </p>

        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-canvas p-2.5">
          <code className="overflow-x-auto font-mono text-xs text-slate-200">{cliCommand}</code>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void copyToClipboard(cliCommand);
              pushToast('Copied CLI command', 'success');
            }}
          >
            Copy
          </Button>
        </div>

        <pre className="overflow-x-auto rounded-lg border border-border bg-canvas p-3 text-xs text-slate-300">
          {JSON.stringify(
            {
              eventId: 'ci-deploy-123',
              env: 'production',
              version: '1.2.3',
              commitSha: 'abc1234',
              author: 'your-name',
              status: 'success',
              deployedAt: new Date().toISOString(),
            },
            null,
            2,
          )}
        </pre>

        {isAdmin && (
          <div className="pt-2">
            <Button variant="danger" size="sm" onClick={() => setConfirmOpen(true)}>
              Rotate secret
            </Button>
          </div>
        )}
      </Card>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Rotate webhook secret?"
        description="The existing secret will stop working immediately."
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={rotateMutation.isPending}
            onClick={() => rotateMutation.mutate()}
          >
            Confirm rotation
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={rotatedSecret !== null}
        onClose={() => setRotatedSecret(null)}
        title="New webhook secret"
      >
        {rotatedSecret && (
          <SecretOncePanel secret={rotatedSecret} onDone={() => setRotatedSecret(null)} />
        )}
      </Dialog>
    </div>
  );
}

export function ServiceEscalationTab({ service, isAdmin }: { service: Service; isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [steps, setSteps] = useState<EscalationStep[]>(service.escalationPolicy.steps);
  const [error, setError] = useState<string | null>(null);

  const savePolicy = useMutation({
    mutationFn: async () => apiPut<Service>(`/services/${service.id}/escalation-policy`, { steps }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.service(service.slug) });
      pushToast('Escalation policy updated', 'success');
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : 'Failed to save escalation policy');
    },
  });

  const updateStep = (index: number, patch: Partial<EscalationStep>) => {
    setSteps((prev) => prev.map((step, i) => (i === index ? { ...step, ...patch } : step)));
  };

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-text">Escalation policy</h2>
        <p className="text-xs text-muted">
          Unacknowledged open incidents escalate through these steps (simulated notifications).
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-sm text-rose-300"
        >
          {error}
        </div>
      )}

      <div className="space-y-3">
        {steps.map((step, index) => (
          <div
            key={index}
            className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-canvas p-3"
          >
            <div className="w-36">
              <Input
                label="After (min)"
                type="number"
                min={1}
                max={1440}
                disabled={!isAdmin}
                value={String(step.afterMinutes)}
                onChange={(e) => updateStep(index, { afterMinutes: Number(e.target.value) })}
              />
            </div>
            <div className="w-40">
              <Select
                label="Notify role"
                disabled={!isAdmin}
                value={step.notifyRole}
                onChange={(e) =>
                  updateStep(index, { notifyRole: e.target.value as 'member' | 'admin' })
                }
                options={[
                  { value: 'member', label: 'member' },
                  { value: 'admin', label: 'admin' },
                ]}
              />
            </div>
            {isAdmin && steps.length > 1 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSteps((prev) => prev.filter((_, i) => i !== index))}
              >
                Remove
              </Button>
            )}
          </div>
        ))}
      </div>

      {isAdmin && (
        <div className="flex flex-wrap gap-2">
          {steps.length < 5 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const last = steps[steps.length - 1]?.afterMinutes ?? 5;
                setSteps((prev) => [...prev, { afterMinutes: last + 10, notifyRole: 'admin' }]);
              }}
            >
              Add step
            </Button>
          )}
          <Button size="sm" loading={savePolicy.isPending} onClick={() => savePolicy.mutate()}>
            Save policy
          </Button>
        </div>
      )}
    </Card>
  );
}
