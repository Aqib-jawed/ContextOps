// Pure graph layout and path-highlighting helpers for the dependency graph view.
// Edge direction matches the API: `{ from, to }` means "`from` depends on `to`".
// Upstream = what `selectedId` depends on; downstream = what depends on `selectedId`.

export interface LayoutNodeInput {
  id: string;
  slug: string;
  name: string;
  tier: 1 | 2 | 3;
}

export interface LayoutEdgeInput {
  from: string;
  to: string;
}

export interface NodePosition {
  x: number;
  y: number;
}

export interface HighlightSets {
  upstream: Set<string>;
  downstream: Set<string>;
}

const COLUMN_GAP = 280;
const ROW_GAP = 128;

function buildAdjacency(edges: LayoutEdgeInput[]): {
  upstream: Map<string, string[]>;
  downstream: Map<string, string[]>;
} {
  const upstream = new Map<string, string[]>();
  const downstream = new Map<string, string[]>();

  for (const edge of edges) {
    const upList = upstream.get(edge.from) ?? [];
    upList.push(edge.to);
    upstream.set(edge.from, upList);

    const downList = downstream.get(edge.to) ?? [];
    downList.push(edge.from);
    downstream.set(edge.to, downList);
  }

  return { upstream, downstream };
}

function collectReachable(startId: string, adj: Map<string, string[]>): Set<string> {
  const visited = new Set<string>();
  const queue: string[] = [...(adj.get(startId) ?? [])];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || current === startId || visited.has(current)) continue;
    visited.add(current);
    for (const next of adj.get(current) ?? []) {
      if (next !== startId && !visited.has(next)) {
        queue.push(next);
      }
    }
  }

  return visited;
}

/**
 * Computes upstream (blue) and downstream (orange) reachable node sets from `selectedId`.
 * Safe for diamonds, disconnected graphs, self-edges, and cycles.
 */
export function computeHighlightSets(
  selectedId: string | null,
  edges: LayoutEdgeInput[],
): HighlightSets {
  if (!selectedId) {
    return { upstream: new Set(), downstream: new Set() };
  }

  const { upstream, downstream } = buildAdjacency(edges);
  return {
    upstream: collectReachable(selectedId, upstream),
    downstream: collectReachable(selectedId, downstream),
  };
}

/**
 * Computes simple left-to-right layered positions from topological depths.
 * Entry-point services (nothing depends on them) appear in column 0; leaf dependencies
 * sit furthest right. Cycles are broken gracefully by iterative depth capping.
 */
export function computeLayeredLayout(
  nodes: LayoutNodeInput[],
  edges: LayoutEdgeInput[],
): Record<string, NodePosition> {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const validEdges = edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));
  const { downstream } = buildAdjacency(validEdges);

  const depths = new Map<string, number>();
  for (const node of nodes) {
    depths.set(node.id, 0);
  }

  // Relax depths: if `from` depends on `to`, `to` should sit one column right of `from`.
  // Cap iterations to `nodes.length` so cycles always terminate deterministically.
  const maxDepth = Math.max(0, nodes.length - 1);
  for (let pass = 0; pass < nodes.length; pass += 1) {
    let changed = false;
    for (const node of nodes) {
      const dependents = downstream.get(node.id) ?? [];
      let nextDepth = 0;
      for (const dep of dependents) {
        if (dep === node.id) continue;
        const candidate = (depths.get(dep) ?? 0) + 1;
        if (candidate > nextDepth) nextDepth = candidate;
      }
      nextDepth = Math.min(nextDepth, maxDepth);
      if (nextDepth !== (depths.get(node.id) ?? 0)) {
        depths.set(node.id, nextDepth);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const columns = new Map<number, LayoutNodeInput[]>();
  for (const node of nodes) {
    const col = depths.get(node.id) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(node);
    columns.set(col, list);
  }

  const positions: Record<string, NodePosition> = {};
  const sortedCols = Array.from(columns.keys()).sort((a, b) => a - b);

  for (const col of sortedCols) {
    const colNodes = (columns.get(col) ?? []).sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      return a.name.localeCompare(b.name);
    });
    const totalHeight = (colNodes.length - 1) * ROW_GAP;
    const startY = Math.round(-totalHeight / 2);

    colNodes.forEach((node, index) => {
      positions[node.id] = {
        x: col * COLUMN_GAP,
        y: startY + index * ROW_GAP,
      };
    });
  }

  return positions;
}
