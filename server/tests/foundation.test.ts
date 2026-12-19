import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { loadEnv } from '../src/config/env';
import {
  connectTestDb,
  createTestApp,
  createTestConfig,
  disconnectTestDb,
  request,
} from './helpers';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('foundation HTTP contract', () => {
  it('returns 200 ok from GET /api/v1/health without requiring MongoDB', async () => {
    await disconnectTestDb();
    const app = createTestApp();

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok' } });
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toMatch(UUID_RE);
  });

  it('returns 503 with error envelope from GET /api/v1/ready when Mongo is disconnected', async () => {
    await disconnectTestDb();
    const app = createTestApp();

    const res = await request(app).get('/api/v1/ready');

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('INTERNAL');
    expect(res.body.error.message).toBe('Database is not ready');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('returns 200 from GET /api/v1/ready when Mongo is connected', async () => {
    await connectTestDb();
    const app = createTestApp();

    const res = await request(app).get('/api/v1/ready');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok', db: 'connected' } });
  });

  it('returns 404 NOT_FOUND with standard error shape for unknown routes', async () => {
    const app = createTestApp();

    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      error: {
        code: 'NOT_FOUND',
        requestId: res.headers['x-request-id'],
      },
    });
    expect(typeof res.body.error.message).toBe('string');
  });

  it('echoes a valid incoming X-Request-Id header and includes it in error responses', async () => {
    const app = createTestApp();

    const res = await request(app).get('/api/v1/missing').set('X-Request-Id', 'req_abc-123.4');

    expect(res.status).toBe(404);
    expect(res.headers['x-request-id']).toBe('req_abc-123.4');
    expect(res.body.error.requestId).toBe('req_abc-123.4');
  });

  it('replaces unsafe incoming X-Request-Id values with a generated UUID', async () => {
    const app = createTestApp();

    const res = await request(app)
      .get('/api/v1/health')
      .set('X-Request-Id', 'bad id with spaces;drop');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toMatch(UUID_RE);
  });

  it('returns 400 INVALID_JSON for malformed JSON bodies', async () => {
    const app = createTestApp({
      configureRoutes(instance) {
        instance.post('/api/v1/_test/echo', (_req, res) => {
          res.json({ data: { ok: true } });
        });
      },
    });

    const res = await request(app)
      .post('/api/v1/_test/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('returns 413 PAYLOAD_TOO_LARGE when JSON body exceeds 100kb', async () => {
    const app = createTestApp({
      configureRoutes(instance) {
        instance.post('/api/v1/_test/echo', (_req, res) => {
          res.json({ data: { ok: true } });
        });
      },
    });

    const oversized = JSON.stringify({ data: 'x'.repeat(110 * 1024) });
    const res = await request(app)
      .post('/api/v1/_test/echo')
      .set('Content-Type', 'application/json')
      .send(oversized);

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('maps ZodError to 400 VALIDATION_ERROR with field details', async () => {
    const schema = z.object({ email: z.string().email() });
    const app = createTestApp({
      configureRoutes(instance) {
        instance.post('/api/v1/_test/validate', (req, res) => {
          schema.parse(req.body);
          res.json({ data: { ok: true } });
        });
      },
    });

    const res = await request(app).post('/api/v1/_test/validate').send({ email: 'not-an-email' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([
      expect.objectContaining({ path: 'email', message: expect.any(String) }),
    ]);
  });

  it('never leaks stack traces or raw messages in production mode', async () => {
    const app = createTestApp({
      config: createTestConfig({ NODE_ENV: 'production' }),
      configureRoutes(instance) {
        instance.get('/api/v1/_test/boom', () => {
          throw new Error('sensitive internal failure details');
        });
      },
    });

    const res = await request(app).get('/api/v1/_test/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL',
        message: 'Internal server error',
        requestId: res.headers['x-request-id'],
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('sensitive internal failure details');
    expect(JSON.stringify(res.body)).not.toContain('stack');
  });
});

describe('env validation', () => {
  const validEnv = {
    NODE_ENV: 'test',
    PORT: '4000',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/contextops',
    JWT_SECRET: 'a-very-long-secret-value-at-least-32-chars',
    SECRETS_ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
    CORS_ORIGINS: 'http://localhost:5173, https://app.example.com',
    TRUST_PROXY: '1',
    LOG_LEVEL: 'info',
  };

  it('parses valid configuration including CORS_ORIGINS list and numeric TRUST_PROXY', () => {
    const parsed = loadEnv(validEnv);

    expect(parsed.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://app.example.com']);
    expect(parsed.TRUST_PROXY).toBe(1);
    expect(parsed.PORT).toBe(4000);
  });

  it('parses boolean TRUST_PROXY values and rejects invalid ones', () => {
    expect(loadEnv({ ...validEnv, TRUST_PROXY: 'true' }).TRUST_PROXY).toBe(true);
    expect(loadEnv({ ...validEnv, TRUST_PROXY: 'false' }).TRUST_PROXY).toBe(false);
    expect(() => loadEnv({ ...validEnv, TRUST_PROXY: 'yes' })).toThrow(/TRUST_PROXY/);
  });

  it('fails fast with a readable message when required variables are invalid', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        MONGODB_URI: '',
        JWT_SECRET: 'too-short',
      }),
    ).toThrow(/Invalid environment configuration:[\s\S]*MONGODB_URI[\s\S]*JWT_SECRET/);
  });
});
