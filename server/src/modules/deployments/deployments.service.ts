import { Types, trusted } from 'mongoose';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { runIdempotentWebhook } from '../webhooks/webhooks.service';
import {
  DeploymentModel,
  type DeploymentDoc,
  type DeploymentEnv,
  type DeploymentStatus,
} from './deployments.model';
import {
  OBJECT_ID_RE,
  type DeploymentWebhookInput,
  type ListDeploymentsQuery,
} from './deployments.schemas';

const MAX_FUTURE_SKEW_MS = 2 * 60 * 1000;

export interface PublicDeployment {
  id: string;
  serviceId: string;
  eventId: string;
  env: DeploymentEnv;
  version: string;
  commitSha: string;
  author: string;
  message: string | null;
  status: DeploymentStatus;
  deployedAt: string;
  receivedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type IngestDeploymentResult =
  { duplicate: true; deploymentId?: string } | { duplicate: false; deployment: PublicDeployment };

export function toPublicDeployment(doc: DeploymentDoc): PublicDeployment {
  return {
    id: doc._id.toString(),
    serviceId: doc.serviceId.toString(),
    eventId: doc.eventId,
    env: doc.env,
    version: doc.version,
    commitSha: doc.commitSha,
    author: doc.author,
    message: doc.message ?? null,
    status: doc.status,
    deployedAt: doc.deployedAt.toISOString(),
    receivedAt: doc.receivedAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function encodeDeploymentCursor(deployedAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ deployedAt: deployedAt.toISOString(), id }), 'utf8').toString(
    'base64url',
  );
}

function decodeDeploymentCursor(cursor: string): { deployedAt: Date; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('deployedAt' in parsed) ||
      !('id' in parsed)
    ) {
      return null;
    }
    const { deployedAt, id } = parsed as { deployedAt: unknown; id: unknown };
    if (typeof deployedAt !== 'string' || typeof id !== 'string' || !OBJECT_ID_RE.test(id)) {
      return null;
    }
    const date = new Date(deployedAt);
    if (Number.isNaN(date.getTime())) {
      return null;
    }
    return { deployedAt: date, id };
  } catch {
    return null;
  }
}

export async function ingestDeployment(
  serviceId: string,
  input: DeploymentWebhookInput,
  now: Date = new Date(),
): Promise<IngestDeploymentResult> {
  const deployedAt = new Date(input.deployedAt);
  if (deployedAt.getTime() > now.getTime() + MAX_FUTURE_SKEW_MS) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Validation failed', [
      { path: 'deployedAt', message: 'cannot be more than 2 minutes in the future' },
    ]);
  }

  const serviceObjectId = new Types.ObjectId(serviceId);
  const idempotent = await runIdempotentWebhook(
    { serviceId, kind: 'deployment', eventId: input.eventId },
    async () => {
      const created = await DeploymentModel.create({
        serviceId: serviceObjectId,
        eventId: input.eventId,
        env: input.env,
        version: input.version,
        commitSha: input.commitSha,
        author: input.author,
        ...(input.message !== undefined ? { message: input.message } : {}),
        status: input.status,
        deployedAt,
        receivedAt: now,
      });
      return toPublicDeployment(created.toObject<DeploymentDoc>());
    },
  );

  if (idempotent.duplicate) {
    const existing = await DeploymentModel.findOne({
      serviceId: serviceObjectId,
      eventId: input.eventId,
    })
      .select('_id')
      .lean<{ _id: Types.ObjectId }>()
      .exec();
    return existing
      ? { duplicate: true, deploymentId: existing._id.toString() }
      : { duplicate: true };
  }

  return { duplicate: false, deployment: idempotent.value };
}

export async function listDeployments(
  query: ListDeploymentsQuery,
): Promise<{ items: PublicDeployment[]; nextCursor: string | null }> {
  const conditions: Record<string, unknown>[] = [];

  if (query.serviceId) {
    conditions.push({ serviceId: new Types.ObjectId(query.serviceId) });
  }
  if (query.env) {
    conditions.push({ env: query.env });
  }
  if (query.status) {
    conditions.push({ status: query.status });
  }
  if (query.from || query.to) {
    const range: Record<string, Date> = {};
    if (query.from) range.$gte = new Date(query.from);
    if (query.to) range.$lte = new Date(query.to);
    conditions.push({ deployedAt: trusted(range) });
  }
  if (query.cursor) {
    const decoded = decodeDeploymentCursor(query.cursor);
    if (!decoded) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Invalid pagination cursor');
    }
    const cursorId = new Types.ObjectId(decoded.id);
    conditions.push({
      $or: [
        { deployedAt: trusted({ $lt: decoded.deployedAt }) },
        { deployedAt: decoded.deployedAt, _id: trusted({ $lt: cursorId }) },
      ],
    });
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {};

  const rows = await DeploymentModel.find(filter)
    .sort({ deployedAt: -1, _id: -1 })
    .limit(query.limit + 1)
    .lean<DeploymentDoc[]>()
    .exec();

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const lastItem = page[page.length - 1];

  return {
    items: page.map(toPublicDeployment),
    nextCursor:
      hasMore && lastItem
        ? encodeDeploymentCursor(lastItem.deployedAt, lastItem._id.toString())
        : null,
  };
}

export async function getDeploymentById(id: string): Promise<PublicDeployment> {
  const doc = await DeploymentModel.findById(id).lean<DeploymentDoc>().exec();
  if (!doc) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Deployment not found');
  }
  return toPublicDeployment(doc);
}
