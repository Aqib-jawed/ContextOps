// Service and overall status health derivation helpers.
// Pure module with no Express or Mongoose dependencies.

import type { Severity } from './severity';

export const HEALTH_STATUSES = ['healthy', 'degraded', 'down'] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export function deriveHealth(activeIncidentSeverity: Severity | null): HealthStatus {
  if (activeIncidentSeverity === null) {
    return 'healthy';
  }
  return activeIncidentSeverity === 'critical' ? 'down' : 'degraded';
}

export function deriveOverallStatus(statuses: HealthStatus[]): HealthStatus {
  if (statuses.includes('down')) {
    return 'down';
  }
  if (statuses.includes('degraded')) {
    return 'degraded';
  }
  return 'healthy';
}
