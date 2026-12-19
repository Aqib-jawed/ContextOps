import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runEscalationTick } from '../../src/jobs/escalation';
import { signPayload } from '../../src/lib/hmac';
import { AlertModel } from '../../src/modules/alerts/alerts.model';
import { DeploymentModel } from '../../src/modules/deployments/deployments.model';
import { CounterModel } from '../../src/modules/incidents/counter.model';
import { IncidentModel } from '../../src/modules/incidents/incidents.model';
import { ServiceModel } from '../../src/modules/services/services.model';
import { UserModel } from '../../src/modules/users/users.model';
import { WebhookDeliveryModel } from '../../src/modules/webhooks/webhook-delivery.model';
import { connectTestDb, createTestApp, disconnectTestDb, request } from '../helpers';

function signWebhookRequest(secret: string, body: unknown, timestampSec: number) {
  const rawBody = JSON.stringify(body);
  const signature = signPayload(secret, String(timestampSec), rawBody);
  return {
    rawBody,
    timestampHeader: String(timestampSec),
    signatureHeader: `v1=${signature}`,
  };
}

async function registerAndPromote(
  app: Express,
  name: string,
  email: string,
  role: 'admin' | 'member',
) {
  const reg = await request(app)
    .post('/api/v1/auth/register')
    .send({ name, email, password: 'Password123' })
    .expect(201);

  await UserModel.findByIdAndUpdate(reg.body.data.user.id, { role }).exec();

  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'Password123' })
    .expect(200);

  return {
    id: login.body.data.user.id as string,
    email,
    token: login.body.data.token as string,
  };
}

describe('E2E cascade (signed webhooks -> dedupe -> incident -> correlation -> escalation -> status -> MTTR)', () => {
  let app: Express;

  beforeAll(async () => {
    await connectTestDb();
    app = createTestApp();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      ServiceModel.deleteMany({}),
      DeploymentModel.deleteMany({}),
      AlertModel.deleteMany({}),
      IncidentModel.deleteMany({}),
      WebhookDeliveryModel.deleteMany({}),
      CounterModel.deleteMany({}),
    ]);
  });

  it('runs the full incident lifecycle end to end with real signed HTTP webhooks', async () => {
    const admin = await registerAndPromote(app, 'Admin User', 'admin@example.com', 'admin');
    const member = await registerAndPromote(app, 'Member User', 'member@example.com', 'member');

    // 1. Create payments-api and checkout-api (depends on payments-api).
    const paymentsRes = await request(app)
      .post('/api/v1/services')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Payments API',
        slug: 'payments-api',
        description: 'Handles card charges',
        repoUrl: 'https://github.com/example/payments-api',
        owner: 'Payments Team',
        tier: 1,
        isPublic: true,
        dependsOn: [],
      })
      .expect(201);

    const paymentsId = paymentsRes.body.data.id as string;
    const paymentsSecret = paymentsRes.body.data.webhookSecret as string;
    expect(paymentsSecret).toMatch(/^whsec_/);

    const checkoutRes = await request(app)
      .post('/api/v1/services')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Checkout API',
        slug: 'checkout-api',
        description: 'Orchestrates checkout',
        repoUrl: 'https://github.com/example/checkout-api',
        owner: 'Checkout Team',
        tier: 1,
        isPublic: true,
        dependsOn: [paymentsId],
      })
      .expect(201);

    const checkoutSecret = checkoutRes.body.data.webhookSecret as string;
    expect(checkoutSecret).toMatch(/^whsec_/);

    // 2. Send a signed production deploy to payments-api 4 minutes ago.
    const now = new Date();
    const nowSec = Math.floor(now.getTime() / 1000);
    const deployedAt = new Date(now.getTime() - 4 * 60_000).toISOString();

    const deploySigned = signWebhookRequest(
      paymentsSecret,
      {
        eventId: 'e2e-deploy-payments-1',
        env: 'production',
        version: '2.9.9',
        commitSha: 'deadbeef1234',
        author: 'Alice',
        message: 'Timeout refactor',
        status: 'success',
        deployedAt,
      },
      nowSec,
    );

    const deployRes = await request(app)
      .post('/api/v1/webhooks/payments-api/deployments')
      .set('Content-Type', 'application/json')
      .set('X-ContextOps-Timestamp', deploySigned.timestampHeader)
      .set('X-ContextOps-Signature', deploySigned.signatureHeader)
      .send(deploySigned.rawBody)
      .expect(201);

    const deploymentId = deployRes.body.data.id as string;

    // 3. Send a burst of 25 near-duplicate signed alerts to checkout-api.
    const firstFiredAt = new Date(now.getTime() - 10_000);
    for (let i = 0; i < 25; i += 1) {
      const firedAt = new Date(firstFiredAt.getTime() + i * 200).toISOString();
      const alertSigned = signWebhookRequest(
        checkoutSecret,
        {
          eventId: `e2e-alert-${i}`,
          title: `Upstream payment latency ${450 + i * 10}ms exceeded SLA`,
          severity: 'high',
          source: 'e2e-monitor',
          message: 'Internal stack detail should stay private',
          labels: { env: 'production' },
          firedAt,
        },
        nowSec,
      );

      await request(app)
        .post('/api/v1/webhooks/checkout-api/alerts')
        .set('Content-Type', 'application/json')
        .set('X-ContextOps-Timestamp', alertSigned.timestampHeader)
        .set('X-ContextOps-Signature', alertSigned.signatureHeader)
        .send(alertSigned.rawBody)
        .expect(i === 0 ? 201 : 200);
    }

    // 4. Assert exactly ONE deduped alert (count 25) and ONE active incident.
    const alertsList = await request(app)
      .get('/api/v1/alerts')
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);

    expect(alertsList.body.data).toHaveLength(1);
    expect(alertsList.body.data[0].count).toBe(25);

    const incidentsList = await request(app)
      .get('/api/v1/incidents?active=true')
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);

    expect(incidentsList.body.data).toHaveLength(1);
    const incidentId = incidentsList.body.data[0].id as string;
    const incidentCode = incidentsList.body.data[0].code as string;

    const detailRes = await request(app)
      .get(`/api/v1/incidents/${incidentCode}`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);

    const incident = detailRes.body.data;
    expect(incident.suspectedChanges.length).toBeGreaterThanOrEqual(1);
    expect(incident.suspectedChanges[0].deploymentId).toBe(deploymentId);
    expect(incident.suspectedChanges[0].serviceId).toBe(paymentsId);
    expect(incident.suspectedChanges[0].reasons.join(' ')).toMatch(/1 hop upstream/i);
    expect(incident.suspectedChanges[0].reasons.join(' ')).toMatch(/Alice/);

    // 5. Escalation tick at startedAt + 6 minutes escalates to level 1.
    const startedAtMs = new Date(incident.startedAt as string).getTime();
    const escalated = await runEscalationTick(new Date(startedAtMs + 6 * 60_000));
    expect(escalated).toBe(1);

    const afterEsc = await request(app)
      .get(`/api/v1/incidents/${incidentCode}`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(afterEsc.body.data.escalationLevel).toBe(1);
    expect(
      afterEsc.body.data.timeline.some((entry: { type: string }) => entry.type === 'escalated'),
    ).toBe(true);

    // 6. Member ack stops further escalation.
    const ackRes = await request(app)
      .post(`/api/v1/incidents/${incidentId}/ack`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(ackRes.body.data.status).toBe('acknowledged');
    expect(ackRes.body.data.nextEscalationAt).toBeNull();

    const escalatedAfterAck = await runEscalationTick(new Date(startedAtMs + 30 * 60_000));
    expect(escalatedAfterAck).toBe(0);

    // Add a private update to verify public status privacy.
    await request(app)
      .post(`/api/v1/incidents/${incidentId}/updates`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ message: 'PRIVATE_DEBUG_NOTE_DO_NOT_LEAK', public: false })
      .expect(200);

    // 7. Public status shows degraded and leaks no private fields.
    const statusDegraded = await request(app).get('/api/v1/public/status').expect(200);
    expect(statusDegraded.body.data.status).toBe('degraded');
    expect(statusDegraded.body.data.activeIncidents).toHaveLength(1);
    expect(statusDegraded.body.data.activeIncidents[0].title).toBe(
      'Checkout API: degraded performance',
    );
    const degradedJson = JSON.stringify(statusDegraded.body);
    expect(degradedJson).not.toContain('PRIVATE_DEBUG_NOTE_DO_NOT_LEAK');
    expect(degradedJson).not.toContain('Upstream payment latency');
    expect(degradedJson).not.toContain(admin.email);
    expect(degradedJson).not.toContain(member.email);
    expect(degradedJson).not.toContain(paymentsSecret);
    expect(degradedJson).not.toContain(checkoutSecret);
    expect(degradedJson).not.toContain(member.id);

    // 8. Member resolves incident -> public status returns healthy.
    const resolveRes = await request(app)
      .post(`/api/v1/incidents/${incidentId}/resolve`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ message: 'Rolled back payments-api' })
      .expect(200);
    expect(resolveRes.body.data.status).toBe('resolved');
    expect(resolveRes.body.data.active).toBe(false);

    const statusHealthy = await request(app).get('/api/v1/public/status').expect(200);
    expect(statusHealthy.body.data.status).toBe('healthy');
    expect(statusHealthy.body.data.activeIncidents).toHaveLength(0);

    // 9. Dashboard MTTR is non-null.
    const dashRes = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
    expect(dashRes.body.data.mttrMinutes30d).not.toBeNull();
    expect(typeof dashRes.body.data.mttrMinutes30d).toBe('number');
  });
});
