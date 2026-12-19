import SwaggerParser from '@apidevtools/swagger-parser';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../../tests/helpers';
import { AlertModel } from '../alerts/alerts.model';
import { DeploymentModel } from '../deployments/deployments.model';
import { OPENAPI_YAML_PATH } from '../docs/docs.routes';
import { CounterModel } from '../incidents/counter.model';
import { IncidentModel } from '../incidents/incidents.model';
import { ServiceModel } from '../services/services.model';
import { UserModel } from '../users/users.model';
import { WebhookDeliveryModel } from '../webhooks/webhook-delivery.model';
import { seedDatabase } from './seed.service';

const DEMO_PASSWORD = 'DemoPass123!';

async function loginAs(app: ReturnType<typeof createTestApp>, email: string) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: DEMO_PASSWORD });
  return res.body.data.token as string;
}

describe('seed, demo lab, and OpenAPI', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await Promise.all([
      IncidentModel.deleteMany({}).exec(),
      AlertModel.deleteMany({}).exec(),
      DeploymentModel.deleteMany({}).exec(),
      WebhookDeliveryModel.deleteMany({}).exec(),
      ServiceModel.deleteMany({}).exec(),
      UserModel.deleteMany({}).exec(),
      CounterModel.deleteMany({}).exec(),
    ]);
  });

  it('seeds idempotently when executed twice with zero active incidents', async () => {
    const config = createTestConfig({
      SEED_ADMIN_EMAIL: 'admin@contextops.dev',
      SEED_ADMIN_PASSWORD: DEMO_PASSWORD,
    });

    const first = await seedDatabase({ reset: true, config });
    expect(first.usersCount).toBe(3);
    expect(first.servicesCount).toBe(7);
    expect(first.deploymentsCount).toBe(40);
    expect(first.incidentsCount).toBe(3);
    expect(first.createdSecrets).toHaveLength(7);

    const second = await seedDatabase({ reset: false, config });
    expect(second.usersCount).toBe(3);
    expect(second.servicesCount).toBe(7);
    expect(second.deploymentsCount).toBe(40);
    expect(second.incidentsCount).toBe(3);
    expect(second.createdSecrets).toHaveLength(0);

    expect(await IncidentModel.countDocuments({ active: true }).exec()).toBe(0);
    const authSvc = await ServiceModel.findOne({ slug: 'auth-service' }).lean().exec();
    expect(authSvc?.isPublic).toBe(false);
  });

  it('returns 404 for all demo routes when DEMO_MODE is false', async () => {
    const config = createTestConfig({ DEMO_MODE: false });
    const app = createTestApp({ config });

    const paths = [
      '/api/v1/demo/scenarios/bad-deploy',
      '/api/v1/demo/scenarios/alert-storm',
      '/api/v1/demo/scenarios/full-cascade',
      '/api/v1/demo/scenarios/resolve-all',
      '/api/v1/demo/reset',
    ];

    for (const path of paths) {
      const res = await request(app).post(path).send({});
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });

  it('runs full-cascade producing one incident with payments-api deploy as suspect #1', async () => {
    const config = createTestConfig({
      DEMO_MODE: true,
      SEED_ADMIN_EMAIL: 'admin@contextops.dev',
      SEED_ADMIN_PASSWORD: DEMO_PASSWORD,
    });
    await seedDatabase({ reset: true, config });
    const app = createTestApp({ config });
    const memberToken = await loginAs(app, 'member@contextops.dev');

    const res = await request(app)
      .post('/api/v1/demo/scenarios/full-cascade')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({});

    expect(res.status).toBe(201);
    expect(res.body.data.signed).toBe(false);
    expect(res.body.data.note).toContain('bypasses HMAC');
    expect(res.body.data.storm.sentEvents).toBe(25);
    expect(res.body.data.storm.deduplicatedCount).toBe(25);
    expect(res.body.data.topSuspect).toBeTruthy();
    expect(res.body.data.topSuspect.deploymentId).toBe(res.body.data.deployment.id);
    expect(res.body.data.topSuspect.service.slug).toBe('payments-api');

    expect(await IncidentModel.countDocuments({ active: true }).exec()).toBe(1);
  });

  it('validates alert-storm count and collapses noisy alerts', async () => {
    const config = createTestConfig({
      DEMO_MODE: true,
      SEED_ADMIN_EMAIL: 'admin@contextops.dev',
      SEED_ADMIN_PASSWORD: DEMO_PASSWORD,
    });
    await seedDatabase({ reset: true, config });
    const app = createTestApp({ config });
    const memberToken = await loginAs(app, 'member@contextops.dev');

    expect(
      (
        await request(app)
          .post('/api/v1/demo/scenarios/alert-storm')
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ count: 0 })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/demo/scenarios/alert-storm')
          .set('Authorization', `Bearer ${memberToken}`)
          .send({ count: 101 })
      ).status,
    ).toBe(400);

    const okRes = await request(app)
      .post('/api/v1/demo/scenarios/alert-storm')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ serviceSlug: 'checkout-api', count: 12, severity: 'medium' });

    expect(okRes.status).toBe(201);
    expect(okRes.body.data.deduplicatedCount).toBe(12);
    expect(await AlertModel.countDocuments({}).exec()).toBe(1);
  });

  it('requires admin role for demo reset and allows member to resolve-all', async () => {
    const config = createTestConfig({
      DEMO_MODE: true,
      SEED_ADMIN_EMAIL: 'admin@contextops.dev',
      SEED_ADMIN_PASSWORD: DEMO_PASSWORD,
    });
    await seedDatabase({ reset: true, config });
    const app = createTestApp({ config });
    const memberToken = await loginAs(app, 'member@contextops.dev');
    const adminToken = await loginAs(app, 'admin@contextops.dev');

    const forbidden = await request(app)
      .post('/api/v1/demo/reset')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(forbidden.status).toBe(403);

    await request(app)
      .post('/api/v1/demo/scenarios/full-cascade')
      .set('Authorization', `Bearer ${memberToken}`);
    const resolveAll = await request(app)
      .post('/api/v1/demo/scenarios/resolve-all')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(resolveAll.status).toBe(200);
    expect(resolveAll.body.data.resolvedCount).toBe(1);

    const resetRes = await request(app)
      .post('/api/v1/demo/reset')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.servicesCount).toBe(7);
    expect(JSON.stringify(resetRes.body)).not.toContain('whsec_');
  });

  it('validates server/openapi.yaml with swagger-parser and serves /api/v1/openapi.json', async () => {
    const parsed = await SwaggerParser.validate(OPENAPI_YAML_PATH);
    expect(parsed.info.title).toBe('ContextOps API');

    const app = createTestApp();
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.paths['/webhooks/{slug}/deployments']).toBeDefined();
    expect(res.body.paths['/public/status']).toBeDefined();
  });
});
