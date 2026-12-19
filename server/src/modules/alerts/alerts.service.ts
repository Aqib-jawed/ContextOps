import { Types, trusted } from 'mongoose';
import type { Logger } from 'pino';
import type { CorrelationParams } from '../../lib/correlation';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { fingerprint } from '../../lib/fingerprint';
import { rankOf, type Severity } from '../../lib/severity';
import { handleAlertForIncident } from '../incidents/incidents.service';
import { runIdempotentWebhook } from '../webhooks/webhooks.service';
import { AlertModel, type AlertDoc, type AlertStatus } from './alerts.model';
import { OBJECT_ID_RE, type AlertWebhookInput, type ListAlertsQuery } from './alerts.schemas';

const MAX_FUTURE_SKEW_MS = 2 * 60 * 1000;

export interface PublicAlert {
  id: string;
  serviceId: string;
  fingerprint: string;
  title: string;
  message: string | null;
  source: string;
  labels: Record<string, string>;
  severity: Severity;
  severityRank: number;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  status: AlertStatus;
  resolvedAt: string | null;
  incidentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type IngestAlertResult =
  { duplicate: true } | { duplicate: false; alert: PublicAlert; isNew: boolean };

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

export function toPublicAlert(doc: AlertDoc): PublicAlert {
  return {
    id: doc._id.toString(),
    serviceId: doc.serviceId.toString(),
    fingerprint: doc.fingerprint,
    title: doc.title,
    message: doc.message ?? null,
    source: doc.source,
    labels: doc.labels ?? {},
    severity: doc.severity,
    severityRank: doc.severityRank,
    count: doc.count,
    firstSeenAt: doc.firstSeenAt.toISOString(),
    lastSeenAt: doc.lastSeenAt.toISOString(),
    status: doc.status,
    resolvedAt: doc.resolvedAt ? doc.resolvedAt.toISOString() : null,
    incidentId: doc.incidentId ? doc.incidentId.toString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function encodeAlertCursor(lastSeenAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ lastSeenAt: lastSeenAt.toISOString(), id }), 'utf8').toString(
    'base64url',
  );
}

function decodeAlertCursor(cursor: string): { lastSeenAt: Date; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('lastSeenAt' in parsed) ||
      !('id' in parsed)
    ) {
      return null;
    }
    const { lastSeenAt, id } = parsed as { lastSeenAt: unknown; id: unknown };
    if (typeof lastSeenAt !== 'string' || typeof id !== 'string' || !OBJECT_ID_RE.test(id)) {
      return null;
    }
    const date = new Date(lastSeenAt);
    if (Number.isNaN(date.getTime())) {
      return null;
    }
    return { lastSeenAt: date, id };
  } catch {
    return null;
  }
}

async function atomicUpsertAlert(
  serviceObjectId: Types.ObjectId,
  fp: string,
  input: AlertWebhookInput,
  firedAt: Date,
  now: Date,
): Promise<{ alert: AlertDoc; isNew: boolean }> {
  const incomingRank = rankOf(input.severity);
  const pipeline = [
    {
      $set: {
        serviceId: { $ifNull: ['$serviceId', serviceObjectId] },
        fingerprint: { $ifNull: ['$fingerprint', fp] },
        status: { $ifNull: ['$status', 'open'] },
        title: { $ifNull: ['$title', { $literal: input.title }] },
        source: { $ifNull: ['$source', { $literal: input.source }] },
        labels: { $ifNull: ['$labels', { $literal: input.labels }] },
        ...(input.message !== undefined ? { message: { $literal: input.message } } : {}),
        count: { $add: [{ $ifNull: ['$count', 0] }, 1] },
        firstSeenAt: { $ifNull: ['$firstSeenAt', firedAt] },
        lastSeenAt: { $max: [{ $ifNull: ['$lastSeenAt', firedAt] }, firedAt] },
        // Keep severity and severityRank strictly monotonic under concurrent writes.
        severity: {
          $cond: [
            { $gte: [incomingRank, { $ifNull: ['$severityRank', 0] }] },
            input.severity,
            '$severity',
          ],
        },
        severityRank: { $max: [{ $ifNull: ['$severityRank', 0] }, incomingRank] },
        createdAt: { $ifNull: ['$createdAt', now] },
        updatedAt: now,
      },
    },
  ];

  const runOnce = async () =>
    AlertModel.findOneAndUpdate(
      { serviceId: serviceObjectId, fingerprint: fp, status: 'open' },
      pipeline,
      {
        upsert: true,
        returnDocument: 'after',
        includeResultMetadata: true,
        timestamps: false,
        updatePipeline: true,
      },
    )
      .lean<{ value: AlertDoc | null; lastErrorObject?: { updatedExisting?: boolean } }>()
      .exec();

  let result;
  try {
    result = await runOnce();
  } catch (err: unknown) {
    // Partial unique index race on simultaneous first inserts: retry once to merge.
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
    result = await runOnce();
  }

  if (!result.value) {
    throw new AppError(ERROR_CODES.INTERNAL, 500, 'Failed to upsert alert');
  }

  const isNew = result.lastErrorObject?.updatedExisting === false;
  return { alert: result.value, isNew };
}

export interface IngestAlertOptions {
  minSeverity?: Severity;
  correlationParams?: Partial<CorrelationParams>;
  logger?: Logger;
  now?: Date;
}

export async function ingestAlert(
  serviceId: string,
  input: AlertWebhookInput,
  minSeverityOrOptions: Severity | IngestAlertOptions = 'high',
  nowArg: Date = new Date(),
): Promise<IngestAlertResult> {
  const options: IngestAlertOptions =
    typeof minSeverityOrOptions === 'string'
      ? { minSeverity: minSeverityOrOptions, now: nowArg }
      : minSeverityOrOptions;
  const now = options.now ?? new Date();
  const minSeverity = options.minSeverity ?? 'high';

  const firedAt = new Date(input.firedAt);
  if (firedAt.getTime() > now.getTime() + MAX_FUTURE_SKEW_MS) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Validation failed', [
      { path: 'firedAt', message: 'cannot be more than 2 minutes in the future' },
    ]);
  }

  const serviceObjectId = new Types.ObjectId(serviceId);
  const fp = fingerprint(serviceId, input.title, input.source, input.labels);

  const idempotent = await runIdempotentWebhook(
    { serviceId, kind: 'alert', eventId: input.eventId },
    async () => atomicUpsertAlert(serviceObjectId, fp, input, firedAt, now),
  );

  if (idempotent.duplicate) {
    return { duplicate: true };
  }

  const alert = toPublicAlert(idempotent.value.alert);
  const incident = await handleAlertForIncident(alert, {
    minSeverity,
    correlationParams: options.correlationParams,
    logger: options.logger,
    now,
  });

  return {
    duplicate: false,
    alert: incident ? { ...alert, incidentId: incident.id } : alert,
    isNew: idempotent.value.isNew,
  };
}

export async function listAlerts(
  query: ListAlertsQuery,
): Promise<{ items: PublicAlert[]; nextCursor: string | null }> {
  const conditions: Record<string, unknown>[] = [];

  if (query.serviceId) {
    conditions.push({ serviceId: new Types.ObjectId(query.serviceId) });
  }
  if (query.status) {
    conditions.push({ status: query.status });
  }
  if (query.severity) {
    conditions.push({ severity: query.severity });
  }
  if (query.cursor) {
    const decoded = decodeAlertCursor(query.cursor);
    if (!decoded) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Invalid pagination cursor');
    }
    const cursorId = new Types.ObjectId(decoded.id);
    conditions.push({
      $or: [
        { lastSeenAt: trusted({ $lt: decoded.lastSeenAt }) },
        { lastSeenAt: decoded.lastSeenAt, _id: trusted({ $lt: cursorId }) },
      ],
    });
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {};

  const rows = await AlertModel.find(filter)
    .sort({ lastSeenAt: -1, _id: -1 })
    .limit(query.limit + 1)
    .lean<AlertDoc[]>()
    .exec();

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const lastItem = page[page.length - 1];

  return {
    items: page.map(toPublicAlert),
    nextCursor:
      hasMore && lastItem ? encodeAlertCursor(lastItem.lastSeenAt, lastItem._id.toString()) : null,
  };
}

export async function getAlertById(id: string): Promise<PublicAlert> {
  const doc = await AlertModel.findById(id).lean<AlertDoc>().exec();
  if (!doc) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Alert not found');
  }
  return toPublicAlert(doc);
}

export async function resolveAlert(id: string, now: Date = new Date()): Promise<PublicAlert> {
  const updated = await AlertModel.findOneAndUpdate(
    { _id: id, status: 'open' },
    { $set: { status: 'resolved', resolvedAt: now } },
    { returnDocument: 'after' },
  )
    .lean<AlertDoc>()
    .exec();

  if (updated) {
    return toPublicAlert(updated);
  }

  const exists = await AlertModel.exists({ _id: id }).exec();
  if (!exists) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Alert not found');
  }
  throw new AppError(ERROR_CODES.CONFLICT, 409, 'Alert is already resolved');
}
