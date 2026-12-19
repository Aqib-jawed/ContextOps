import bcrypt from 'bcryptjs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../tests/helpers';
import { signPayload } from '../lib/hmac';
import { signAccessToken } from '../lib/jwt';
import { createLogger } from '../lib/logger';
import type { Role } from '../lib/roles';
import { AlertModel } from '../modules/alerts/alerts.model';
import { CounterModel } from '../modules/incidents/counter.model';
import { IncidentModel } from '../modules/incidents/incidents.model';
import { ServiceModel } from '../modules/services/services.model';
import { UserModel } from '../modules/users/users.model';
import { WebhookDeliveryModel } from '../modules/webhooks/webhook-delivery.model';
import { runEscalationTick } from './escalation';
import { createOverlapGuardedRunner } from './scheduler';

const BASE_TIME = new Date('2026-01-10T12:00:00.000Z');
const silentLogger = createLogger({ level: 'silent', nodeEnv: 'test' });

function plusMinutes(minutes: number): Date {
  return new Date(BASE_TIME.getTime() + minutes * 60_000);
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
  return {
    id: user._id.toString(),
    token: signAccessToken({ sub: user._id.toString(), role }, config.JWT_SECRET, '1h'),
  };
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
      owner: 'Platform',
      tier: 1,
      isPublic: true,
    });

  return {
    id: res.body.data.id as string,
    slug: res.body.data.slug as string,
    secret: res.body.data.webhookSecret as string,
  };
}

async function openIncident(
  app: ReturnType<typeof createTestApp>,
  slug: string,
  secret: string,
  eventId: string,
  firedAt: Date = BASE_TIME,
) {
  const raw = JSON.stringify({
    eventId,
    title: 'Production outage',
    severity: 'high',
    source: 'prometheus',
    firedAt: firedAt.toISOString(),
  });
  const ts = Math.floor(Date.now() / 1000);
  const sig = `v1=${signPayload(secret, ts, raw)}`;
  const res = await request(app)
    .post(`/api/v1/webhooks/${slug}/alerts`)
    .set('Content-Type', 'application/json')
    .set('X-ContextOps-Timestamp', String(ts))
    .set('X-ContextOps-Signature', sig)
    .send(raw);

  return res.body.data.incidentId as string;
}

describe('escalation scheduler & policies', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await Promise.all([
      IncidentModel.deleteMany({}).exec(),
      CounterModel.deleteMany({}).exec(),
      AlertModel.deleteMany({}).exec(),
      WebhookDeliveryModel.deleteMany({}).exec(),
      ServiceModel.deleteMany({}).exec(),
      UserModel.deleteMany({}).exec(),
    ]);
  });

  it('escalates at due time, is idempotent, handles parallel ticks, and exhausts to null', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const svc = await createService(app, admin.token, 'payments-api');
    const incidentId = await openIncident(app, svc.slug, svc.secret, 'esc-1', BASE_TIME);

    // Before due time (default step 1 = 5 min)
    expect(await runEscalationTick(plusMinutes(4), silentLogger)).toBe(0);

    // Two parallel ticks at due time escalate exactly once to level 1
    const [r1, r2] = await Promise.all([
      runEscalationTick(plusMinutes(5), silentLogger),
      runEscalationTick(plusMinutes(5), silentLogger),
    ]);
    expect(r1 + r2).toBe(1);

    // Second tick at same `now` does nothing
    expect(await runEscalationTick(plusMinutes(5), silentLogger)).toBe(0);

    const afterLevel1 = await IncidentModel.findById(incidentId).lean().exec();
    expect(afterLevel1?.escalationLevel).toBe(1);
    expect(afterLevel1?.nextEscalationAt?.toISOString()).toBe(plusMinutes(15).toISOString());

    const esc1Entry = afterLevel1?.timeline.find((e) => e.type === 'escalated');
    expect(esc1Entry).toMatchObject({
      type: 'escalated',
      message: 'Escalated to member (simulated notification)',
      public: false,
      meta: { level: 1, notifyRole: 'member' },
    });

    // Final step (15 min) exhausts nextEscalationAt to null
    expect(await runEscalationTick(plusMinutes(15), silentLogger)).toBe(1);
    const afterLevel2 = await IncidentModel.findById(incidentId).lean().exec();
    expect(afterLevel2?.escalationLevel).toBe(2);
    expect(afterLevel2?.nextEscalationAt).toBeNull();
    expect(afterLevel2?.timeline.filter((e) => e.type === 'escalated')).toHaveLength(2);
    expect(await runEscalationTick(plusMinutes(60), silentLogger)).toBe(0);
  });

  it('never escalates acknowledged or resolved incidents (and clears nextEscalationAt)', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const member = await createUser('member');
    const svcAck = await createService(app, admin.token, 'svc-ack');
    const svcRes = await createService(app, admin.token, 'svc-res');

    const ackId = await openIncident(app, svcAck.slug, svcAck.secret, 'esc-ack', BASE_TIME);
    const resId = await openIncident(app, svcRes.slug, svcRes.secret, 'esc-res', BASE_TIME);

    const ackResp = await request(app)
      .post(`/api/v1/incidents/${ackId}/ack`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(ackResp.body.data.nextEscalationAt).toBeNull();

    const resolveResp = await request(app)
      .post(`/api/v1/incidents/${resId}/resolve`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(resolveResp.body.data.nextEscalationAt).toBeNull();

    expect(await runEscalationTick(plusMinutes(60), silentLogger)).toBe(0);
  });

  it('honours custom service escalation policy', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const svc = await createService(app, admin.token, 'custom-svc');

    const policyRes = await request(app)
      .put(`/api/v1/services/${svc.id}/escalation-policy`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        steps: [
          { afterMinutes: 2, notifyRole: 'member' },
          { afterMinutes: 10, notifyRole: 'admin' },
          { afterMinutes: 30, notifyRole: 'admin' },
        ],
      });
    expect(policyRes.status).toBe(200);

    const incId = await openIncident(app, svc.slug, svc.secret, 'esc-custom', BASE_TIME);
    const initial = await IncidentModel.findById(incId).lean().exec();
    expect(initial?.nextEscalationAt?.toISOString()).toBe(plusMinutes(2).toISOString());

    expect(await runEscalationTick(plusMinutes(1), silentLogger)).toBe(0);
    expect(await runEscalationTick(plusMinutes(2), silentLogger)).toBe(1);
    const after1 = await IncidentModel.findById(incId).lean().exec();
    expect(after1?.nextEscalationAt?.toISOString()).toBe(plusMinutes(10).toISOString());
  });

  it('validates escalation policy payload and enforces admin RBAC', async () => {
    const app = createTestApp();
    const admin = await createUser('admin');
    const member = await createUser('member');
    const svc = await createService(app, admin.token, 'policy-svc');

    const forbidden = await request(app)
      .put(`/api/v1/services/${svc.id}/escalation-policy`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ steps: [{ afterMinutes: 5, notifyRole: 'member' }] });
    expect(forbidden.status).toBe(403);

    const invalidCases = [
      { steps: [] },
      {
        steps: [
          { afterMinutes: 10, notifyRole: 'member' },
          { afterMinutes: 10, notifyRole: 'admin' },
        ],
      },
      {
        steps: [
          { afterMinutes: 15, notifyRole: 'member' },
          { afterMinutes: 5, notifyRole: 'admin' },
        ],
      },
      {
        steps: [
          { afterMinutes: 1, notifyRole: 'member' },
          { afterMinutes: 2, notifyRole: 'member' },
          { afterMinutes: 3, notifyRole: 'member' },
          { afterMinutes: 4, notifyRole: 'admin' },
          { afterMinutes: 5, notifyRole: 'admin' },
          { afterMinutes: 6, notifyRole: 'admin' },
        ],
      },
      { steps: [{ afterMinutes: 5, notifyRole: 'viewer' }] },
      { steps: [{ afterMinutes: 0, notifyRole: 'member' }] },
    ];

    for (const payload of invalidCases) {
      const res = await request(app)
        .put(`/api/v1/services/${svc.id}/escalation-policy`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('skips overlapping ticks with the scheduler overlap guard', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowTick = vi.fn(async () => {
      await gate;
      return 1;
    });

    const runGuarded = createOverlapGuardedRunner(slowTick, silentLogger);

    const first = runGuarded();
    const skipped = await runGuarded();

    expect(skipped).toBe(false);
    expect(slowTick).toHaveBeenCalledTimes(1);

    release?.();
    expect(await first).toBe(true);

    // After completion, subsequent ticks run again.
    expect(await runGuarded()).toBe(true);
    expect(slowTick).toHaveBeenCalledTimes(2);
  });
});
