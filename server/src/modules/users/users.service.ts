import { Types, trusted } from 'mongoose';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { decodeCursor, encodeCursor } from '../../lib/pagination';
import type { Role } from '../../lib/roles';
import type { AuthenticatedUser } from '../../types/express';
import { UserModel, type UserDoc } from './users.model';
import { OBJECT_ID_RE } from './users.schemas';

export type PublicUser = AuthenticatedUser;

export interface ListUsersResult {
  items: PublicUser[];
  nextCursor: string | null;
}

export function toPublicUser(doc: UserDoc): PublicUser {
  return {
    id: doc._id.toString(),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    lastLoginAt: doc.lastLoginAt ? doc.lastLoginAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function findUserById(id: string): Promise<PublicUser | null> {
  if (!OBJECT_ID_RE.test(id)) {
    return null;
  }
  const user = await UserModel.findById(id).lean<UserDoc>().exec();
  return user ? toPublicUser(user) : null;
}

export async function listUsers(input: {
  limit: number;
  cursor?: string;
}): Promise<ListUsersResult> {
  const filter: Record<string, unknown> = {};

  if (input.cursor) {
    const decodedId = decodeCursor(input.cursor);
    if (!decodedId || !OBJECT_ID_RE.test(decodedId)) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Invalid pagination cursor');
    }
    filter._id = trusted({ $lt: new Types.ObjectId(decodedId) });
  }

  const rows = await UserModel.find(filter)
    .sort({ _id: -1 })
    .limit(input.limit + 1)
    .lean<UserDoc[]>()
    .exec();

  const hasMore = rows.length > input.limit;
  const page = hasMore ? rows.slice(0, input.limit) : rows;
  const lastItem = page[page.length - 1];

  return {
    items: page.map(toPublicUser),
    nextCursor: hasMore && lastItem ? encodeCursor(lastItem._id.toString()) : null,
  };
}

export async function updateUserRole(targetId: string, newRole: Role): Promise<PublicUser> {
  const existing = await UserModel.findById(targetId).lean<UserDoc>().exec();
  if (!existing) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'User not found');
  }

  if (existing.role === 'admin' && newRole !== 'admin') {
    const adminCount = await UserModel.countDocuments({ role: 'admin' }).exec();
    if (adminCount <= 1) {
      throw new AppError(ERROR_CODES.CONFLICT, 409, 'Cannot change the role of the last admin');
    }
  }

  const updated = await UserModel.findByIdAndUpdate(
    targetId,
    { $set: { role: newRole } },
    { returnDocument: 'after' },
  )
    .lean<UserDoc>()
    .exec();

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'User not found');
  }

  return toPublicUser(updated);
}
