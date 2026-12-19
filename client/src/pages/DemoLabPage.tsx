import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiGet, apiPost } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../features/auth/auth-context';
import { usePageTitle } from '../hooks/use-page-title';
import { formatTimestamp, shortSha } from '../lib/format';
import { hasRequiredRole } from '../lib/roles';
import type { Incident, Severity } from '../types/api';

interface DemoResultBase {
  signed: false;
  note: string;
}

interface AlertStormResult extends DemoResultBase {
  serviceSlug: string;
  sentEvents: number;
  deduplicatedCount: number;
  incident: Incident | null;
}

interface FullCascadeResult extends DemoResultBase {
  storm: {
    serviceSlug: string;
    sentEvents: number;
    deduplicatedCount: number;
  };
  incident: Incident | null;
}

interface ResolveAllResult extends DemoResultBase {
  resolvedCount: number;
}

export function DemoLabPage() {
  usePageTitle('Demo Lab');
  const { user } = useAuth();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const demoEnabled = (import.meta.env.VITE_DEMO_MODE ?? 'true') !== 'false';
  const canRunScenarios = Boolean(user && hasRequiredRole(user.role, 'member'));
  const canReset = Boolean(user && hasRequiredRole(user.role, 'admin'));

  const [serviceSlug, setServiceSlug] = useState('checkout-api');
  const [stormCount, setStormCount] = useState('25');
  const [stormSeverity, setStormSeverity] = useState<Severity>('high');
  const [lastIncidentCode, setLastIncidentCode] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const liveIncidentQuery = useQuery({
    queryKey: queryKeys.incident(lastIncidentCode ?? ''),
    queryFn: () => apiGet<Incident>(`/incidents/${lastIncidentCode}`),
    enabled: Boolean(demoEnabled && lastIncidentCode),
    refetchInterval: 5000,
  });

  const invalidateConsole = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    void queryClient.invalidateQueries({ queryKey: queryKeys.incidents() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.services() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.publicStatus });
  };

  const fullCascadeMutation = useMutation({
    mutationFn: () => apiPost<FullCascadeResult>('/demo/scenarios/full-cascade', {}),
    onSuccess: (res) => {
      const code = res.data.incident?.code ?? null;
      setLastIncidentCode(code);
      setLastSummary(
        `Full cascade sent ${res.data.storm.sentEvents} alerts on ${res.data.storm.serviceSlug} (deduped count: ${res.data.storm.deduplicatedCount}).`,
      );
      pushToast('Full cascade scenario completed.', 'success');
      invalidateConsole();
    },
    onError: (err) => {
      const message = err instanceof ApiError ? err.message : 'Failed to run full cascade.';
      pushToast(message, 'error');
    },
  });

  const badDeployMutation = useMutation({
    mutationFn: () => apiPost<DemoResultBase>('/demo/scenarios/bad-deploy', {}),
    onSuccess: () => {
      setLastSummary('Production deploy recorded on payments-api.');
      pushToast('Bad deploy created on payments-api.', 'success');
      invalidateConsole();
    },
    onError: (err) => {
      const message = err instanceof ApiError ? err.message : 'Failed to run bad deploy.';
      pushToast(message, 'error');
    },
  });

  const alertStormMutation = useMutation({
    mutationFn: () => {
      const parsed = Math.max(1, Math.min(100, Number.parseInt(stormCount, 10) || 25));
      return apiPost<AlertStormResult>('/demo/scenarios/alert-storm', {
        serviceSlug: serviceSlug.trim() || 'checkout-api',
        count: parsed,
        severity: stormSeverity,
      });
    },
    onSuccess: (res) => {
      const code = res.data.incident?.code ?? null;
      setLastIncidentCode(code);
      setLastSummary(
        `Sent ${res.data.sentEvents} alerts to ${res.data.serviceSlug}; collapsed to count ${res.data.deduplicatedCount}.`,
      );
      pushToast('Alert storm scenario completed.', 'success');
      invalidateConsole();
    },
    onError: (err) => {
      const message = err instanceof ApiError ? err.message : 'Failed to run alert storm.';
      pushToast(message, 'error');
    },
  });

  const resolveAllMutation = useMutation({
    mutationFn: () => apiPost<ResolveAllResult>('/demo/scenarios/resolve-all', {}),
    onSuccess: (res) => {
      setLastSummary(`Resolved ${res.data.resolvedCount} active incident(s).`);
      pushToast(`Resolved ${res.data.resolvedCount} active incident(s).`, 'success');
      invalidateConsole();
    },
    onError: (err) => {
      const message = err instanceof ApiError ? err.message : 'Failed to resolve incidents.';
      pushToast(message, 'error');
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => apiPost<DemoResultBase>('/demo/reset', {}),
    onSuccess: () => {
      setResetConfirmOpen(false);
      setLastIncidentCode(null);
      setLastSummary('Database reset to the initial seeded state.');
      pushToast('Demo database reset complete.', 'success');
      invalidateConsole();
    },
    onError: (err) => {
      const message = err instanceof ApiError ? err.message : 'Failed to reset demo data.';
      pushToast(message, 'error');
    },
  });

  if (!demoEnabled) {
    return (
      <Card className="max-w-xl space-y-2">
        <h1 className="text-xl font-semibold text-text">Demo Lab Unavailable</h1>
        <p className="text-sm text-muted">
          Demo Lab is disabled in this environment (<code>VITE_DEMO_MODE=false</code>).
        </p>
      </Card>
    );
  }

  const liveIncident = liveIncidentQuery.data?.data ?? null;
  const topSuspect = liveIncident?.suspectedChanges[0] ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text">Demo Lab</h1>
        <p className="mt-1 text-sm text-muted">
          Trigger realistic end-to-end scenarios in seconds to watch alert deduplication, single
          active incident creation, and suspect ranking.
        </p>
      </div>

      <div
        role="note"
        className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
      >
        <strong className="font-semibold">Note:</strong> Demo Lab bypasses HMAC; real ingestion is
        signed via <code>X-ContextOps-Signature</code>.
      </div>

      {!canRunScenarios ? (
        <Card className="text-sm text-muted">
          Your role is <strong>{user?.role}</strong>. Member or admin role is required to run Demo
          Lab scenarios.
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-text">Full Cascade (Recommended)</h2>
              <Badge variant="accent">End-to-end</Badge>
            </div>
            <p className="text-sm text-muted">
              Deploys a bad change to <code>payments-api</code> 4 minutes ago, then fires 25 high
              alerts on <code>checkout-api</code> (downstream caller).
            </p>
            <Button
              disabled={!canRunScenarios}
              loading={fullCascadeMutation.isPending}
              onClick={() => fullCascadeMutation.mutate()}
            >
              Run Full Cascade
            </Button>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-base font-semibold text-text">Bad Deploy</h2>
            <p className="text-sm text-muted">
              Ingests a single production deployment on <code>payments-api</code>.
            </p>
            <Button
              variant="secondary"
              disabled={!canRunScenarios}
              loading={badDeployMutation.isPending}
              onClick={() => badDeployMutation.mutate()}
            >
              Trigger Bad Deploy
            </Button>
          </Card>

          <Card className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-text">Alert Storm</h2>
              <p className="text-sm text-muted">
                Sends repeated alerts with varying millisecond numbers to demonstrate fingerprint
                deduplication.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Service slug"
                value={serviceSlug}
                onChange={(e) => setServiceSlug(e.target.value)}
                disabled={!canRunScenarios}
              />
              <Input
                label="Alert count (1-100)"
                type="number"
                min={1}
                max={100}
                value={stormCount}
                onChange={(e) => setStormCount(e.target.value)}
                disabled={!canRunScenarios}
              />
              <Select
                label="Severity"
                value={stormSeverity}
                onChange={(e) => setStormSeverity(e.target.value as Severity)}
                disabled={!canRunScenarios}
                options={[
                  { value: 'low', label: 'low' },
                  { value: 'medium', label: 'medium' },
                  { value: 'high', label: 'high' },
                  { value: 'critical', label: 'critical' },
                ]}
              />
            </div>

            <Button
              variant="secondary"
              disabled={!canRunScenarios}
              loading={alertStormMutation.isPending}
              onClick={() => alertStormMutation.mutate()}
            >
              Fire Alert Storm
            </Button>
          </Card>

          <Card className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              disabled={!canRunScenarios}
              loading={resolveAllMutation.isPending}
              onClick={() => resolveAllMutation.mutate()}
            >
              Resolve All Active Incidents
            </Button>
            {canReset ? (
              <Button variant="danger" onClick={() => setResetConfirmOpen(true)}>
                Reset Demo Data
              </Button>
            ) : null}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-base font-semibold text-text">What to look for</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
              <li>
                <strong className="text-text">Dedupe count:</strong> 25 noisy alerts collapse into a
                single alert row with count <code>25</code>.
              </li>
              <li>
                <strong className="text-text">One incident:</strong> partial unique index ensures
                only one active incident opens per service.
              </li>
              <li>
                <strong className="text-text">Suspect #1:</strong> the upstream{' '}
                <code>payments-api</code> deploy ranks first with human-readable reasons.
              </li>
            </ul>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-text">Live Result</h2>
              {lastIncidentCode ? <Badge variant="accent">Polling 5s</Badge> : null}
            </div>

            {lastSummary ? <p className="text-sm text-slate-200">{lastSummary}</p> : null}

            {!lastIncidentCode ? (
              <p className="text-sm text-muted">
                Run <strong>Full Cascade</strong> or <strong>Alert Storm</strong> to inspect the
                resulting incident and top suspect here.
              </p>
            ) : liveIncident ? (
              <div className="space-y-3 border-t border-border pt-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    to={`/app/incidents/${liveIncident.code}`}
                    className="font-mono text-sm font-semibold text-sky-400 hover:underline"
                  >
                    {liveIncident.code}
                  </Link>
                  <div className="flex items-center gap-2">
                    <Badge variant={liveIncident.severity}>{liveIncident.severity}</Badge>
                    <Badge variant={liveIncident.status}>{liveIncident.status}</Badge>
                  </div>
                </div>
                <p className="text-xs text-muted">{liveIncident.title}</p>

                {topSuspect ? (
                  <div className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/10 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                        Suspect #1
                      </span>
                      <span className="font-mono text-xs text-sky-200">
                        Score {(topSuspect.score * 100).toFixed(1)}%
                      </span>
                    </div>
                    <p className="text-xs font-medium text-text">
                      {topSuspect.service?.name ?? topSuspect.serviceId}{' '}
                      {topSuspect.deployment ? (
                        <span className="font-mono text-muted">
                          v{topSuspect.deployment.version} (
                          {shortSha(topSuspect.deployment.commitSha)})
                        </span>
                      ) : null}
                    </p>
                    {topSuspect.deployment ? (
                      <p className="text-xs text-muted">
                        Deployed {formatTimestamp(topSuspect.deployment.deployedAt)} by{' '}
                        {topSuspect.deployment.author}
                      </p>
                    ) : null}
                    <ul className="list-disc space-y-1 pl-4 text-xs text-slate-200">
                      {topSuspect.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs text-muted">No suspected changes ranked yet.</p>
                )}

                <Link
                  to={`/app/incidents/${liveIncident.code}`}
                  className="inline-flex text-xs font-medium text-sky-400 hover:underline"
                >
                  Open full incident detail →
                </Link>
              </div>
            ) : (
              <p className="text-sm text-muted">Loading incident {lastIncidentCode}…</p>
            )}
          </Card>
        </div>
      </div>

      <Dialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Reset Demo Data"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            This will wipe ContextOps collections and re-seed the initial demo dataset (services,
            deployments, and 3 resolved incidents). Continue?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResetConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={resetMutation.isPending}
              onClick={() => resetMutation.mutate()}
            >
              Confirm Reset
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
