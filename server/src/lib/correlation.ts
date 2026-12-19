// Pure change-to-incident correlation heuristic (corr-v1).
// Ranks recent production deployments by recency decay and upstream graph proximity.

import { upstreamDistances } from './graph';

export const ALGORITHM_VERSION = 'corr-v1';

export interface CorrelationParams {
  lookbackMinutes: number;
  tauMinutes: number;
  maxDepth: number;
  topN: number;
}

export const DEFAULT_CORRELATION_PARAMS: CorrelationParams = {
  lookbackMinutes: 360,
  tauMinutes: 60,
  maxDepth: 2,
  topN: 3,
};

export const GRAPH_SCORE_BY_HOPS: Readonly<Record<number, number>> = {
  0: 1.0,
  1: 0.6,
  2: 0.3,
};

const ELIGIBLE_STATUSES = new Set(['success', 'rolled_back']);

export interface CorrelationDeployment {
  id: string;
  serviceId: string;
  env: string;
  status: string;
  commitSha: string;
  author: string;
  deployedAt: Date;
}

export interface RankSuspectsInput {
  incident: {
    serviceId: string;
    startedAt: Date;
  };
  dependsOn: Record<string, string[]>;
  deployments: CorrelationDeployment[];
  params?: Partial<CorrelationParams>;
}

export interface SuspectBreakdown {
  minutesBefore: number;
  hops: number;
  timeScore: number;
  graphScore: number;
}

export interface SuspectCandidate {
  deploymentId: string;
  serviceId: string;
  score: number;
  reasons: string[];
  breakdown: SuspectBreakdown;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function buildReasons(
  minutesBefore: number,
  hops: number,
  commitSha: string,
  author: string,
): string[] {
  const timeReason =
    minutesBefore < 0.5
      ? 'Deployed less than 1 min before the first alert'
      : `Deployed ${Math.round(minutesBefore)} min before the first alert`;

  let graphReason: string;
  if (hops === 0) {
    graphReason = 'Same service as the incident';
  } else if (hops === 1) {
    graphReason = 'Direct dependency (1 hop upstream)';
  } else {
    graphReason = `Transitive dependency (${hops} hops upstream)`;
  }

  return [timeReason, graphReason, `Commit ${commitSha.slice(0, 7)} by ${author}`];
}

function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function rankSuspects(input: RankSuspectsInput): SuspectCandidate[] {
  const params: CorrelationParams = {
    ...DEFAULT_CORRELATION_PARAMS,
    ...input.params,
  };

  const adjacency = new Map<string, string[]>(Object.entries(input.dependsOn));
  const distances = upstreamDistances(adjacency, input.incident.serviceId, params.maxDepth);
  const incidentMs = input.incident.startedAt.getTime();

  const scored: Array<SuspectCandidate & { deployedAtMs: number }> = [];

  for (const deployment of input.deployments) {
    const hops = distances.get(deployment.serviceId);
    if (hops === undefined) continue;
    if (deployment.env !== 'production') continue;
    if (!ELIGIBLE_STATUSES.has(deployment.status)) continue;

    const minutesBefore = (incidentMs - deployment.deployedAt.getTime()) / 60_000;
    if (minutesBefore < 0 || minutesBefore > params.lookbackMinutes) continue;

    const timeScore = Math.exp(-minutesBefore / params.tauMinutes);
    const graphScore = GRAPH_SCORE_BY_HOPS[hops] ?? 0;
    const score = round4(timeScore * graphScore);

    scored.push({
      deploymentId: deployment.id,
      serviceId: deployment.serviceId,
      score,
      reasons: buildReasons(minutesBefore, hops, deployment.commitSha, deployment.author),
      breakdown: {
        minutesBefore: round2(minutesBefore),
        hops,
        timeScore: round4(timeScore),
        graphScore,
      },
      deployedAtMs: deployment.deployedAt.getTime(),
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.deployedAtMs !== a.deployedAtMs) return b.deployedAtMs - a.deployedAtMs;
    return compareStrings(a.deploymentId, b.deploymentId);
  });

  return scored.slice(0, params.topN).map(({ deployedAtMs: _ignored, ...candidate }) => candidate);
}
