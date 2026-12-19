import bcrypt from 'bcryptjs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../../tests/helpers';
import { signPayload } from '../../lib/hmac';
import { signAccessToken } from '../../lib/jwt';
import { ServiceModel } from '../services/services.model';
import { UserModel } from '../users/users.model';
import { WebhookDeliveryModel } from '../webhooks/webhook-delivery.model';
import { DeploymentModel } from './deployments.model';

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function makeDeployPayload(overrides: Record<string, unknown> = {}) {
  return {
    eventId: 'evt-deploy-1',
    env: 'production',
    version: '1.2.3',
    commitSha: 'ABCDEF1234567',
    author: 'Aqib',
    message: 'Ship payment fix',
    status: 'success',
    deployedAt: new Date(Date.now() - 60_000).toISOString(),
    ...overrides,
  };
}

async function createAdminAndService(app: ReturnType<typeof createTestApp>) {
  const config = createTestConfig();
  const passwordHash = await bcrypt.hash('Password123', config.BCRYPT_ROUNDS);
  const admin = await UserModel.create({
    name: 'Admin',
    email: 'admin@example.com',
    passwordHash,
    role: 'admin',
  });
  const token = signAccessToken(
    { sub: admin._id.toString(), role: 'admin' },
    config.JWT_SECRET,
    '1h',
  );

  const svcRes = await request(app)
    .post('/api/v1/services')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name: 'Checkout API',
      slug: 'checkout-api',
      repoUrl: 'https://github.com/contextops/checkout-api',
      owner: 'Checkout Team',
      tier: 1,
      isPublic: true,
    });

  return {
    token,
    serviceId: svcRes.body.data.id as string,
    slug: svcRes.body.data.slug as string,
    secret: svcRes.body.data.webhookSecret as string,
  };
}

function postSigned(
  app: ReturnType<typeof createTestApp>,
  slug: string,
  secret: string,
  rawBody: string,
  timestamp: number = nowSeconds(),
  overrideSignature?: string,
) {
  const sig = overrideSignature ?? `v1=${signPayload(secret, timestamp, rawBody)}`;
  return request(app)
    .post(`/api/v1/webhooks/${slug}/deployments`)
    .set('Content-Type', 'application/json')
    .set('X-ContextOps-Timestamp', String(timestamp))
    .set('X-ContextOps-Signature', sig)
    .send(rawBody);
}

describe('webhooks & deployments module', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await Promise.all([
      DeploymentModel.deleteMany({}).exec(),
      WebhookDeliveryModel.deleteMany({}).exec(),
      ServiceModel.deleteMany({}).exec(),
      UserModel.deleteMany({}).exec(),
    ]);
  });

  describe('webhook security & verification', () => {
    it('accepts a valid signed deployment without a JWT and normalizes commitSha', async () => {
      const app = createTestApp();
      const { slug, secret, serviceId } = await createAdminAndService(app);
      const raw = JSON.stringify(makeDeployPayload());

      const res = await postSigned(app, slug, secret, raw);

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        serviceId,
        eventId: 'evt-deploy-1',
        env: 'production',
        version: '1.2.3',
        commitSha: 'abcdef1234567',
        author: 'Aqib',
        status: 'success',
      });
    });

    it('rejects bad signature, tampered body, and missing headers with 401 INVALID_SIGNATURE', async () => {
      const app = createTestApp();
      const { slug, secret } = await createAdminAndService(app);
      const raw = JSON.stringify(makeDeployPayload());

      const badSig = await postSigned(app, slug, 'whsec_wrong', raw);
      expect(badSig.status).toBe(401);
      expect(badSig.body.error.code).toBe('INVALID_SIGNATURE');

      const ts = nowSeconds();
      const validSig = `v1=${signPayload(secret, ts, raw)}`;
      const tampered = await postSigned(
        app,
        slug,
        secret,
        raw.replace('1.2.3', '9.9.9'),
        ts,
        validSig,
      );
      expect(tampered.status).toBe(401);
      expect(tampered.body.error.code).toBe('INVALID_SIGNATURE');

      const missingHeaders = await request(app)
        .post(`/api/v1/webhooks/${slug}/deployments`)
        .set('Content-Type', 'application/json')
        .send(raw);
      expect(missingHeaders.status).toBe(401);
      expect(missingHeaders.body.error.code).toBe('INVALID_SIGNATURE');
    });

    it('returns identical 401 bodies for unknown slug and bad signature', async () => {
      const app = createTestApp();
      const { slug, secret } = await createAdminAndService(app);
      const raw = JSON.stringify(makeDeployPayload());
      const ts = nowSeconds();

      const unknownSlugRes = await request(app)
        .post('/api/v1/webhooks/non-existent-slug/deployments')
        .set('Content-Type', 'application/json')
        .set('X-Request-Id', 'enum-check-1')
        .set('X-ContextOps-Timestamp', String(ts))
        .set('X-ContextOps-Signature', `v1=${signPayload(secret, ts, raw)}`)
        .send(raw);

      const badSigRes = await request(app)
        .post(`/api/v1/webhooks/${slug}/deployments`)
        .set('Content-Type', 'application/json')
        .set('X-Request-Id', 'enum-check-1')
        .set('X-ContextOps-Timestamp', String(ts))
        .set('X-ContextOps-Signature', `v1=${signPayload('whsec_wrong', ts, raw)}`)
        .send(raw);

      expect(unknownSlugRes.status).toBe(401);
      expect(badSigRes.status).toBe(401);
      expect(unknownSlugRes.body).toEqual(badSigRes.body);
    });

    it('rejects stale and far-future timestamps with 401 REPLAY_REJECTED', async () => {
      const app = createTestApp();
      const { slug, secret } = await createAdminAndService(app);
      const raw = JSON.stringify(makeDeployPayload());

      const stale = await postSigned(app, slug, secret, raw, nowSeconds() - 301);
      expect(stale.status).toBe(401);
      expect(stale.body.error.code).toBe('REPLAY_REJECTED');

      const future = await postSigned(app, slug, secret, raw, nowSeconds() + 301);
      expect(future.status).toBe(401);
      expect(future.body.error.code).toBe('REPLAY_REJECTED');
    });

    it('invalidates the old secret immediately after rotation', async () => {
      const app = createTestApp();
      const { token, serviceId, slug, secret: oldSecret } = await createAdminAndService(app);

      const rotateRes = await request(app)
        .post(`/api/v1/services/${serviceId}/rotate-secret`)
        .set('Authorization', `Bearer ${token}`);
      const newSecret = rotateRes.body.data.webhookSecret as string;

      const raw = JSON.stringify(makeDeployPayload({ eventId: 'evt-rotated' }));
      expect((await postSigned(app, slug, oldSecret, raw)).status).toBe(401);
      expect((await postSigned(app, slug, newSecret, raw)).status).toBe(201);
    });

    it('returns 400 INVALID_JSON for malformed JSON and 413 for oversized payloads', async () => {
      const app = createTestApp();
      const { slug, secret } = await createAdminAndService(app);

      const invalidJson = await postSigned(app, slug, secret, '{"broken":');
      expect(invalidJson.status).toBe(400);
      expect(invalidJson.body.error.code).toBe('INVALID_JSON');

      const oversized = JSON.stringify(makeDeployPayload({ message: 'x'.repeat(110 * 1024) }));
      const tooLarge = await postSigned(app, slug, secret, oversized);
      expect(tooLarge.status).toBe(413);
      expect(tooLarge.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    });
  });

  describe('idempotency & failure recovery', () => {
    it('returns 200 duplicate on repeated eventId and stores only one record', async () => {
      const app = createTestApp();
      const { slug, secret } = await createAdminAndService(app);
      const raw = JSON.stringify(makeDeployPayload({ eventId: 'evt-dup-1' }));

      const first = await postSigned(app, slug, secret, raw);
      const second = await postSigned(app, slug, secret, raw);

      expect(first.status).toBe(201);
      expect(second.status).toBe(200);
      expect(second.body.data).toEqual({
        duplicate: true,
        deploymentId: first.body.data.id,
      });
      expect(await DeploymentModel.countDocuments({}).exec()).toBe(1);
    });

    it('creates exactly one deployment for 5 concurrent identical deliveries', async () => {
      const app = createTestApp();
      const { slug, secret } = await createAdminAndService(app);
      const raw = JSON.stringify(makeDeployPayload({ eventId: 'evt-race-1' }));

      const responses = await Promise.all(
        Array.from({ length: 5 }, () => postSigned(app, slug, secret, raw)),
      );

      const statuses = responses.map((r) => r.status).sort();
      expect(statuses).toEqual([200, 200, 200, 200, 201]);
      expect(await DeploymentModel.countDocuments({}).exec()).toBe(1);
      expect(await WebhookDeliveryModel.countDocuments({}).exec()).toBe(1);
    });

    it('removes the delivery record if processing throws so a retry succeeds', async () => {
      const app = createTestApp();
      const { slug, secret } = await createAdminAndService(app);
      const raw = JSON.stringify(makeDeployPayload({ eventId: 'evt-retry-1' }));

      const createSpy = vi
        .spyOn(DeploymentModel, 'create')
        .mockRejectedValueOnce(new Error('temporary db failure'));

      const failed = await postSigned(app, slug, secret, raw);
      expect(failed.status).toBe(500);
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(await WebhookDeliveryModel.countDocuments({}).exec()).toBe(0);

      createSpy.mockRestore();

      const retry = await postSigned(app, slug, secret, raw);
      expect(retry.status).toBe(201);
      expect(await DeploymentModel.countDocuments({}).exec()).toBe(1);
      expect(await WebhookDeliveryModel.countDocuments({}).exec()).toBe(1);
    });
  });

  describe('payload validation', () => {
    it.each([
      ['missing eventId', { eventId: '' }],
      ['eventId too long', { eventId: 'e'.repeat(101) }],
      ['invalid env', { env: 'qa' }],
      ['empty version', { version: '' }],
      ['invalid commitSha', { commitSha: 'not-hex!' }],
      ['short commitSha', { commitSha: 'abc123' }],
      ['empty author', { author: '' }],
      ['message too long', { message: 'm'.repeat(201) }],
      ['invalid status', { status: 'pending' }],
      ['deployedAt far in future', { deployedAt: new Date(Date.now() + 5 * 60_000).toISOString() }],
      ['unknown extra field', { extra: true }],
    ])('rejects invalid deployment payload: %s', async (_label, override) => {
      const app = createTestApp();
      const { slug, secret } = await createAdminAndService(app);
      const raw = JSON.stringify(makeDeployPayload(override));

      const res = await postSigned(app, slug, secret, raw);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/deployments', () => {
    it('filters by serviceId, env, status, date range and paginates with compound cursor', async () => {
      const app = createTestApp();
      const { token, serviceId, slug, secret } = await createAdminAndService(app);

      const t1 = '2026-01-10T10:00:00.000Z';
      const t2 = '2026-01-10T11:00:00.000Z';
      const t3 = '2026-01-10T11:00:00.000Z'; // intentional tie on deployedAt

      await postSigned(
        app,
        slug,
        secret,
        JSON.stringify(makeDeployPayload({ eventId: 'd1', env: 'staging', deployedAt: t1 })),
      );
      await postSigned(
        app,
        slug,
        secret,
        JSON.stringify(
          makeDeployPayload({ eventId: 'd2', env: 'production', status: 'failed', deployedAt: t2 }),
        ),
      );
      const d3Res = await postSigned(
        app,
        slug,
        secret,
        JSON.stringify(
          makeDeployPayload({
            eventId: 'd3',
            env: 'production',
            status: 'success',
            deployedAt: t3,
          }),
        ),
      );

      // Filter by env + status
      const filtered = await request(app)
        .get(`/api/v1/deployments?serviceId=${serviceId}&env=production&status=success`)
        .set('Authorization', `Bearer ${token}`);
      expect(filtered.status).toBe(200);
      expect(filtered.body.data).toHaveLength(1);
      expect(filtered.body.data[0].eventId).toBe('d3');

      // Date range filter
      const ranged = await request(app)
        .get('/api/v1/deployments?from=2026-01-10T10:30:00.000Z&to=2026-01-10T11:30:00.000Z')
        .set('Authorization', `Bearer ${token}`);
      expect(ranged.status).toBe(200);
      expect(ranged.body.data).toHaveLength(2);

      // Compound cursor pagination across tie-broken timestamps
      const page1 = await request(app)
        .get('/api/v1/deployments?limit=2')
        .set('Authorization', `Bearer ${token}`);
      expect(page1.status).toBe(200);
      expect(page1.body.data).toHaveLength(2);
      expect(typeof page1.body.meta.nextCursor).toBe('string');

      const page2 = await request(app)
        .get(`/api/v1/deployments?limit=2&cursor=${page1.body.meta.nextCursor}`)
        .set('Authorization', `Bearer ${token}`);
      expect(page2.status).toBe(200);
      expect(page2.body.data).toHaveLength(1);
      expect(page2.body.data[0].eventId).toBe('d1');
      expect(page2.body.meta.nextCursor).toBeNull();

      // Get by id
      const byId = await request(app)
        .get(`/api/v1/deployments/${d3Res.body.data.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(byId.status).toBe(200);
      expect(byId.body.data.eventId).toBe('d3');
    });
  });
});
