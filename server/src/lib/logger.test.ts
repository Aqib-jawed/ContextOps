import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createTestApp, request } from '../../tests/helpers';
import { createLogger } from './logger';

describe('logger redaction', () => {
  it('never writes authorization or webhook signature headers to captured logs', async () => {
    const chunks: string[] = [];
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString('utf8'));
        callback();
      },
    });

    const logger = createLogger({
      level: 'info',
      nodeEnv: 'production',
      destination,
    });
    const app = createTestApp({ logger });

    const bearerSecret = 'eyJhbGciOiJIUzI1NiJ9.SUPER_SECRET_TOKEN.SIG';
    const webhookSig = 'v1=deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef';

    await request(app)
      .get('/api/v1/health')
      .set('Authorization', `Bearer ${bearerSecret}`)
      .set('X-ContextOps-Signature', webhookSig);

    const output = chunks.join('');
    expect(output.length).toBeGreaterThan(0);
    expect(output).not.toContain(bearerSecret);
    expect(output).not.toContain(webhookSig);
    expect(output).toContain('[REDACTED]');
  });
});
