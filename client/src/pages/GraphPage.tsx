import { useQuery } from '@tanstack/react-query';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet } from '../api/client';
import { queryKeys } from '../api/keys';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Skeleton } from '../components/ui/Skeleton';
import { Table, TableContainer, TableHead, Td, Th } from '../components/ui/Table';
import { usePageTitle } from '../hooks/use-page-title';
import { computeHighlightSets, computeLayeredLayout } from '../lib/graph-layout';
import type { GraphData, HealthStatus, Service, ServiceImpact } from '../types/api';

const HEALTH_NODE_COLORS: Record<HealthStatus, { bg: string; border: string; miniMap: string }> = {
  healthy: { bg: '#052e16', border: '#10b981', miniMap: '#10b981' },
  degraded: { bg: '#451a03', border: '#f59e0b', miniMap: '#f59e0b' },
  down: { bg: '#4c0519', border: '#f43f5e', miniMap: '#f43f5e' },
};

const UPSTREAM_COLOR = '#38bdf8'; // sky-400
const DOWNSTREAM_COLOR = '#fb923c'; // orange-400

function ImpactPanel({
  selectedNode,
  health,
  onClear,
}: {
  selectedNode: GraphData['nodes'][number];
  health: HealthStatus;
  onClear: () => void;
}) {
  const impactQuery = useQuery({
    queryKey: queryKeys.serviceImpact(selectedNode.id),
    queryFn: () => apiGet<ServiceImpact>(`/services/${selectedNode.id}/impact`),
  });

  const impact = impactQuery.data?.data;

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-text">{selectedNode.name}</h2>
          <p className="font-mono text-xs text-muted">{selectedNode.slug}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={health}>{health}</Badge>
        <Badge variant="neutral">Tier {selectedNode.tier}</Badge>
        <Badge variant={selectedNode.isPublic ? 'accent' : 'neutral'}>
          {selectedNode.isPublic ? 'Public' : 'Internal'}
        </Badge>
      </div>

      <Link
        to={`/app/services/${selectedNode.slug}`}
        className="inline-flex w-full items-center justify-center rounded-lg bg-sky-500 px-3 py-2 text-sm font-medium text-slate-950 transition-colors hover:bg-sky-400"
      >
        Open service detail →
      </Link>

      {impactQuery.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : impactQuery.isError ? (
        <ErrorState
          message="Could not load impact summary."
          onRetry={() => void impactQuery.refetch()}
        />
      ) : impact ? (
        <div className="space-y-4 border-t border-border pt-4 text-sm">
          <div className="rounded-lg border border-border bg-canvas px-3 py-2">
            <p className="text-xs text-muted">Downstream at risk</p>
            <p className="text-lg font-semibold text-text">{impact.downstreamAtRisk}</p>
          </div>

          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
              <span className="h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" />
              Upstream ({impact.upstream.length})
            </h3>
            {impact.upstream.length === 0 ? (
              <p className="text-xs text-muted">No upstream dependencies.</p>
            ) : (
              <ul className="space-y-1.5">
                {impact.upstream.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
                    <Link
                      to={`/app/services/${item.slug}`}
                      className="truncate text-text hover:text-sky-300"
                    >
                      {item.name}
                      <span className="ml-1 text-muted">({item.hops}h)</span>
                    </Link>
                    <Badge variant={item.health}>{item.health}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-orange-400">
              <span className="h-2 w-2 rounded-full bg-orange-400" aria-hidden="true" />
              Downstream ({impact.downstream.length})
            </h3>
            {impact.downstream.length === 0 ? (
              <p className="text-xs text-muted">No downstream dependents.</p>
            ) : (
              <ul className="space-y-1.5">
                {impact.downstream.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
                    <Link
                      to={`/app/services/${item.slug}`}
                      className="truncate text-text hover:text-orange-300"
                    >
                      {item.name}
                      <span className="ml-1 text-muted">({item.hops}h)</span>
                    </Link>
                    <Badge variant={item.health}>{item.health}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </Card>
  );
}

export function GraphPage() {
  usePageTitle('Dependency Graph');
  const [viewMode, setViewMode] = useState<'graph' | 'table'>('graph');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const graphQuery = useQuery({
    queryKey: queryKeys.graph,
    queryFn: () => apiGet<GraphData>('/graph'),
  });

  const servicesQuery = useQuery({
    queryKey: queryKeys.services({}),
    queryFn: () => apiGet<Service[]>('/services?limit=100'),
  });

  const graph = graphQuery.data?.data;

  const healthById = useMemo(() => {
    const map = new Map<string, HealthStatus>();
    for (const service of servicesQuery.data?.data ?? []) {
      map.set(service.id, service.health ?? 'healthy');
    }
    return map;
  }, [servicesQuery.data?.data]);

  const highlight = useMemo(
    () => computeHighlightSets(selectedId, graph?.edges ?? []),
    [selectedId, graph?.edges],
  );

  const positions = useMemo(
    () => computeLayeredLayout(graph?.nodes ?? [], graph?.edges ?? []),
    [graph?.nodes, graph?.edges],
  );

  const flowNodes: Node[] = useMemo(() => {
    if (!graph) return [];
    return graph.nodes.map((node) => {
      const health = healthById.get(node.id) ?? 'healthy';
      const colors = HEALTH_NODE_COLORS[health];
      const isSelected = node.id === selectedId;
      const isUpstream = highlight.upstream.has(node.id);
      const isDownstream = highlight.downstream.has(node.id);
      const dimmed = Boolean(selectedId) && !isSelected && !isUpstream && !isDownstream;

      let borderColor = colors.border;
      if (isUpstream) borderColor = UPSTREAM_COLOR;
      if (isDownstream) borderColor = DOWNSTREAM_COLOR;

      return {
        id: node.id,
        position: positions[node.id] ?? { x: 0, y: 0 },
        data: {
          label: (
            <div className="space-y-1 text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">{node.name}</span>
                <span className="rounded bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                  T{node.tier}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
                <span className="font-mono opacity-80">{node.slug}</span>
                <span className="capitalize">{health}</span>
              </div>
            </div>
          ),
        },
        style: {
          width: 210,
          borderRadius: 12,
          padding: '10px 12px',
          backgroundColor: colors.bg,
          border: `${isSelected || isUpstream || isDownstream ? 2.5 : 1.5}px solid ${borderColor}`,
          color: '#f1f5f9',
          opacity: dimmed ? 0.35 : 1,
          boxShadow: isSelected ? '0 0 0 3px rgba(56, 189, 248, 0.35)' : undefined,
          cursor: 'pointer',
        },
      };
    });
  }, [graph, healthById, highlight, positions, selectedId]);

  const flowEdges: Edge[] = useMemo(() => {
    if (!graph) return [];
    return graph.edges.map((edge) => {
      const touchesUpstream =
        selectedId !== null &&
        (edge.from === selectedId || highlight.upstream.has(edge.from)) &&
        highlight.upstream.has(edge.to);
      const touchesDownstream =
        selectedId !== null &&
        (edge.to === selectedId || highlight.downstream.has(edge.to)) &&
        highlight.downstream.has(edge.from);

      let stroke = '#64748b';
      let strokeWidth = 1.5;
      let opacity = selectedId ? 0.25 : 0.8;

      if (touchesUpstream) {
        stroke = UPSTREAM_COLOR;
        strokeWidth = 2.5;
        opacity = 1;
      } else if (touchesDownstream) {
        stroke = DOWNSTREAM_COLOR;
        strokeWidth = 2.5;
        opacity = 1;
      }

      return {
        id: `${edge.from}->${edge.to}`,
        source: edge.from,
        target: edge.to,
        type: 'smoothstep',
        animated: touchesUpstream || touchesDownstream,
        style: { stroke, strokeWidth, opacity },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
        },
      };
    });
  }, [graph, highlight, selectedId]);

  const nodeById = useMemo(() => {
    const map = new Map<string, GraphData['nodes'][number]>();
    for (const node of graph?.nodes ?? []) map.set(node.id, node);
    return map;
  }, [graph?.nodes]);

  const selectedNode = selectedId ? (nodeById.get(selectedId) ?? null) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text">Dependency Graph</h1>
          <p className="mt-1 text-sm text-muted">
            Select a service to highlight upstream dependencies (blue) and downstream callers
            (orange).
          </p>
        </div>

        <div
          role="group"
          aria-label="Graph view mode"
          className="inline-flex rounded-lg border border-border bg-surface p-1"
        >
          <button
            type="button"
            aria-pressed={viewMode === 'graph'}
            onClick={() => setViewMode('graph')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'graph' ? 'bg-sky-500 text-slate-950' : 'text-muted hover:text-text'
            }`}
          >
            Graph view
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'table'}
            onClick={() => setViewMode('table')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'table' ? 'bg-sky-500 text-slate-950' : 'text-muted hover:text-text'
            }`}
          >
            Table view
          </button>
        </div>
      </div>

      {graphQuery.isLoading ? (
        <Skeleton className="h-[460px] w-full" />
      ) : graphQuery.isError ? (
        <ErrorState
          message="Failed to load dependency graph."
          onRetry={() => void graphQuery.refetch()}
        />
      ) : !graph || graph.nodes.length === 0 ? (
        <EmptyState
          title="No services in the graph"
          description="Create services with dependencies to visualize their topology."
        />
      ) : viewMode === 'graph' ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <div className="space-y-3">
            <Card className="h-[520px] overflow-hidden p-0">
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                fitView
                onNodeClick={(_, node) => setSelectedId(node.id)}
                onPaneClick={() => setSelectedId(null)}
                proOptions={{ hideAttribution: true }}
              >
                <Background color="#334155" gap={20} />
                <Controls />
                <MiniMap
                  nodeColor={(node) =>
                    HEALTH_NODE_COLORS[healthById.get(node.id) ?? 'healthy'].miniMap
                  }
                  maskColor="rgba(2, 6, 23, 0.72)"
                  className="!bg-slate-900"
                />
              </ReactFlow>
            </Card>

            <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" aria-hidden="true" />
                Healthy
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" aria-hidden="true" />
                Degraded
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
                Down
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-sky-400" aria-hidden="true" />
                Upstream dependency
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-orange-400" aria-hidden="true" />
                Downstream caller
              </span>
            </div>
          </div>

          <div>
            {selectedNode ? (
              <ImpactPanel
                selectedNode={selectedNode}
                health={healthById.get(selectedNode.id) ?? 'healthy'}
                onClear={() => setSelectedId(null)}
              />
            ) : (
              <Card className="space-y-2 text-sm text-muted">
                <h2 className="text-base font-semibold text-text">Impact Summary</h2>
                <p>Click any service node to inspect its upstream and downstream blast radius.</p>
                <p className="text-xs">
                  Prefer keyboard navigation? Switch to <strong>Table view</strong> above.
                </p>
              </Card>
            )}
          </div>
        </div>
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <tr>
                <Th>Service</Th>
                <Th>Tier</Th>
                <Th>Health</Th>
                <Th>Depends on (upstream)</Th>
                <Th>Depended on by (downstream)</Th>
              </tr>
            </TableHead>
            <tbody>
              {graph.nodes.map((node) => {
                const upstream = graph.edges
                  .filter((e) => e.from === node.id)
                  .map((e) => nodeById.get(e.to)?.slug)
                  .filter(Boolean);
                const downstream = graph.edges
                  .filter((e) => e.to === node.id)
                  .map((e) => nodeById.get(e.from)?.slug)
                  .filter(Boolean);
                const health = healthById.get(node.id) ?? 'healthy';
                return (
                  <tr key={node.id} className="hover:bg-surface-elevated/40">
                    <Td>
                      <Link
                        to={`/app/services/${node.slug}`}
                        className="font-medium text-sky-400 hover:underline"
                      >
                        {node.name}
                      </Link>
                      <div className="font-mono text-xs text-muted">{node.slug}</div>
                    </Td>
                    <Td>Tier {node.tier}</Td>
                    <Td>
                      <Badge variant={health}>{health}</Badge>
                    </Td>
                    <Td className="font-mono text-xs text-muted">
                      {upstream.length > 0 ? upstream.join(', ') : '—'}
                    </Td>
                    <Td className="font-mono text-xs text-muted">
                      {downstream.length > 0 ? downstream.join(', ') : '—'}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableContainer>
      )}
    </div>
  );
}
