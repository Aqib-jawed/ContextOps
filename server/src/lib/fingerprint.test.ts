import { describe, expect, it } from 'vitest';
import { fingerprint, normalizeTitle } from './fingerprint';

describe('fingerprint helpers', () => {
  it('normalizes digit runs so latency fluctuations share one fingerprint', () => {
    expect(normalizeTitle('Latency 512ms')).toBe('latency #ms');
    expect(normalizeTitle('Latency 530ms')).toBe('latency #ms');
    expect(fingerprint('svc1', 'Latency 512ms', 'prometheus')).toBe(
      fingerprint('svc1', 'Latency 530ms', 'prometheus'),
    );
  });

  it('normalizes UUIDs and long hex ids to <id>', () => {
    expect(normalizeTitle('Request 550e8400-e29b-41d4-a716-446655440000 failed')).toBe(
      'request <id> failed',
    );
    expect(normalizeTitle('Document 507f1f77bcf86cd799439011 missing')).toBe(
      'document <id> missing',
    );
    expect(normalizeTitle('Job deadbeef12 failed in 42ms')).toBe('job <id> failed in #ms');
  });

  it('ignores label key order, case, and extra whitespace', () => {
    const first = fingerprint('svc1', '  High   CPU  ', 'Datadog', {
      region: 'us-east-1',
      env: 'prod',
    });
    const second = fingerprint('svc1', 'high cpu', ' datadog ', {
      env: 'prod',
      region: 'us-east-1',
    });

    expect(first).toBe(second);
  });

  it('produces distinct fingerprints for different sources, services, or label values', () => {
    const base = fingerprint('svc1', 'High CPU', 'prometheus', { env: 'prod' });

    expect(fingerprint('svc1', 'High CPU', 'cloudwatch', { env: 'prod' })).not.toBe(base);
    expect(fingerprint('svc2', 'High CPU', 'prometheus', { env: 'prod' })).not.toBe(base);
    expect(fingerprint('svc1', 'High CPU', 'prometheus', { env: 'staging' })).not.toBe(base);
  });
});
