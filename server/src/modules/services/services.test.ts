import bcrypt from 'bcryptjs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../../tests/helpers';
import { signAccessToken } from '../../lib/jwt';
import type { Role } from '../../lib/roles';
import { UserModel } from '../users/users.model';
import { ServiceModel } from './services.model';
import { getServiceSecret } from './services.service';

async function createActor(role: Role) {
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

function makeServicePayload(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Payments API',
    repoUrl: 'https://github.com/contextops/payments-api',
    owner: 'Payments Team',
    tier: 1,
    isPublic: true,
    description: 'Processes payment intents',
    ...overrides,
  };
}

describe('services module & dependency graph', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await Promise.all([ServiceModel.deleteMany({}).exec(), UserModel.deleteMany({}).exec()]);
  });

  describe('RBAC matrix', () => {
    it.each([
      ['viewer', 403],
      ['member', 403],
      ['admin', 201],
    ] as const)('POST /api/v1/services for %s returns %i', async (role, expectedStatus) => {
      const app = createTestApp();
      const actor = await createActor(role);

      const res = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${actor.token}`)
        .send(makeServicePayload());

      expect(res.status).toBe(expectedStatus);
      if (expectedStatus !== 201) {
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
    });

    it.each(['viewer', 'member', 'admin'] as const)(
      'allows %s to read services and graph',
      async (role) => {
        const app = createTestApp();
        const admin = await createActor('admin');
        const actor = role === 'admin' ? admin : await createActor(role);

        const created = await request(app)
          .post('/api/v1/services')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(makeServicePayload());

        const listRes = await request(app)
          .get('/api/v1/services')
          .set('Authorization', `Bearer ${actor.token}`);
        const getRes = await request(app)
          .get(`/api/v1/services/${created.body.data.slug}`)
          .set('Authorization', `Bearer ${actor.token}`);
        const graphRes = await request(app)
          .get('/api/v1/graph')
          .set('Authorization', `Bearer ${actor.token}`);

        expect(listRes.status).toBe(200);
        expect(getRes.status).toBe(200);
        expect(graphRes.status).toBe(200);
      },
    );

    it.each(['viewer', 'member'] as const)(
      'forbids %s from updating, deleting, or rotating secrets',
      async (role) => {
        const app = createTestApp();
        const admin = await createActor('admin');
        const actor = await createActor(role);

        const created = await request(app)
          .post('/api/v1/services')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(makeServicePayload());
        const id = created.body.data.id as string;

        const patchRes = await request(app)
          .patch(`/api/v1/services/${id}`)
          .set('Authorization', `Bearer ${actor.token}`)
          .send({ description: 'updated' });
        const deleteRes = await request(app)
          .delete(`/api/v1/services/${id}`)
          .set('Authorization', `Bearer ${actor.token}`);
        const rotateRes = await request(app)
          .post(`/api/v1/services/${id}/rotate-secret`)
          .set('Authorization', `Bearer ${actor.token}`);

        expect(patchRes.status).toBe(403);
        expect(deleteRes.status).toBe(403);
        expect(rotateRes.status).toBe(403);
      },
    );
  });

  describe('secret encryption and visibility', () => {
    it('returns webhookSecret once on create/rotate, encrypts at rest, and hides it on reads', async () => {
      const config = createTestConfig();
      const app = createTestApp({ config });
      const admin = await createActor('admin');

      const createRes = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload());

      expect(createRes.status).toBe(201);
      const id = createRes.body.data.id as string;
      const initialSecret = createRes.body.data.webhookSecret as string;
      expect(initialSecret).toMatch(/^whsec_[a-f0-9]{64}$/);
      expect(createRes.body.data.slug).toBe('payments-api');
      expect(createRes.body.data.escalationPolicy.steps).toEqual([
        { afterMinutes: 5, notifyRole: 'member' },
        { afterMinutes: 15, notifyRole: 'admin' },
      ]);

      // Raw Mongo document must hold encrypted envelope without plaintext.
      const raw = await ServiceModel.findById(id).select('+webhookSecret').lean().exec();
      expect(raw?.webhookSecret?.ciphertext).toBeTruthy();
      expect(raw?.webhookSecret?.iv).toBeTruthy();
      expect(raw?.webhookSecret?.tag).toBeTruthy();
      expect(JSON.stringify(raw)).not.toContain(initialSecret);

      // Internal service helper decrypts accurately.
      expect(await getServiceSecret(id, config.SECRETS_ENCRYPTION_KEY)).toBe(initialSecret);

      // Every GET / PATCH omits webhookSecret completely.
      const listRes = await request(app)
        .get('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`);
      const getByIdRes = await request(app)
        .get(`/api/v1/services/${id}`)
        .set('Authorization', `Bearer ${admin.token}`);
      const patchRes = await request(app)
        .patch(`/api/v1/services/${id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ owner: 'Core Platform' });

      expect(JSON.stringify(listRes.body)).not.toContain('webhookSecret');
      expect(JSON.stringify(listRes.body)).not.toContain(initialSecret);
      expect(JSON.stringify(getByIdRes.body)).not.toContain('webhookSecret');
      expect(JSON.stringify(patchRes.body)).not.toContain('webhookSecret');

      // Rotating returns a new secret once and updates secretRotatedAt.
      const rotateRes = await request(app)
        .post(`/api/v1/services/${id}/rotate-secret`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(rotateRes.status).toBe(200);
      const rotatedSecret = rotateRes.body.data.webhookSecret as string;
      expect(rotatedSecret).toMatch(/^whsec_[a-f0-9]{64}$/);
      expect(rotatedSecret).not.toBe(initialSecret);
      expect(typeof rotateRes.body.data.secretRotatedAt).toBe('string');
      expect(await getServiceSecret(id, config.SECRETS_ENCRYPTION_KEY)).toBe(rotatedSecret);
    });
  });

  describe('validation, immutability, duplicates, and search', () => {
    it('rejects non-https repoUrl', async () => {
      const app = createTestApp();
      const admin = await createActor('admin');

      const res = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload({ repoUrl: 'http://github.com/contextops/payments' }));

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects slug updates as immutable with 400 VALIDATION_ERROR', async () => {
      const app = createTestApp();
      const admin = await createActor('admin');
      const created = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload());

      const res = await request(app)
        .patch(`/api/v1/services/${created.body.data.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ slug: 'renamed-api' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.message).toContain('immutable');
    });

    it('returns 409 CONFLICT on duplicate name or slug', async () => {
      const app = createTestApp();
      const admin = await createActor('admin');

      await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload({ name: 'Auth Service', slug: 'auth-service' }));

      const dupName = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload({ name: 'Auth Service', slug: 'auth-v2' }));
      const dupSlug = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload({ name: 'Auth V2', slug: 'auth-service' }));

      expect(dupName.status).toBe(409);
      expect(dupName.body.error.code).toBe('CONFLICT');
      expect(dupSlug.status).toBe(409);
      expect(dupSlug.body.error.code).toBe('CONFLICT');
    });

    it('escapes regex metacharacters in ?q search and filters by tier', async () => {
      const app = createTestApp();
      const admin = await createActor('admin');

      await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload({ name: 'Payments API', slug: 'payments-api', tier: 1 }));
      await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload({ name: 'Inventory (v2)', slug: 'inventory-v2', tier: 2 }));

      const metaRes = await request(app)
        .get('/api/v1/services?q=.*+?()')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(metaRes.status).toBe(200);
      expect(metaRes.body.data).toHaveLength(0);

      const literalRes = await request(app)
        .get('/api/v1/services?q=(v2)')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(literalRes.status).toBe(200);
      expect(literalRes.body.data).toHaveLength(1);
      expect(literalRes.body.data[0].slug).toBe('inventory-v2');

      const tierRes = await request(app)
        .get('/api/v1/services?tier=1')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(tierRes.status).toBe(200);
      expect(tierRes.body.data).toHaveLength(1);
      expect(tierRes.body.data[0].slug).toBe('payments-api');
    });
  });

  describe('dependency graph invariants', () => {
    it('rejects unknown dependsOn ids, self-dependency, and cycles (2-node and 3-node)', async () => {
      const app = createTestApp();
      const admin = await createActor('admin');

      const unknownRes = await request(app)
        .post('/api/v1/services')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(makeServicePayload({ dependsOn: ['507f1f77bcf86cd799439011'] }));
      expect(unknownRes.status).toBe(400);
      expect(unknownRes.body.error.code).toBe('VALIDATION_ERROR');

      const svcA = (
        await request(app)
          .post('/api/v1/services')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(makeServicePayload({ name: 'Service A', slug: 'service-a' }))
      ).body.data;

      const svcB = (
        await request(app)
          .post('/api/v1/services')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(makeServicePayload({ name: 'Service B', slug: 'service-b', dependsOn: [svcA.id] }))
      ).body.data;

      const svcC = (
        await request(app)
          .post('/api/v1/services')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(makeServicePayload({ name: 'Service C', slug: 'service-c', dependsOn: [svcB.id] }))
      ).body.data;

      // Self-dependency: A -> A
      const selfRes = await request(app)
        .patch(`/api/v1/services/${svcA.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ dependsOn: [svcA.id] });
      expect(selfRes.status).toBe(409);
      expect(selfRes.body.error.code).toBe('CYCLE_DETECTED');

      // 2-node cycle: A -> B -> A
      const twoNodeRes = await request(app)
        .patch(`/api/v1/services/${svcA.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ dependsOn: [svcB.id] });
      expect(twoNodeRes.status).toBe(409);
      expect(twoNodeRes.body.error.code).toBe('CYCLE_DETECTED');

      // 3-node cycle: A -> C -> B -> A
      const threeNodeRes = await request(app)
        .patch(`/api/v1/services/${svcA.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ dependsOn: [svcC.id] });
      expect(threeNodeRes.status).toBe(409);
      expect(threeNodeRes.body.error.code).toBe('CYCLE_DETECTED');
    });

    it('blocks deleting a service with dependents and returns graph shape', async () => {
      const app = createTestApp();
      const admin = await createActor('admin');

      const dbSvc = (
        await request(app)
          .post('/api/v1/services')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(makeServicePayload({ name: 'Payments API', slug: 'payments-api', tier: 1 }))
      ).body.data;

      const apiSvc = (
        await request(app)
          .post('/api/v1/services')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(
            makeServicePayload({
              name: 'Checkout API',
              slug: 'checkout-api',
              tier: 1,
              dependsOn: [dbSvc.id],
            }),
          )
      ).body.data;

      const blockedRes = await request(app)
        .delete(`/api/v1/services/${dbSvc.id}`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(blockedRes.status).toBe(409);
      expect(blockedRes.body.error.code).toBe('CONFLICT');
      expect(blockedRes.body.error.details.dependents).toEqual([
        { id: apiSvc.id, slug: 'checkout-api', name: 'Checkout API' },
      ]);

      const graphRes = await request(app)
        .get('/api/v1/graph')
        .set('Authorization', `Bearer ${admin.token}`);

      expect(graphRes.status).toBe(200);
      expect(graphRes.body.data).toEqual({
        nodes: [
          {
            id: apiSvc.id,
            slug: 'checkout-api',
            name: 'Checkout API',
            tier: 1,
            isPublic: true,
          },
          {
            id: dbSvc.id,
            slug: 'payments-api',
            name: 'Payments API',
            tier: 1,
            isPublic: true,
          },
        ],
        edges: [{ from: apiSvc.id, to: dbSvc.id }],
      });

      // Deleting the leaf first then the dependency succeeds.
      expect(
        (
          await request(app)
            .delete(`/api/v1/services/${apiSvc.id}`)
            .set('Authorization', `Bearer ${admin.token}`)
        ).status,
      ).toBe(200);
      expect(
        (
          await request(app)
            .delete(`/api/v1/services/${dbSvc.id}`)
            .set('Authorization', `Bearer ${admin.token}`)
        ).status,
      ).toBe(200);
    });
  });
});
