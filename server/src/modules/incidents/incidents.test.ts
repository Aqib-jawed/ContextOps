import bcrypt from 'bcryptjs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../../tests/helpers';
import { signPayload } from '../../lib/hmac';
import { signAccessToken } from '../../lib/jwt';
import type { Role } from '../../lib/roles';
import { AlertModel } from '../alerts/alerts.model';
import { DeploymentModel } from '../deployments/deployments.model';
import { ServiceModel } from '../services/services.model';
import { UserModel } from '../users/users.model';
import { WebhookDeliveryModel } from '../webhooks/webhook-delivery.model';
import { CounterModel } from './counter.model';
import { IncidentModel } from './incidents.model';

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

async function createUser(role: Role, emailPrefix: string = role) {
  const config = createTestConfig();
  const passwordHash = await bcrypt.hash('Password123', config.BCRYPT_ROUNDS);
  const user = await UserModel.create({
    name: `${emailPrefix} user`,
    email: `${emailPrefix}@example.com`,
    passwordHash,
    role,
  });
  const id = user._id.toString();
  const token = signAccessToken({ sub: id, role }, config.JWT_SECRET, '1h');
  return { id, token };
}

async function createService(
  app: ReturnType<typeof createTestApp>,
  adminToken: string,
  slug: string,
) {
  const res = await request(app)
    .post('/api/v1/services')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: `Service ${slug}`,
      slug,
      repoUrl: `https://github.com/contextops/${slug}`,
      owner: 'Platform Team',
      tier: 1,
      isPublic: true,
    });

  return {
    serviceId: res.body.data.id as string,
    slug: res.body.data.slug as string,
    secret: res.body.data.webhookSecret as string,
  };
}

function sendAlert(
  app: ReturnType<typeof createTestApp>,
  slug: string,
  secret: string,
  payload: Record<string, unknown>,
) {
  const raw = JSON.stringify({
    source: 'prometheus',
    firedAt: new Date(Date.now() - 10_000).toISOString(),
    ...payload,
  });
  const ts = nowSeconds();
  const sig = `v1=${signPayload(secret, ts, raw)}`;
  return request(app)
    .post(`/api/v1/webhooks/${slug}/alerts`)
    .set('Content-Type', 'application/json')
    .set('X-ContextOps-Timestamp', String(ts))
    .set('X-ContextOps-Signature', sig)
    .send(raw);
}

describe('incidents engine', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await Promise.all([
      IncidentModel.deleteMany({}).exec(),
      CounterModel.deleteMany({}).exec(),
      AlertModel.deleteMany({}).exec(),
      DeploymentModel.deleteMany({}).exec(),
      WebhookDeliveryModel.deleteMany({}).exec(),
      ServiceModel.deleteMany({}).exec(),
      UserModel.deleteMany({}).exec(),
    ]);
  });

  it('ignores alerts below threshold and opens one incident at or above threshold', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const svc = await createService(app, admin.token, 'checkout-api');

    const medRes = await sendAlert(app, svc.slug, svc.secret, {
      eventId: 'e1',
      title: 'Minor latency bump',
      severity: 'medium',
    });
    expect(medRes.status).toBe(201);
    expect(medRes.body.data.incidentId).toBeNull();
    expect(await IncidentModel.countDocuments({}).exec()).toBe(0);

    const firstSeenAt = '2026-01-10T10:00:00.000Z';
    const highRes = await sendAlert(app, svc.slug, svc.secret, {
      eventId: 'e2',
      title: 'Checkout error rate critical',
      severity: 'high',
      firedAt: firstSeenAt,
    });
    expect(highRes.status).toBe(201);
    expect(typeof highRes.body.data.incidentId).toBe('string');

    const incRes = await request(app)
      .get('/api/v1/incidents/INC-0001')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(incRes.status).toBe(200);
    expect(incRes.body.data).toMatchObject({
      number: 1,
      code: 'INC-0001',
      serviceId: svc.serviceId,
      status: 'open',
      active: true,
      severity: 'high',
      startedAt: firstSeenAt,
      escalationLevel: 0,
      nextEscalationAt: new Date(new Date(firstSeenAt).getTime() + 5 * 60_000).toISOString(),
      service: { id: svc.serviceId, name: 'Service checkout-api', slug: 'checkout-api' },
    });
    expect(incRes.body.data.timeline[0].type).toBe('incident_opened');
  });

  it('creates exactly one active incident with all 20 alerts attached under parallel burst', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const svc = await createService(app, admin.token, 'payments-api');

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        sendAlert(app, svc.slug, svc.secret, {
          eventId: `burst-${i}`,
          title: `Distinct failure mode ${String.fromCharCode(65 + (i % 26))}-${
            i === 0
              ? 'alpha'
              : `mode${String(i)
                  .padStart(2, '0')
                  .replace(/\d/g, (d) => 'abcdefghij'[Number(d)] ?? d)}`
          }`,
          severity: 'high',
        }),
      ),
    );

    expect(responses.every((r) => r.status === 201)).toBe(true);

    const incidents = await IncidentModel.find({ serviceId: svc.serviceId, active: true })
      .lean()
      .exec();
    expect(incidents).toHaveLength(1);

    const attachedAlerts = await AlertModel.find({ incidentId: incidents[0]?._id }).lean().exec();
    expect(attachedAlerts).toHaveLength(20);
  });

  it('attaches subsequent lower-severity alerts and bumps severity on higher ones', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const svc = await createService(app, admin.token, 'api-gateway');

    await sendAlert(app, svc.slug, svc.secret, {
      eventId: 'a1',
      title: 'Gateway timeout spike',
      severity: 'high',
    });
    await sendAlert(app, svc.slug, svc.secret, {
      eventId: 'a2',
      title: 'Gateway cache miss warning',
      severity: 'low',
    });
    await sendAlert(app, svc.slug, svc.secret, {
      eventId: 'a3',
      title: 'Gateway total outage',
      severity: 'critical',
    });

    const incRes = await request(app)
      .get('/api/v1/incidents/INC-0001')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(incRes.body.data.severity).toBe('critical');
    const types = (incRes.body.data.timeline as Array<{ type: string }>).map((e) => e.type);
    expect(types).toContain('incident_opened');
    expect(types).toContain('alert_attached');
    expect(types).toContain('severity_changed');
  });

  it('handles ack, double-ack 409, resolve from open/ack, double-resolve 409, and parallel race', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const member = await createUser('member');
    const svcA = await createService(app, admin.token, 'svc-a');
    const svcB = await createService(app, admin.token, 'svc-b');
    const svcC = await createService(app, admin.token, 'svc-c');

    // Incident A: ack -> ack (409) -> assign -> update -> resolve -> resolve (409)
    await sendAlert(app, svcA.slug, svcA.secret, {
      eventId: 'a1',
      title: 'Alpha down',
      severity: 'high',
    });
    const incA = (
      await request(app)
        .get('/api/v1/incidents/INC-0001')
        .set('Authorization', `Bearer ${member.token}`)
    ).body.data;

    const ack1 = await request(app)
      .post(`/api/v1/incidents/${incA.id}/ack`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(ack1.status).toBe(200);
    expect(ack1.body.data.status).toBe('acknowledged');
    expect(ack1.body.data.assigneeId).toBe(member.id);
    expect(ack1.body.data.nextEscalationAt).toBeNull();

    const ack2 = await request(app)
      .post(`/api/v1/incidents/${incA.id}/ack`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(ack2.status).toBe(409);
    expect(ack2.body.error.code).toBe('INVALID_TRANSITION');

    const updateRes = await request(app)
      .post(`/api/v1/incidents/${incA.id}/updates`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ message: 'Investigating upstream timeout', public: true });
    expect(updateRes.status).toBe(200);

    const assignRes = await request(app)
      .patch(`/api/v1/incidents/${incA.id}/assignee`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ assigneeId: admin.id });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.data.assigneeId).toBe(admin.id);

    const resolveA = await request(app)
      .post(`/api/v1/incidents/${incA.id}/resolve`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ message: 'Rolled back release' });
    expect(resolveA.status).toBe(200);
    expect(resolveA.body.data.status).toBe('resolved');
    expect(resolveA.body.data.active).toBe(false);

    const timelineTypes = (resolveA.body.data.timeline as Array<{ type: string }>).map(
      (e) => e.type,
    );
    expect(timelineTypes).toEqual([
      'incident_opened',
      'suspects_updated',
      'acknowledged',
      'update',
      'assigned',
      'resolved',
    ]);

    const resolveAgain = await request(app)
      .post(`/api/v1/incidents/${incA.id}/resolve`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(resolveAgain.status).toBe(409);
    expect(resolveAgain.body.error.code).toBe('INVALID_TRANSITION');

    // Incident B: resolve directly from open
    await sendAlert(app, svcB.slug, svcB.secret, {
      eventId: 'b1',
      title: 'Beta down',
      severity: 'critical',
    });
    const incB = (
      await request(app)
        .get('/api/v1/incidents/INC-0002')
        .set('Authorization', `Bearer ${member.token}`)
    ).body.data;
    const resolveOpen = await request(app)
      .post(`/api/v1/incidents/${incB.id}/resolve`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(resolveOpen.status).toBe(200);
    expect(resolveOpen.body.data.status).toBe('resolved');

    // Incident C: parallel ack + resolve race always ends resolved
    await sendAlert(app, svcC.slug, svcC.secret, {
      eventId: 'c1',
      title: 'Gamma down',
      severity: 'high',
    });
    const incC = (
      await request(app)
        .get('/api/v1/incidents/INC-0003')
        .set('Authorization', `Bearer ${member.token}`)
    ).body.data;

    const [raceAck, raceResolve] = await Promise.all([
      request(app)
        .post(`/api/v1/incidents/${incC.id}/ack`)
        .set('Authorization', `Bearer ${member.token}`),
      request(app)
        .post(`/api/v1/incidents/${incC.id}/resolve`)
        .set('Authorization', `Bearer ${member.token}`),
    ]);
    expect(raceResolve.status).toBe(200);
    expect([200, 409]).toContain(raceAck.status);

    const finalC = await IncidentModel.findById(incC.id).lean().exec();
    expect(finalC?.status).toBe('resolved');
    expect(finalC?.active).toBe(false);
  });

  it('resolves attached alerts and opens a new numbered incident for subsequent alerts', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const svc = await createService(app, admin.token, 'inventory-api');

    const a1 = await sendAlert(app, svc.slug, svc.secret, {
      eventId: 'i1',
      title: 'Stock lock contention',
      severity: 'high',
    });
    const inc1Id = a1.body.data.incidentId as string;

    // Cannot delete service while incident is active
    const blockedDelete = await request(app)
      .delete(`/api/v1/services/${svc.serviceId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(blockedDelete.status).toBe(409);
    expect(blockedDelete.body.error.code).toBe('CONFLICT');

    await request(app)
      .post(`/api/v1/incidents/${inc1Id}/resolve`)
      .set('Authorization', `Bearer ${admin.token}`);

    const alertAfterResolve = await AlertModel.findById(a1.body.data.id).lean().exec();
    expect(alertAfterResolve?.status).toBe('resolved');

    // New alert opens INC-0002
    const a2 = await sendAlert(app, svc.slug, svc.secret, {
      eventId: 'i2',
      title: 'Stock lock contention again',
      severity: 'critical',
    });
    const inc2Id = a2.body.data.incidentId as string;
    expect(inc2Id).not.toBe(inc1Id);

    const inc2 = await request(app)
      .get(`/api/v1/incidents/${inc2Id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(inc2.body.data.code).toBe('INC-0002');
    expect(inc2.body.data.active).toBe(true);
  });

  it('enforces RBAC and supports list filters with batched service summaries', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const viewer = await createUser('viewer');
    const svc = await createService(app, admin.token, 'web-app');

    const alertRes = await sendAlert(app, svc.slug, svc.secret, {
      eventId: 'r1',
      title: 'Frontend outage',
      severity: 'critical',
    });
    const incId = alertRes.body.data.incidentId as string;

    expect(
      (
        await request(app)
          .post(`/api/v1/incidents/${incId}/ack`)
          .set('Authorization', `Bearer ${viewer.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/incidents/${incId}/resolve`)
          .set('Authorization', `Bearer ${viewer.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/incidents/${incId}/updates`)
          .set('Authorization', `Bearer ${viewer.token}`)
          .send({ message: 'hi' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/incidents/${incId}/assignee`)
          .set('Authorization', `Bearer ${viewer.token}`)
          .send({ assigneeId: null })
      ).status,
    ).toBe(403);

    const listRes = await request(app)
      .get(`/api/v1/incidents?status=open&severity=critical&serviceId=${svc.serviceId}&active=true`)
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].service).toEqual({
      id: svc.serviceId,
      name: 'Service web-app',
      slug: 'web-app',
    });
  });

  describe('correlation integration', () => {
    function sendDeploy(
      app: ReturnType<typeof createTestApp>,
      slug: string,
      secret: string,
      payload: Record<string, unknown>,
    ) {
      const raw = JSON.stringify({
        env: 'production',
        status: 'success',
        version: '1.0.0',
        author: 'Aqib',
        commitSha: 'abc1234567',
        ...payload,
      });
      const ts = nowSeconds();
      const sig = `v1=${signPayload(secret, ts, raw)}`;
      return request(app)
        .post(`/api/v1/webhooks/${slug}/deployments`)
        .set('Content-Type', 'application/json')
        .set('X-ContextOps-Timestamp', String(ts))
        .set('X-ContextOps-Signature', sig)
        .send(raw);
    }

    it('auto-computes enriched suspects on incident creation and updates on recompute', async () => {
      const app = createTestApp();
      const admin = await createUser('admin');
      const member = await createUser('member');
      const viewer = await createUser('viewer');

      // checkout-api depends on payments-api
      const payments = await createService(app, admin.token, 'payments-api');
      const checkoutRes = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          name: 'Service checkout-api',
          slug: 'checkout-api',
          repoUrl: 'https://github.com/contextops/checkout-api',
          owner: 'Checkout Team',
          tier: 1,
          isPublic: true,
          dependsOn: [payments.serviceId],
        });
      const checkout = {
        serviceId: checkoutRes.body.data.id as string,
        slug: checkoutRes.body.data.slug as string,
        secret: checkoutRes.body.data.webhookSecret as string,
      };

      const incidentTime = new Date(Date.now() - 10_000);
      const olderDep = await sendDeploy(app, payments.slug, payments.secret, {
        eventId: 'dep-old',
        version: '2.1.0',
        commitSha: '1111111abc',
        author: 'Alice',
        deployedAt: new Date(incidentTime.getTime() - 20 * 60_000).toISOString(),
      });
      expect(olderDep.status).toBe(201);

      const alertRes = await sendAlert(app, checkout.slug, checkout.secret, {
        eventId: 'inc-corr-1',
        title: 'Checkout 500 spike',
        severity: 'high',
        firedAt: incidentTime.toISOString(),
      });
      const incId = alertRes.body.data.incidentId as string;

      const incRes = await request(app)
        .get(`/api/v1/incidents/${incId}`)
        .set('Authorization', `Bearer ${viewer.token}`);
      expect(incRes.status).toBe(200);
      expect(incRes.body.data.algorithmVersion).toBe('corr-v1');
      expect(typeof incRes.body.data.suspectsComputedAt).toBe('string');
      expect(incRes.body.data.suspectedChanges).toHaveLength(1);
      expect(incRes.body.data.suspectedChanges[0]).toMatchObject({
        deploymentId: olderDep.body.data.id,
        serviceId: payments.serviceId,
        deployment: {
          version: '2.1.0',
          commitSha: '1111111abc',
          author: 'Alice',
        },
        service: {
          id: payments.serviceId,
          slug: 'payments-api',
        },
      });
      expect((incRes.body.data.timeline as Array<{ type: string }>).map((t) => t.type)).toContain(
        'suspects_updated',
      );

      // RBAC: viewer cannot recompute
      const viewerRecompute = await request(app)
        .post(`/api/v1/incidents/${incId}/suspects/recompute`)
        .set('Authorization', `Bearer ${viewer.token}`);
      expect(viewerRecompute.status).toBe(403);

      // A newer deploy on checkout-api itself arrives later (backdated before startedAt)
      const newerDep = await sendDeploy(app, checkout.slug, checkout.secret, {
        eventId: 'dep-new',
        version: '3.0.0',
        commitSha: '2222222def',
        author: 'Bob',
        deployedAt: new Date(incidentTime.getTime() - 5 * 60_000).toISOString(),
      });
      expect(newerDep.status).toBe(201);

      const recomputeRes = await request(app)
        .post(`/api/v1/incidents/${incId}/suspects/recompute`)
        .set('Authorization', `Bearer ${member.token}`);
      expect(recomputeRes.status).toBe(200);
      expect(recomputeRes.body.data.suspectedChanges).toHaveLength(2);
      expect(recomputeRes.body.data.suspectedChanges[0].deploymentId).toBe(newerDep.body.data.id);
      expect(recomputeRes.body.data.suspectedChanges[0].deployment.author).toBe('Bob');
    });

    it('still opens an incident if correlation throws an error', async () => {
      const app = createTestApp();
      const admin = await createUser('admin');
      const svc = await createService(app, admin.token, 'resilient-api');

      vi.spyOn(DeploymentModel, 'find').mockImplementationOnce(() => {
        throw new Error('simulated correlation db error');
      });

      const alertRes = await sendAlert(app, svc.slug, svc.secret, {
        eventId: 'corr-fail-1',
        title: 'Service unavailable',
        severity: 'critical',
      });

      expect(alertRes.status).toBe(201);
      expect(typeof alertRes.body.data.incidentId).toBe('string');

      const inc = await IncidentModel.findById(alertRes.body.data.incidentId).lean().exec();
      expect(inc?.active).toBe(true);
      expect(inc?.suspectedChanges).toEqual([]);
    });
  });
});
