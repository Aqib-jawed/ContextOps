import bcrypt from 'bcryptjs';
import type { SignOptions } from 'jsonwebtoken';
import type { Env } from '../../config/env';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { signAccessToken } from '../../lib/jwt';
import { UserModel, type UserDoc } from '../users/users.model';
import { toPublicUser, type PublicUser } from '../users/users.service';
import type { LoginInput, RegisterInput } from './auth.schemas';

const INVALID_CREDENTIALS_MESSAGE = 'Invalid credentials';
const dummyHashByRounds = new Map<number, Promise<string>>();

function getDummyPasswordHash(rounds: number): Promise<string> {
  const existing = dummyHashByRounds.get(rounds);
  if (existing) {
    return existing;
  }
  const created = bcrypt.hash('contextops-dummy-password-for-timing', rounds);
  dummyHashByRounds.set(rounds, created);
  return created;
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

export interface AuthResult {
  user: PublicUser;
  token: string;
}

type AuthConfig = Pick<Env, 'JWT_SECRET' | 'JWT_EXPIRES_IN' | 'BCRYPT_ROUNDS'>;

export async function registerUser(input: RegisterInput, config: AuthConfig): Promise<AuthResult> {
  const passwordHash = await bcrypt.hash(input.password, config.BCRYPT_ROUNDS);

  let created: UserDoc;
  try {
    const doc = await UserModel.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'viewer',
    });
    created = doc.toObject<UserDoc>();
  } catch (err: unknown) {
    if (isDuplicateKeyError(err)) {
      throw new AppError(ERROR_CODES.CONFLICT, 409, 'Email is already registered');
    }
    throw err;
  }

  const user = toPublicUser(created);
  const token = signAccessToken(
    { sub: user.id, role: user.role },
    config.JWT_SECRET,
    config.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  );

  return { user, token };
}

export async function loginUser(
  input: LoginInput,
  config: AuthConfig,
  now: Date = new Date(),
): Promise<AuthResult> {
  const userDoc = await UserModel.findOne({ email: input.email })
    .select('+passwordHash')
    .lean<UserDoc>()
    .exec();

  if (!userDoc || !userDoc.passwordHash) {
    // Compare against a cost-matched dummy hash so unknown emails take similar time.
    const dummyHash = await getDummyPasswordHash(config.BCRYPT_ROUNDS);
    await bcrypt.compare(input.password, dummyHash);
    throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, INVALID_CREDENTIALS_MESSAGE);
  }

  const matches = await bcrypt.compare(input.password, userDoc.passwordHash);
  if (!matches) {
    throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, INVALID_CREDENTIALS_MESSAGE);
  }

  const updated = await UserModel.findByIdAndUpdate(
    userDoc._id,
    { $set: { lastLoginAt: now } },
    { returnDocument: 'after' },
  )
    .lean<UserDoc>()
    .exec();

  const user = toPublicUser(updated ?? userDoc);
  const token = signAccessToken(
    { sub: user.id, role: user.role },
    config.JWT_SECRET,
    config.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  );

  return { user, token };
}
