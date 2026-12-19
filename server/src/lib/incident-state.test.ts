import { describe, expect, it } from 'vitest';
import {
  canTransition,
  formatIncidentNumber,
  nextStatus,
  type IncidentAction,
  type IncidentStatus,
} from './incident-state';

describe('incident state machine', () => {
  it.each<[IncidentStatus, IncidentAction, IncidentStatus | null]>([
    ['open', 'ack', 'acknowledged'],
    ['open', 'resolve', 'resolved'],
    ['acknowledged', 'ack', null],
    ['acknowledged', 'resolve', 'resolved'],
    ['resolved', 'ack', null],
    ['resolved', 'resolve', null],
  ])('from %s with action %s -> %s', (from, action, expected) => {
    expect(nextStatus(from, action)).toBe(expected);
    expect(canTransition(from, action)).toBe(expected !== null);
  });

  it('formats incident numbers with INC- prefix and 4-digit padding', () => {
    expect(formatIncidentNumber(1)).toBe('INC-0001');
    expect(formatIncidentNumber(42)).toBe('INC-0042');
    expect(formatIncidentNumber(12345)).toBe('INC-12345');
  });
});
