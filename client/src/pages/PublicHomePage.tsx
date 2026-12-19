import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { Skeleton } from '../components/ui/Skeleton';
import { usePageTitle } from '../hooks/use-page-title';
import type { EcosystemData, VerifiedOffering } from '../types/api';

function featureLinkFor(offering: VerifiedOffering): string {
  const text = `${offering.name} ${offering.contextOpsFeature ?? ''}`.toLowerCase();
  if (text.includes('graph') || text.includes('codezero')) return '/app/graph';
  if (text.includes('status') && !text.includes('timeline')) return '/status';
  return '/app/incidents';
}

function OfferingCard({ offering }: { offering: VerifiedOffering }) {
  const deepLink = offering.contextOpsFeature ? featureLinkFor(offering) : null;

  return (
    <Card className="flex h-full flex-col justify-between gap-4">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-semibold text-text">{offering.name}</h3>
          <Badge variant={offering.kind === 'service' ? 'neutral' : 'accent'}>
            {offering.kind}
          </Badge>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted">{offering.description}</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <a
          href={offering.officialUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-sky-400 underline-offset-4 transition-colors hover:text-sky-300 hover:underline"
        >
          Official page ↗
        </a>
        {offering.contextOpsFeature && deepLink ? (
          <Link
            to={deepLink}
            className="inline-flex items-center rounded-md border border-sky-500/35 bg-sky-500/10 px-2 py-1 text-xs font-medium text-sky-300 transition-colors hover:bg-sky-500/20"
            title={`ContextOps equivalent: ${offering.contextOpsFeature}`}
          >
            {offering.contextOpsFeature} →
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

function HowItWorksDiagram() {
  const steps = [
    {
      x: 10,
      label: 'Deploy event',
      sub: 'HMAC-signed webhook',
      fill: '#0f172a',
      stroke: '#38bdf8',
    },
    { x: 210, label: 'Alert', sub: 'Fingerprinted & deduped', fill: '#0f172a', stroke: '#f59e0b' },
    { x: 410, label: 'Incident', sub: '1 active per service', fill: '#0f172a', stroke: '#fb7185' },
    {
      x: 610,
      label: 'Ranked suspects',
      sub: 'Time × graph heuristic',
      fill: '#0f172a',
      stroke: '#34d399',
    },
  ];

  return (
    <section aria-labelledby="how-it-works-heading" className="space-y-4">
      <div>
        <h2 id="how-it-works-heading" className="text-xl font-semibold text-text">
          How ContextOps works
        </h2>
        <p className="mt-1 text-sm text-muted">
          Signals flow into a single service timeline so responders immediately see recent
          production changes ranked by time proximity and dependency hops.
        </p>
      </div>

      <Card className="overflow-x-auto p-4 sm:p-6">
        <svg
          viewBox="0 0 790 116"
          className="h-auto w-full min-w-[640px]"
          role="img"
          aria-label="ContextOps pipeline diagram: deploy event flows to alert, alert flows to incident, and incident flows to ranked suspects."
        >
          <defs>
            <marker
              id="pipeline-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
            </marker>
          </defs>

          {steps.map((step, index) => (
            <g key={step.label}>
              <rect
                x={step.x}
                y={18}
                width={170}
                height={80}
                rx={12}
                fill={step.fill}
                stroke={step.stroke}
                strokeWidth={1.5}
              />
              <text
                x={step.x + 85}
                y={52}
                textAnchor="middle"
                fill="#f1f5f9"
                fontSize={14}
                fontWeight={600}
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {step.label}
              </text>
              <text
                x={step.x + 85}
                y={74}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize={11.5}
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {step.sub}
              </text>
              {index < steps.length - 1 ? (
                <line
                  x1={step.x + 172}
                  y1={58}
                  x2={step.x + 196}
                  y2={58}
                  stroke="#64748b"
                  strokeWidth={2}
                  markerEnd="url(#pipeline-arrow)"
                />
              ) : null}
            </g>
          ))}
        </svg>
      </Card>
    </section>
  );
}

export function PublicHomePage() {
  usePageTitle('Ecosystem Portal');
  const [activeStage, setActiveStage] = useState<string>('all');

  const query = useQuery({
    queryKey: queryKeys.ecosystem,
    queryFn: () => apiGet<EcosystemData>('/ecosystem'),
  });

  const data = query.data?.data;

  const visibleGroups =
    data?.byStage.filter((group) =>
      activeStage === 'all' ? group.items.length > 0 : group.stage === activeStage,
    ) ?? [];

  return (
    <div className="space-y-12">
      <div
        role="note"
        className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
      >
        <strong className="font-semibold">Unofficial candidate project</strong>, not affiliated with
        Frigga Cloud. Built as a practical challenge submission using only verified public
        descriptions.
      </div>

      <section className="space-y-5">
        <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
          Connected engineering context
        </p>
        <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-text sm:text-4xl">
          When production breaks, see which deploy most likely caused it.
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted">
          ContextOps connects service dependencies, signed deploy events, deduplicated alerts, and
          incidents so every incident automatically surfaces explainable suspect changes.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link
            to="/login"
            className="inline-flex items-center rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            Open the Demo
          </Link>
          <Link
            to="/status"
            className="inline-flex items-center rounded-lg border border-border bg-surface-elevated px-4 py-2.5 text-sm font-medium text-text transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            View status page
          </Link>
        </div>
      </section>

      <HowItWorksDiagram />

      <section aria-labelledby="ecosystem-heading" className="space-y-6">
        <div className="space-y-2">
          <h2 id="ecosystem-heading" className="text-xl font-semibold text-text">
            Frigga ecosystem by lifecycle stage
          </h2>
          <p className="text-sm text-muted">
            Select a stage to filter the verified offerings and see the ContextOps capability that
            demonstrates the same idea.
          </p>
        </div>

        {query.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-36 w-full" />
            <Skeleton className="h-36 w-full" />
            <Skeleton className="h-36 w-full" />
          </div>
        ) : query.isError ? (
          <ErrorState
            message="Failed to load ecosystem catalog."
            onRetry={() => void query.refetch()}
          />
        ) : data ? (
          <div className="space-y-8">
            <div
              role="group"
              aria-label="Lifecycle stage filter"
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                aria-pressed={activeStage === 'all'}
                onClick={() => setActiveStage('all')}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  activeStage === 'all'
                    ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                    : 'border-border bg-surface text-muted hover:text-text'
                }`}
              >
                All stages
              </button>
              {data.stages.map((stage, idx) => (
                <button
                  key={stage}
                  type="button"
                  aria-pressed={activeStage === stage}
                  onClick={() => setActiveStage(stage)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    activeStage === stage
                      ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                      : 'border-border bg-surface text-muted hover:text-text'
                  }`}
                >
                  <span className="text-[11px] opacity-70">{idx + 1}.</span>
                  <span>{stage}</span>
                </button>
              ))}
            </div>

            {visibleGroups.length === 0 ? (
              <Card className="text-sm text-muted">
                No verified offering is mapped specifically to the <strong>{activeStage}</strong>{' '}
                stage yet.
              </Card>
            ) : (
              <div className="space-y-6">
                {visibleGroups.map((group) => (
                  <div key={group.stage} className="space-y-3">
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">
                      {group.stage}
                    </h3>
                    {group.items.length === 0 ? (
                      <p className="text-sm text-muted">No verified offerings listed.</p>
                    ) : (
                      <div className="grid gap-4 md:grid-cols-2">
                        {group.items.map((item) => (
                          <OfferingCard key={`${group.stage}-${item.name}`} offering={item} />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {data.crossCutting.length > 0 ? (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">
                  Cross-cutting context & services
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {data.crossCutting.map((item) => (
                    <OfferingCard key={`cross-${item.name}`} offering={item} />
                  ))}
                </div>
              </div>
            ) : null}

            {data.moreFromFrigga.length > 0 ? (
              <section
                aria-labelledby="more-from-frigga-heading"
                className="space-y-3 border-t border-border pt-6"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3
                    id="more-from-frigga-heading"
                    className="text-sm font-semibold uppercase tracking-wider text-muted"
                  >
                    More from Frigga
                  </h3>
                  <span className="text-xs text-muted">
                    Links only — descriptions omitted until verified from product pages.
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {data.moreFromFrigga.map((item) => (
                    <a
                      key={item.name}
                      href={item.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium text-text transition-colors hover:border-sky-500/50 hover:text-sky-300"
                    >
                      <span>{item.name}</span>
                      <span className="text-xs text-muted" aria-hidden="true">
                        ↗
                      </span>
                    </a>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
