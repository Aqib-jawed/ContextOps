import bcrypt from 'bcryptjs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../../tests/helpers';
import { signPayload } from '../../lib/hmac';
import { signAccessToken } from '../../lib/jwt';
import type { Role } from '../../lib/roles';
import { ServiceModel } from '../services/services.model';
import { UserModel } from '../users/users.model';
import { WebhookDeliveryModel } from '../webhooks/webhook-delivery.model';
import { AlertModel } from './alerts.model';

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function makeAlertPayload(overrides: Record<string, unknown> = {}) {
  return {
    eventId: `evt-alert-${Math.random().toString(36).slice(2, 10)}`,
    title: 'API latency 512ms exceeded threshold',
    severity: 'high',
    source: 'prometheus',
    message: 'p99 latency spike detected',
    labels: { env: 'prod', region: 'us-east-1' },
    firedAt: new Date(Date.now() - 30_000).toISOString(),
    ...overrides,
  };
}

async function createUser(role: Role) {
  const config = createTestConfig();
  const passwordHash = await bcrypt.hash('Password123', config.BCRYPT_ROUNDS);
  const user = await UserModel.create({
    name: `${role} user`,
    email: `${role}@example.com`,
    passwordHash,
    role,
  });
  const token = signAccessToken({ sub: user._id.toString(), role }, config.JWT_SECRET, '1h');
  return { token };
}

async function createServiceFixture(app: ReturnType<typeof createTestApp>) {
  const admin = await createUser('admin');
  const svcRes = await request(app)
    .post('/api/v1/services')
    .set('Authorization', `Bearer ${admin.token}`)
    .send({
      name: 'Checkout API',
      slug: 'checkout-api',
      repoUrl: 'https://github.com/contextops/checkout-api',
      owner: 'Checkout Team',
      tier: 1,
      isPublic: true,
    });

  return {
    adminToken: admin.token,
    serviceId: svcRes.body.data.id as string,
    slug: svcRes.body.data.slug as string,
    secret: svcRes.body.data.webhookSecret as string,
  };
}

function postAlert(
  app: ReturnType<typeof createTestApp>,
  slug: string,
  secret: string,
  payload: Record<string, unknown>,
) {
  const raw = JSON.stringify(payload);
  const ts = nowSeconds();
  const sig = `v1=${signPayload(secret, ts, raw)}`;
  return request(app)
    .post(`/api/v1/webhooks/${slug}/alerts`)
    .set('Content-Type', 'application/json')
    .set('X-ContextOps-Timestamp', String(ts))
    .set('X-ContextOps-Signature', sig)
    .send(raw);
}

describe('alerts module & dedupe', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await Promise.all([
      AlertModel.deleteMany({}).exec(),
      WebhookDeliveryModel.deleteMany({}).exec(),
      ServiceModel.deleteMany({}).exec(),
      UserModel.deleteMany({}).exec(),
    ]);
  });

  it('creates a new alert with 201 and deduplicates matching fingerprints with 200', async () => {
    const app = createTestApp();
    const { slug, secret, serviceId } = await createServiceFixture(app);
    const t1 = '2026-01-10T10:00:00.000Z';
    const t2 = '2026-01-10T10:05:00.000Z';

    const first = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({ eventId: 'a1', title: 'API latency 512ms', firedAt: t1 }),
    );
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      serviceId,
      count: 1,
      status: 'open',
      severity: 'high',
      severityRank: 3,
      firstSeenAt: t1,
      lastSeenAt: t1,
    });

    const second = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({
        eventId: 'a2',
        title: 'API latency 845ms',
        firedAt: t2,
        labels: { region: 'us-east-1', env: 'prod' },
      }),
    );
    expect(second.status).toBe(200);
    expect(second.body.data).toMatchObject({
      id: first.body.data.id,
      deduplicated: true,
      count: 2,
      firstSeenAt: t1,
      lastSeenAt: t2,
    });
    expect(await AlertModel.countDocuments({}).exec()).toBe(1);
  });

  it('only escalates severity and never downgrades it', async () => {
    const app = createTestApp();
    const { slug, secret } = await createServiceFixture(app);

    const low = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({ eventId: 's1', title: 'Queue lag 10', severity: 'low' }),
    );
    expect(low.body.data.severity).toBe('low');
    expect(low.body.data.severityRank).toBe(1);

    const escalated = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({ eventId: 's2', title: 'Queue lag 99', severity: 'critical' }),
    );
    expect(escalated.body.data.severity).toBe('critical');
    expect(escalated.body.data.severityRank).toBe(4);

    const lower = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({ eventId: 's3', title: 'Queue lag 5', severity: 'low' }),
    );
    expect(lower.body.data.severity).toBe('critical');
    expect(lower.body.data.severityRank).toBe(4);
    expect(lower.body.data.count).toBe(3);
  });

  it('collapses 20 parallel identical alerts with distinct eventIds into one alert with count 20', async () => {
    const app = createTestApp();
    const { slug, secret } = await createServiceFixture(app);

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        postAlert(
          app,
          slug,
          secret,
          makeAlertPayload({
            eventId: `parallel-${i}`,
            title: `HTTP 500 spike ${i + 100}`,
          }),
        ),
      ),
    );

    const createdCount = responses.filter((r) => r.status === 201).length;
    const dedupedCount = responses.filter((r) => r.status === 200).length;
    expect(createdCount).toBe(1);
    expect(dedupedCount).toBe(19);

    const alerts = await AlertModel.find({}).lean().exec();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.count).toBe(20);
  });

  it('does not increment count for a replayed eventId', async () => {
    const app = createTestApp();
    const { slug, secret } = await createServiceFixture(app);
    const payload = makeAlertPayload({ eventId: 'replay-1' });

    const first = await postAlert(app, slug, secret, payload);
    const replay = await postAlert(app, slug, secret, payload);

    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual({ duplicate: true });

    const alert = await AlertModel.findById(first.body.data.id).lean().exec();
    expect(alert?.count).toBe(1);
  });

  it('creates separate alerts for different sources and opens a new alert after resolving', async () => {
    const app = createTestApp();
    const { adminToken, slug, secret } = await createServiceFixture(app);

    const fromProm = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({ eventId: 'src-1', title: 'High CPU', source: 'prometheus' }),
    );
    const fromCw = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({ eventId: 'src-2', title: 'High CPU', source: 'cloudwatch' }),
    );

    expect(fromProm.body.data.id).not.toBe(fromCw.body.data.id);

    const resolved = await request(app)
      .post(`/api/v1/alerts/${fromProm.body.data.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.status).toBe('resolved');

    const reopened = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({ eventId: 'src-3', title: 'High CPU', source: 'prometheus' }),
    );
    expect(reopened.status).toBe(201);
    expect(reopened.body.data.id).not.toBe(fromProm.body.data.id);
    expect(reopened.body.data.count).toBe(1);
    expect(reopened.body.data.status).toBe('open');
  });

  it('enforces RBAC on resolve and returns 409 when already resolved', async () => {
    const app = createTestApp();
    const { slug, secret } = await createServiceFixture(app);
    const viewer = await createUser('viewer');
    const member = await createUser('member');

    const alertRes = await postAlert(app, slug, secret, makeAlertPayload({ eventId: 'rbac-1' }));
    const id = alertRes.body.data.id as string;

    const viewerRes = await request(app)
      .post(`/api/v1/alerts/${id}/resolve`)
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(viewerRes.status).toBe(403);
    expect(viewerRes.body.error.code).toBe('FORBIDDEN');

    const memberRes = await request(app)
      .post(`/api/v1/alerts/${id}/resolve`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(memberRes.status).toBe(200);
    expect(memberRes.body.data.status).toBe('resolved');
    expect(typeof memberRes.body.data.resolvedAt).toBe('string');

    const twiceRes = await request(app)
      .post(`/api/v1/alerts/${id}/resolve`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(twiceRes.status).toBe(409);
    expect(twiceRes.body.error.code).toBe('CONFLICT');
  });

  it('filters and paginates GET /api/v1/alerts sorted by lastSeenAt desc', async () => {
    const app = createTestApp();
    const { adminToken, serviceId, slug, secret } = await createServiceFixture(app);

    await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({
        eventId: 'p1',
        title: 'Alpha',
        severity: 'low',
        firedAt: '2026-01-10T10:00:00.000Z',
      }),
    );
    const a2 = await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({
        eventId: 'p2',
        title: 'Beta',
        severity: 'high',
        firedAt: '2026-01-10T11:00:00.000Z',
      }),
    );
    await postAlert(
      app,
      slug,
      secret,
      makeAlertPayload({
        eventId: 'p3',
        title: 'Gamma',
        severity: 'high',
        firedAt: '2026-01-10T12:00:00.000Z',
      }),
    );

    const filtered = await request(app)
      .get(`/api/v1/alerts?serviceId=${serviceId}&status=open&severity=high`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data).toHaveLength(2);
    expect(filtered.body.data[0].title).toBe('Gamma');

    const page1 = await request(app)
      .get('/api/v1/alerts?limit=2')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(page1.body.data).toHaveLength(2);
    expect(typeof page1.body.meta.nextCursor).toBe('string');

    const page2 = await request(app)
      .get(`/api/v1/alerts?limit=2&cursor=${page1.body.meta.nextCursor}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.data[0].title).toBe('Alpha');
    expect(page2.body.meta.nextCursor).toBeNull();

    const byId = await request(app)
      .get(`/api/v1/alerts/${a2.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byId.status).toBe(200);
    expect(byId.body.data.title).toBe('Beta');
  });

  it.each([
    ['empty title', { title: '' }],
    ['title too long', { title: 't'.repeat(201) }],
    ['invalid severity', { severity: 'urgent' }],
    ['empty source', { source: '' }],
    ['message too long', { message: 'm'.repeat(501) }],
    [
      'more than 10 labels',
      {
        labels: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, 'v'])),
      },
    ],
    ['label key too long', { labels: { ['k'.repeat(61)]: 'v' } }],
    ['label value too long', { labels: { env: 'v'.repeat(121) } }],
    ['firedAt far in future', { firedAt: new Date(Date.now() + 5 * 60_000).toISOString() }],
    ['unknown extra field', { extra: 1 }],
  ])('rejects invalid alert payload: %s', async (_label, override) => {
    const app = createTestApp();
    const { slug, secret } = await createServiceFixture(app);

    const res = await postAlert(app, slug, secret, makeAlertPayload(override));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
