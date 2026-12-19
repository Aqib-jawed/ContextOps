import { describe, expect, it } from 'vitest';
import {
  ALGORITHM_VERSION,
  DEFAULT_CORRELATION_PARAMS,
  rankSuspects,
  type CorrelationDeployment,
} from './correlation';

const STARTED_AT = new Date('2026-01-10T12:00:00.000Z');

function minutesAgo(minutes: number): Date {
  return new Date(STARTED_AT.getTime() - minutes * 60_000);
}

function makeDeploy(
  id: string,
  serviceId: string,
  minBefore: number,
  overrides: Partial<CorrelationDeployment> = {},
): CorrelationDeployment {
  return {
    id,
    serviceId,
    env: 'production',
    status: 'success',
    commitSha: 'abc1234567890',
    author: 'Aqib',
    deployedAt: minutesAgo(minBefore),
    ...overrides,
  };
}

const CHAIN_DEPS: Record<string, string[]> = {
  web: ['api'],
  api: ['checkout'],
  checkout: ['payments'],
  payments: ['ledger'],
  ledger: [],
  unrelated: [],
};

describe('correlation engine (corr-v1)', () => {
  it('exports algorithm version and default params', () => {
    expect(ALGORITHM_VERSION).toBe('corr-v1');
    expect(DEFAULT_CORRELATION_PARAMS).toEqual({
      lookbackMinutes: 360,
      tauMinutes: 60,
      maxDepth: 2,
      topN: 3,
    });
  });

  it('returns empty array when no deployments are provided', () => {
    expect(
      rankSuspects({
        incident: { serviceId: 'web', startedAt: STARTED_AT },
        dependsOn: CHAIN_DEPS,
        deployments: [],
      }),
    ).toEqual([]);
  });

  it('ranks same-service deploy above upstream deploy at equal recency', () => {
    const suspects = rankSuspects({
      incident: { serviceId: 'web', startedAt: STARTED_AT },
      dependsOn: CHAIN_DEPS,
      deployments: [makeDeploy('d-up', 'api', 5), makeDeploy('d-same', 'web', 5)],
    });

    expect(suspects.map((s) => s.deploymentId)).toEqual(['d-same', 'd-up']);
    expect(suspects[0]?.score).toBeGreaterThan(suspects[1]?.score ?? 0);
  });

  it('allows a recent upstream deploy to outrank a much older same-service deploy', () => {
    const suspects = rankSuspects({
      incident: { serviceId: 'web', startedAt: STARTED_AT },
      dependsOn: CHAIN_DEPS,
      deployments: [makeDeploy('d-old-same', 'web', 120), makeDeploy('d-recent-up', 'api', 5)],
    });

    // upstream: exp(-5/60) * 0.6 ≈ 0.552; same-service: exp(-120/60) * 1.0 ≈ 0.1353
    expect(suspects.map((s) => s.deploymentId)).toEqual(['d-recent-up', 'd-old-same']);
    expect(suspects[0]?.score).toBe(0.552);
    expect(suspects[1]?.score).toBe(0.1353);
  });

  it('is strictly monotonic with recency for equal hop distance', () => {
    const suspects = rankSuspects({
      incident: { serviceId: 'web', startedAt: STARTED_AT },
      dependsOn: CHAIN_DEPS,
      deployments: [
        makeDeploy('d-10', 'web', 10),
        makeDeploy('d-30', 'web', 30),
        makeDeploy('d-90', 'web', 90),
      ],
    });

    expect(suspects.map((s) => s.deploymentId)).toEqual(['d-10', 'd-30', 'd-90']);
    expect(suspects[0]?.score).toBeGreaterThan(suspects[1]?.score ?? 0);
    expect(suspects[1]?.score).toBeGreaterThan(suspects[2]?.score ?? 0);
  });

  it('orders hops 0 > 1 > 2 and excludes depth 3 and unrelated services', () => {
    const suspects = rankSuspects({
      incident: { serviceId: 'web', startedAt: STARTED_AT },
      dependsOn: CHAIN_DEPS,
      deployments: [
        makeDeploy('d-depth3', 'payments', 1),
        makeDeploy('d-unrelated', 'unrelated', 1),
        makeDeploy('d-hop2', 'checkout', 10),
        makeDeploy('d-hop1', 'api', 10),
        makeDeploy('d-hop0', 'web', 10),
      ],
    });

    expect(suspects.map((s) => s.deploymentId)).toEqual(['d-hop0', 'd-hop1', 'd-hop2']);
  });

  it('excludes deploys after incident start, outside lookback, failed, and staging', () => {
    const suspects = rankSuspects({
      incident: { serviceId: 'web', startedAt: STARTED_AT },
      dependsOn: CHAIN_DEPS,
      deployments: [
        makeDeploy('d-after', 'web', -5),
        makeDeploy('d-old', 'web', 361),
        makeDeploy('d-failed', 'web', 5, { status: 'failed' }),
        makeDeploy('d-staging', 'web', 5, { env: 'staging' }),
        makeDeploy('d-rolled-back', 'web', 12, { status: 'rolled_back' }),
      ],
    });

    expect(suspects.map((s) => s.deploymentId)).toEqual(['d-rolled-back']);
  });

  it('handles cyclic adjacency safely without hanging', () => {
    const cyclic: Record<string, string[]> = {
      a: ['b'],
      b: ['c'],
      c: ['a'],
    };

    const suspects = rankSuspects({
      incident: { serviceId: 'a', startedAt: STARTED_AT },
      dependsOn: cyclic,
      deployments: [makeDeploy('d-b', 'b', 10), makeDeploy('d-c', 'c', 10)],
    });

    expect(suspects.map((s) => s.deploymentId)).toEqual(['d-b', 'd-c']);
  });

  it('respects topN', () => {
    const suspects = rankSuspects({
      incident: { serviceId: 'web', startedAt: STARTED_AT },
      dependsOn: CHAIN_DEPS,
      deployments: [
        makeDeploy('d1', 'web', 1),
        makeDeploy('d2', 'web', 2),
        makeDeploy('d3', 'web', 3),
        makeDeploy('d4', 'web', 4),
      ],
      params: { topN: 2 },
    });

    expect(suspects).toHaveLength(2);
    expect(suspects.map((s) => s.deploymentId)).toEqual(['d1', 'd2']);
  });

  it('breaks ties deterministically across 100 shuffled inputs', () => {
    const base = [
      makeDeploy('d-c', 'web', 10),
      makeDeploy('d-a', 'web', 10),
      makeDeploy('d-b', 'web', 10),
      makeDeploy('d-z', 'web', 10),
    ];

    const expected = ['d-a', 'd-b', 'd-c'];

    for (let run = 0; run < 100; run += 1) {
      const shuffled = [...base];
      let seed = run + 1;
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        const j = seed % (i + 1);
        const a = shuffled[i];
        const b = shuffled[j];
        if (a !== undefined && b !== undefined) {
          shuffled[i] = b;
          shuffled[j] = a;
        }
      }

      const result = rankSuspects({
        incident: { serviceId: 'web', startedAt: STARTED_AT },
        dependsOn: CHAIN_DEPS,
        deployments: shuffled,
      });

      expect(result.map((s) => s.deploymentId)).toEqual(expected);
    }
  });

  it('produces readable explanation reasons for hops 0, 1, and 2', () => {
    const suspects = rankSuspects({
      incident: { serviceId: 'web', startedAt: STARTED_AT },
      dependsOn: CHAIN_DEPS,
      deployments: [
        makeDeploy('d0', 'web', 12, { commitSha: '1111111abcdef', author: 'Alice' }),
        makeDeploy('d1', 'api', 12, { commitSha: '2222222abcdef', author: 'Bob' }),
        makeDeploy('d2', 'checkout', 12, { commitSha: '3333333abcdef', author: 'Carol' }),
      ],
    });

    expect(suspects[0]?.reasons).toEqual([
      'Deployed 12 min before the first alert',
      'Same service as the incident',
      'Commit 1111111 by Alice',
    ]);
    expect(suspects[1]?.reasons).toEqual([
      'Deployed 12 min before the first alert',
      'Direct dependency (1 hop upstream)',
      'Commit 2222222 by Bob',
    ]);
    expect(suspects[2]?.reasons).toEqual([
      'Deployed 12 min before the first alert',
      'Transitive dependency (2 hops upstream)',
      'Commit 3333333 by Carol',
    ]);
  });
});
