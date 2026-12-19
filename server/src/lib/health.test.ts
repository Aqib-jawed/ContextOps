import { describe, expect, it } from 'vitest';
import { deriveHealth, deriveOverallStatus } from './health';

describe('health helpers', () => {
  it.each([
    [null, 'healthy'],
    ['low', 'degraded'],
    ['medium', 'degraded'],
    ['high', 'degraded'],
    ['critical', 'down'],
  ] as const)('deriveHealth(%s) -> %s', (severity, expected) => {
    expect(deriveHealth(severity)).toBe(expected);
  });

  it('derives overall status from worst service health', () => {
    expect(deriveOverallStatus([])).toBe('healthy');
    expect(deriveOverallStatus(['healthy', 'healthy'])).toBe('healthy');
    expect(deriveOverallStatus(['healthy', 'degraded'])).toBe('degraded');
    expect(deriveOverallStatus(['degraded', 'down', 'healthy'])).toBe('down');
  });
});
