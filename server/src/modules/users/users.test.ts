import bcrypt from 'bcryptjs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../../tests/helpers';
import { signAccessToken } from '../../lib/jwt';
import { hasRequiredRole, type Role } from '../../lib/roles';
import { UserModel } from './users.model';

async function createSeededUser(email: string, role: Role, name = 'Test User') {
  const config = createTestConfig();
  const passwordHash = await bcrypt.hash('Password123', config.BCRYPT_ROUNDS);
  const doc = await UserModel.create({ name, email, passwordHash, role });
  const id = doc._id.toString();
  const token = signAccessToken({ sub: id, role }, config.JWT_SECRET, '1h');
  return { id, email, role, token };
}

describe('users module & RBAC', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await UserModel.deleteMany({}).exec();
  });

  it('enforces role hierarchy viewer < member < admin', () => {
    expect(hasRequiredRole('viewer', 'viewer')).toBe(true);
    expect(hasRequiredRole('viewer', 'member')).toBe(false);
    expect(hasRequiredRole('member', 'viewer')).toBe(true);
    expect(hasRequiredRole('member', 'member')).toBe(true);
    expect(hasRequiredRole('member', 'admin')).toBe(false);
    expect(hasRequiredRole('admin', 'viewer')).toBe(true);
    expect(hasRequiredRole('admin', 'member')).toBe(true);
    expect(hasRequiredRole('admin', 'admin')).toBe(true);
  });

  it.each([
    ['viewer', 403],
    ['member', 403],
    ['admin', 200],
  ] as const)('GET /api/v1/users for %s returns %i', async (role, expectedStatus) => {
    const app = createTestApp();
    const actor = await createSeededUser(`${role}@example.com`, role);

    const res = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${actor.token}`);

    expect(res.status).toBe(expectedStatus);
    if (expectedStatus === 200) {
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    } else {
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it.each([
    ['viewer', 403],
    ['member', 403],
    ['admin', 200],
  ] as const)('PATCH /api/v1/users/:id/role for %s returns %i', async (role, expectedStatus) => {
    const app = createTestApp();
    const actor = await createSeededUser(`${role}@example.com`, role);
    const target = await createSeededUser('target@example.com', 'viewer');

    const res = await request(app)
      .patch(`/api/v1/users/${target.id}/role`)
      .set('Authorization', `Bearer ${actor.token}`)
      .send({ role: 'member' });

    expect(res.status).toBe(expectedStatus);
    if (expectedStatus === 200) {
      expect(res.body.data.role).toBe('member');
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    } else {
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('paginates GET /api/v1/users with opaque cursor', async () => {
    const app = createTestApp();
    const admin = await createSeededUser('admin@example.com', 'admin');
    await createSeededUser('u1@example.com', 'viewer');
    await createSeededUser('u2@example.com', 'viewer');

    const page1 = await request(app)
      .get('/api/v1/users?limit=2')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(2);
    expect(typeof page1.body.meta.nextCursor).toBe('string');

    const page2 = await request(app)
      .get(`/api/v1/users?limit=2&cursor=${page1.body.meta.nextCursor}`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(page2.status).toBe(200);
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.meta.nextCursor).toBeNull();
  });

  it('prevents demoting the last admin with 409 CONFLICT', async () => {
    const app = createTestApp();
    const onlyAdmin = await createSeededUser('only-admin@example.com', 'admin');

    const res = await request(app)
      .patch(`/api/v1/users/${onlyAdmin.id}/role`)
      .set('Authorization', `Bearer ${onlyAdmin.token}`)
      .send({ role: 'member' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('applies role demotion immediately on the next request using the old token', async () => {
    const app = createTestApp();
    const adminOne = await createSeededUser('admin1@example.com', 'admin');
    await createSeededUser('admin2@example.com', 'admin');

    const demoteRes = await request(app)
      .patch(`/api/v1/users/${adminOne.id}/role`)
      .set('Authorization', `Bearer ${adminOne.token}`)
      .send({ role: 'viewer' });

    expect(demoteRes.status).toBe(200);
    expect(demoteRes.body.data.role).toBe('viewer');

    // Old JWT still claims role=admin, but DB lookup rejects immediately.
    const listRes = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${adminOne.token}`);

    expect(listRes.status).toBe(403);
    expect(listRes.body.error.code).toBe('FORBIDDEN');
  });
});
