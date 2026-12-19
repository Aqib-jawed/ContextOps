import { describe, expect, it } from 'vitest';
import { detectCycle, downstreamDistances, topologicalDepths, upstreamDistances } from './graph';

describe('graph helpers', () => {
  it('returns null when graph has no cycle', () => {
    const adj = new Map<string, string[]>([
      ['web', ['api']],
      ['api', ['auth', 'payments']],
      ['auth', []],
      ['payments', []],
    ]);

    expect(detectCycle(adj)).toBeNull();
  });

  it('detects a simple two-node cycle', () => {
    const adj = new Map<string, string[]>([
      ['a', ['b']],
      ['b', ['a']],
    ]);

    const cycle = detectCycle(adj);
    expect(cycle).not.toBeNull();
    expect(cycle).toEqual(['a', 'b', 'a']);
  });

  it('detects a longer chain cycle', () => {
    const adj = new Map<string, string[]>([
      ['a', ['b']],
      ['b', ['c']],
      ['c', ['a']],
    ]);

    expect(detectCycle(adj)).toEqual(['a', 'b', 'c', 'a']);
  });

  it('detects a self-dependency', () => {
    const adj = new Map<string, string[]>([['a', ['a']]]);

    expect(detectCycle(adj)).toEqual(['a', 'a']);
  });

  it('picks shortest distance in a diamond graph', () => {
    // web -> api -> db (distance 2) AND web -> db (distance 1)
    const adj = new Map<string, string[]>([
      ['web', ['api', 'db']],
      ['api', ['db']],
      ['db', []],
    ]);

    const upstream = upstreamDistances(adj, 'web', 5);
    expect(upstream.get('web')).toBe(0);
    expect(upstream.get('db')).toBe(1);
    expect(upstream.get('api')).toBe(1);
  });

  it('respects maxDepth and excludes disconnected nodes', () => {
    const adj = new Map<string, string[]>([
      ['web', ['api']],
      ['api', ['checkout']],
      ['checkout', ['payments']],
      ['payments', []],
      ['orphan', []],
    ]);

    const upstream = upstreamDistances(adj, 'web', 2);
    expect(upstream.get('web')).toBe(0);
    expect(upstream.get('api')).toBe(1);
    expect(upstream.get('checkout')).toBe(2);
    expect(upstream.has('payments')).toBe(false);
    expect(upstream.has('orphan')).toBe(false);
  });

  it('computes downstream dependents by reversing edges', () => {
    const adj = new Map<string, string[]>([
      ['web', ['api']],
      ['api', ['payments']],
      ['payments', []],
    ]);

    const downstream = downstreamDistances(adj, 'payments', 2);
    expect(downstream.get('payments')).toBe(0);
    expect(downstream.get('api')).toBe(1);
    expect(downstream.get('web')).toBe(2);
  });

  it('traverses cyclic graphs safely without looping forever', () => {
    const adj = new Map<string, string[]>([
      ['a', ['b']],
      ['b', ['c']],
      ['c', ['a']],
    ]);

    const upstream = upstreamDistances(adj, 'a', 10);
    expect(upstream.get('a')).toBe(0);
    expect(upstream.get('b')).toBe(1);
    expect(upstream.get('c')).toBe(2);
  });

  it('computes topological depths with leaves at 0 and throws on cycles', () => {
    const dag = new Map<string, string[]>([
      ['web', ['api']],
      ['api', ['auth', 'checkout']],
      ['checkout', ['payments']],
      ['auth', []],
      ['payments', []],
    ]);

    const depths = topologicalDepths(dag);
    expect(depths.get('payments')).toBe(0);
    expect(depths.get('auth')).toBe(0);
    expect(depths.get('checkout')).toBe(1);
    expect(depths.get('api')).toBe(2);
    expect(depths.get('web')).toBe(3);

    const cyclic = new Map<string, string[]>([
      ['a', ['b']],
      ['b', ['a']],
    ]);
    expect(() => topologicalDepths(cyclic)).toThrow(/cyclic/);
  });
});
