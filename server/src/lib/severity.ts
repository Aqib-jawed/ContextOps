// Alert severity ranks and comparison helpers.
// Pure module shared by alert dedupe, incident escalation, and health derivation.

export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_RANK: Record<Severity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function rankOf(severity: Severity): number {
  return SEVERITY_RANK[severity];
}

export function severityFromRank(rank: number): Severity {
  if (rank >= 4) return 'critical';
  if (rank === 3) return 'high';
  if (rank === 2) return 'medium';
  return 'low';
}

export function maxSeverity(a: Severity, b: Severity): Severity {
  return rankOf(a) >= rankOf(b) ? a : b;
}

export function meetsThreshold(severity: Severity, minimum: Severity): boolean {
  return rankOf(severity) >= rankOf(minimum);
}
