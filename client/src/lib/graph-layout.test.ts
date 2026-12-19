import { describe, expect, it } from 'vitest';
import { computeHighlightSets, computeLayeredLayout } from './graph-layout';

describe('computeHighlightSets', () => {
  const diamondEdges = [
    { from: 'web', to: 'gw' },
    { from: 'gw', to: 'checkout' },
    { from: 'gw', to: 'auth' },
    { from: 'checkout', to: 'payments' },
    { from: 'auth', to: 'payments' },
    { from: 'payments', to: 'notify' },
  ];

  it('returns empty sets when nothing is selected', () => {
    const result = computeHighlightSets(null, diamondEdges);
    expect(result.upstream.size).toBe(0);
    expect(result.downstream.size).toBe(0);
  });

  it('finds all upstream and downstream nodes across a diamond graph', () => {
    const result = computeHighlightSets('gw', diamondEdges);
    expect(Array.from(result.upstream).sort()).toEqual(['auth', 'checkout', 'notify', 'payments']);
    expect(Array.from(result.downstream)).toEqual(['web']);
  });

  it('handles leaf and entry nodes without including the selected node itself', () => {
    const leaf = computeHighlightSets('notify', diamondEdges);
    expect(leaf.upstream.size).toBe(0);
    expect(Array.from(leaf.downstream).sort()).toEqual([
      'auth',
      'checkout',
      'gw',
      'payments',
      'web',
    ]);

    const entry = computeHighlightSets('web', diamondEdges);
    expect(entry.downstream.size).toBe(0);
    expect(Array.from(entry.upstream).sort()).toEqual([
      'auth',
      'checkout',
      'gw',
      'notify',
      'payments',
    ]);
  });

  it('handles cycles and self-dependencies without infinite loops', () => {
    const cyclic = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' },
      { from: 'a', to: 'a' },
    ];
    const result = computeHighlightSets('a', cyclic);
    expect(Array.from(result.upstream).sort()).toEqual(['b', 'c']);
    expect(Array.from(result.downstream).sort()).toEqual(['b', 'c']);
  });

  it('ignores disconnected nodes', () => {
    const result = computeHighlightSets('isolated', diamondEdges);
    expect(result.upstream.size).toBe(0);
    expect(result.downstream.size).toBe(0);
  });
});

describe('computeLayeredLayout', () => {
  it('places dependencies strictly to the right of callers', () => {
    const nodes = [
      { id: 'web', slug: 'web', name: 'Web', tier: 1 as const },
      { id: 'api', slug: 'api', name: 'API', tier: 1 as const },
      { id: 'db', slug: 'db', name: 'DB', tier: 2 as const },
    ];
    const edges = [
      { from: 'web', to: 'api' },
      { from: 'api', to: 'db' },
    ];

    const positions = computeLayeredLayout(nodes, edges);
    expect(positions.web.x).toBeLessThan(positions.api.x);
    expect(positions.api.x).toBeLessThan(positions.db.x);
  });

  it('terminates and positions every node on a cyclic graph', () => {
    const nodes = [
      { id: 'a', slug: 'a', name: 'A', tier: 1 as const },
      { id: 'b', slug: 'b', name: 'B', tier: 2 as const },
    ];
    const edges = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a' },
    ];

    const positions = computeLayeredLayout(nodes, edges);
    expect(Object.keys(positions).sort()).toEqual(['a', 'b']);
    expect(Number.isFinite(positions.a.x)).toBe(true);
    expect(Number.isFinite(positions.b.x)).toBe(true);
  });
});
