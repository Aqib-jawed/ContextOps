import { describe, expect, it } from 'vitest';
import { maxSeverity, meetsThreshold, rankOf, severityFromRank } from './severity';

describe('severity helpers', () => {
  it('maps severities to numeric ranks 1..4 and back', () => {
    expect(rankOf('low')).toBe(1);
    expect(rankOf('medium')).toBe(2);
    expect(rankOf('high')).toBe(3);
    expect(rankOf('critical')).toBe(4);

    expect(severityFromRank(1)).toBe('low');
    expect(severityFromRank(2)).toBe('medium');
    expect(severityFromRank(3)).toBe('high');
    expect(severityFromRank(4)).toBe('critical');
  });

  it('picks the higher severity and evaluates thresholds accurately', () => {
    expect(maxSeverity('low', 'critical')).toBe('critical');
    expect(maxSeverity('high', 'medium')).toBe('high');

    expect(meetsThreshold('low', 'high')).toBe(false);
    expect(meetsThreshold('high', 'high')).toBe(true);
    expect(meetsThreshold('critical', 'high')).toBe(true);
  });
});
