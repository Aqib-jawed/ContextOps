import jwt from 'jsonwebtoken';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../../tests/helpers';
import { UserModel } from '../users/users.model';

const VALID_PASSWORD = 'Password123';

function expectNoSensitiveFields(body: unknown): void {
  const serialized = JSON.stringify(body);
  expect(serialized).not.toContain('passwordHash');
  expect(serialized).not.toContain('__v');
  expect(serialized).not.toContain('"_id"');
}

describe('auth module', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await UserModel.deleteMany({}).exec();
  });

  describe('POST /api/v1/auth/register', () => {
    it.each([
      ['short name', { name: 'A', email: 'a@example.com', password: VALID_PASSWORD }, 'name'],
      [
        'too long name',
        { name: 'A'.repeat(81), email: 'a@example.com', password: VALID_PASSWORD },
        'name',
      ],
      ['invalid email', { name: 'Alice', email: 'not-email', password: VALID_PASSWORD }, 'email'],
      ['short password', { name: 'Alice', email: 'a@example.com', password: 'Pass1' }, 'password'],
      [
        'password over 72 chars',
        { name: 'Alice', email: 'a@example.com', password: `A1${'a'.repeat(71)}` },
        'password',
      ],
      [
        'password over 72 UTF-8 bytes',
        { name: 'Alice', email: 'a@example.com', password: `A1${'é'.repeat(36)}` },
        'password',
      ],
      [
        'password missing letter',
        { name: 'Alice', email: 'a@example.com', password: '1234567890' },
        'password',
      ],
      [
        'password missing digit',
        { name: 'Alice', email: 'a@example.com', password: 'OnlyLettersHere' },
        'password',
      ],
      [
        'unexpected role field rejected by strict schema',
        { name: 'Alice', email: 'a@example.com', password: VALID_PASSWORD, role: 'admin' },
        '',
      ],
    ])('rejects invalid registration payload: %s', async (_label, payload, expectedPath) => {
      const app = createTestApp();

      const res = await request(app).post('/api/v1/auth/register').send(payload);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: expectedPath })]),
      );
    });

    it('creates a viewer user, returns user and token, and strips internal fields', async () => {
      const app = createTestApp();

      const res = await request(app).post('/api/v1/auth/register').send({
        name: '  Alice Example  ',
        email: '  ALICE@Example.com ',
        password: VALID_PASSWORD,
      });

      expect(res.status).toBe(201);
      expect(res.body.data.user).toMatchObject({
        name: 'Alice Example',
        email: 'alice@example.com',
        role: 'viewer',
        lastLoginAt: null,
      });
      expect(typeof res.body.data.user.id).toBe('string');
      expect(typeof res.body.data.token).toBe('string');
      expectNoSensitiveFields(res.body);
    });

    it('returns 409 CONFLICT when registering a duplicate email regardless of casing', async () => {
      const app = createTestApp();

      await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Alice', email: 'alice@example.com', password: VALID_PASSWORD });

      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Alice Two', email: 'ALICE@example.com', password: VALID_PASSWORD });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });

    it('uses BCRYPT_ROUNDS from configuration when hashing passwords', async () => {
      const app = createTestApp({ config: createTestConfig({ BCRYPT_ROUNDS: 5 }) });

      await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Alice', email: 'rounds@example.com', password: VALID_PASSWORD });

      const stored = await UserModel.findOne({ email: 'rounds@example.com' })
        .select('+passwordHash')
        .lean()
        .exec();

      expect(stored?.passwordHash).toMatch(/^\$2[ab]\$05\$/);
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('logs in a valid user, updates lastLoginAt, and hides passwordHash', async () => {
      const app = createTestApp();

      await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Bob', email: 'bob@example.com', password: VALID_PASSWORD });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'BOB@example.com', password: VALID_PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body.data.user.email).toBe('bob@example.com');
      expect(typeof res.body.data.user.lastLoginAt).toBe('string');
      expect(typeof res.body.data.token).toBe('string');
      expectNoSensitiveFields(res.body);
    });

    it('returns identical 401 error bodies for unknown email and wrong password', async () => {
      const app = createTestApp();

      await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Bob', email: 'bob@example.com', password: VALID_PASSWORD });

      const unknownRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Request-Id', 'same-req-id')
        .send({ email: 'nobody@example.com', password: VALID_PASSWORD });

      const wrongPassRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Request-Id', 'same-req-id')
        .send({ email: 'bob@example.com', password: 'WrongPassword9' });

      expect(unknownRes.status).toBe(401);
      expect(wrongPassRes.status).toBe(401);
      expect(unknownRes.body).toEqual(wrongPassRes.body);
      expect(unknownRes.body.error.message).toBe('Invalid credentials');
    });

    it('enforces auth rate limiting when RATE_LIMIT_ENABLED is true', async () => {
      const app = createTestApp({ config: createTestConfig({ RATE_LIMIT_ENABLED: true }) });

      for (let i = 0; i < 10; i += 1) {
        const res = await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'nobody@example.com', password: 'WrongPassword1' });
        expect(res.status).toBe(401);
      }

      const limited = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@example.com', password: 'WrongPassword1' });

      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
      expect(limited.body.error.requestId).toBe(limited.headers['x-request-id']);
    });
  });

  describe('GET /api/v1/auth/me', () => {
    it('returns the current user for a valid bearer token', async () => {
      const app = createTestApp();
      const registerRes = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Carol', email: 'carol@example.com', password: VALID_PASSWORD });

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${registerRes.body.data.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.email).toBe('carol@example.com');
      expectNoSensitiveFields(res.body);
    });

    it('returns 401 when token is missing', async () => {
      const app = createTestApp();
      const res = await request(app).get('/api/v1/auth/me');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('returns 401 when token signature is tampered', async () => {
      const app = createTestApp();
      const registerRes = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Carol', email: 'carol@example.com', password: VALID_PASSWORD });

      const parts = (registerRes.body.data.token as string).split('.');
      const tampered = `${parts[0]}.${parts[1]}.invalidSignature`;

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tampered}`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('returns 401 when token is expired', async () => {
      const config = createTestConfig();
      const app = createTestApp({ config });
      const registerRes = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Carol', email: 'carol@example.com', password: VALID_PASSWORD });

      const pastExp = Math.floor(Date.now() / 1000) - 60;
      const expiredToken = jwt.sign(
        { sub: registerRes.body.data.user.id, role: 'viewer', exp: pastExp },
        config.JWT_SECRET,
        { algorithm: 'HS256' },
      );

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('returns 401 when the user referenced by a valid token has been deleted', async () => {
      const app = createTestApp();
      const registerRes = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'Carol', email: 'carol@example.com', password: VALID_PASSWORD });

      await UserModel.findByIdAndDelete(registerRes.body.data.user.id).exec();

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${registerRes.body.data.token}`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });
  });
});
