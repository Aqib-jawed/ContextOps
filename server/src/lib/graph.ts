// Pure dependency graph algorithms: cycle detection, BFS distances, topological depth.
// Edges follow "from depends on to" (upstream = dependencies, downstream = dependents).

export type Adjacency = ReadonlyMap<string, readonly string[]>;

const UNVISITED = 0;
const VISITING = 1;
const VISITED = 2;

function extractCyclePath(stack: string[], cycleStart: string): string[] {
  const startIndex = stack.indexOf(cycleStart);
  return [...stack.slice(startIndex), cycleStart];
}

export function detectCycle(adjacency: Adjacency): string[] | null {
  const state = new Map<string, number>();
  const stack: string[] = [];

  function dfs(node: string): string[] | null {
    state.set(node, VISITING);
    stack.push(node);

    const neighbors = adjacency.get(node) ?? [];
    for (const next of neighbors) {
      const nextState = state.get(next) ?? UNVISITED;
      if (nextState === VISITING) {
        return extractCyclePath(stack, next);
      }
      if (nextState === UNVISITED) {
        const found = dfs(next);
        if (found) {
          return found;
        }
      }
    }

    stack.pop();
    state.set(node, VISITED);
    return null;
  }

  for (const node of adjacency.keys()) {
    if ((state.get(node) ?? UNVISITED) === UNVISITED) {
      const cycle = dfs(node);
      if (cycle) {
        return cycle;
      }
    }
  }

  return null;
}

function bfsDistances(
  adjacency: Adjacency,
  startId: string,
  maxDepth: number,
): Map<string, number> {
  const distances = new Map<string, number>([[startId, 0]]);
  const queue: Array<{ id: string; depth: number }> = [{ id: startId, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || current.depth >= maxDepth) {
      continue;
    }

    const neighbors = adjacency.get(current.id) ?? [];
    for (const next of neighbors) {
      if (!distances.has(next)) {
        const nextDepth = current.depth + 1;
        distances.set(next, nextDepth);
        queue.push({ id: next, depth: nextDepth });
      }
    }
  }

  return distances;
}

function reverseAdjacency(adjacency: Adjacency): Map<string, string[]> {
  const reversed = new Map<string, string[]>();

  for (const [node, deps] of adjacency.entries()) {
    if (!reversed.has(node)) {
      reversed.set(node, []);
    }
    for (const dep of deps) {
      const list = reversed.get(dep);
      if (list) {
        list.push(node);
      } else {
        reversed.set(dep, [node]);
      }
    }
  }

  return reversed;
}

export function upstreamDistances(
  adjacency: Adjacency,
  startId: string,
  maxDepth = Number.POSITIVE_INFINITY,
): Map<string, number> {
  return bfsDistances(adjacency, startId, maxDepth);
}

export function downstreamDistances(
  adjacency: Adjacency,
  startId: string,
  maxDepth = Number.POSITIVE_INFINITY,
): Map<string, number> {
  return bfsDistances(reverseAdjacency(adjacency), startId, maxDepth);
}

export function topologicalDepths(adjacency: Adjacency): Map<string, number> {
  const cycle = detectCycle(adjacency);
  if (cycle) {
    throw new Error(`Cannot compute topological depths on cyclic graph: ${cycle.join(' -> ')}`);
  }

  const memo = new Map<string, number>();

  function depthOf(node: string): number {
    const cached = memo.get(node);
    if (cached !== undefined) {
      return cached;
    }
    const deps = adjacency.get(node) ?? [];
    if (deps.length === 0) {
      memo.set(node, 0);
      return 0;
    }
    let maxDepDepth = 0;
    for (const dep of deps) {
      maxDepDepth = Math.max(maxDepDepth, depthOf(dep) + 1);
    }
    memo.set(node, maxDepDepth);
    return maxDepDepth;
  }

  for (const node of adjacency.keys()) {
    depthOf(node);
  }

  return memo;
}
