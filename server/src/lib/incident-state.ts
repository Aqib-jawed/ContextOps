// Pure incident lifecycle state machine and number formatter.
// No Express or Mongoose dependencies so every transition is trivially unit-testable.

export const INCIDENT_STATUSES = ['open', 'acknowledged', 'resolved'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_ACTIONS = ['ack', 'resolve'] as const;
export type IncidentAction = (typeof INCIDENT_ACTIONS)[number];

const TRANSITIONS: Record<IncidentStatus, Partial<Record<IncidentAction, IncidentStatus>>> = {
  open: {
    ack: 'acknowledged',
    resolve: 'resolved',
  },
  acknowledged: {
    resolve: 'resolved',
  },
  resolved: {},
};

export function nextStatus(from: IncidentStatus, action: IncidentAction): IncidentStatus | null {
  return TRANSITIONS[from][action] ?? null;
}

export function canTransition(from: IncidentStatus, action: IncidentAction): boolean {
  return nextStatus(from, action) !== null;
}

export function formatIncidentNumber(number: number): string {
  return `INC-${String(number).padStart(4, '0')}`;
}
