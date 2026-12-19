import { Types, trusted } from 'mongoose';
import type { Logger } from 'pino';
import {
  ALGORITHM_VERSION,
  DEFAULT_CORRELATION_PARAMS,
  rankSuspects,
  type CorrelationParams,
} from '../../lib/correlation';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { upstreamDistances } from '../../lib/graph';
import { formatIncidentNumber, type IncidentStatus } from '../../lib/incident-state';
import { SEVERITIES, rankOf, type Severity } from '../../lib/severity';
import { AlertModel } from '../alerts/alerts.model';
import type { PublicAlert } from '../alerts/alerts.service';
import { DeploymentModel } from '../deployments/deployments.model';
import {
  DEFAULT_ESCALATION_STEPS,
  ServiceModel,
  type EscalationPolicy,
} from '../services/services.model';
import { UserModel } from '../users/users.model';
import { nextSequence } from './counter.model';
import {
  IncidentModel,
  type IncidentDoc,
  type TimelineEntry,
  type TimelineEventType,
} from './incidents.model';
import {
  INCIDENT_CODE_RE,
  OBJECT_ID_RE,
  type AddIncidentUpdateInput,
  type ListIncidentsQuery,
} from './incidents.schemas';

export interface IncidentServiceSummary {
  id: string;
  name: string;
  slug: string;
}

export interface SuspectedDeploymentSummary {
  version: string;
  commitSha: string;
  author: string;
  deployedAt: string;
}

export interface PublicSuspectedChange {
  deploymentId: string;
  serviceId: string;
  score: number;
  reasons: string[];
  breakdown: Record<string, unknown>;
  deployment?: SuspectedDeploymentSummary;
  service?: IncidentServiceSummary;
}

export interface PublicTimelineEntry {
  type: TimelineEventType;
  at: string;
  actorId: string | null;
  message: string;
  public: boolean;
  meta: Record<string, unknown> | null;
}

export interface PublicIncident {
  id: string;
  number: number;
  code: string;
  serviceId: string;
  service?: IncidentServiceSummary;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  active: boolean;
  assigneeId: string | null;
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  escalationLevel: number;
  nextEscalationAt: string | null;
  timeline: PublicTimelineEntry[];
  suspectedChanges: PublicSuspectedChange[];
  suspectsComputedAt: string | null;
  algorithmVersion: string | null;
  createdAt: string;
  updatedAt: string;
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

function toPublicTimeline(entry: TimelineEntry): PublicTimelineEntry {
  return {
    type: entry.type,
    at: entry.at.toISOString(),
    actorId: entry.actorId ? entry.actorId.toString() : null,
    message: entry.message,
    public: entry.public,
    meta: entry.meta ?? null,
  };
}

export function toPublicIncident(
  doc: IncidentDoc,
  service?: IncidentServiceSummary,
  suspectDeployments?: Map<string, SuspectedDeploymentSummary>,
  suspectServices?: Map<string, IncidentServiceSummary>,
): PublicIncident {
  const result: PublicIncident = {
    id: doc._id.toString(),
    number: doc.number,
    code: formatIncidentNumber(doc.number),
    serviceId: doc.serviceId.toString(),
    title: doc.title,
    severity: doc.severity,
    status: doc.status,
    active: doc.active,
    assigneeId: doc.assigneeId ? doc.assigneeId.toString() : null,
    startedAt: doc.startedAt.toISOString(),
    acknowledgedAt: doc.acknowledgedAt ? doc.acknowledgedAt.toISOString() : null,
    resolvedAt: doc.resolvedAt ? doc.resolvedAt.toISOString() : null,
    escalationLevel: doc.escalationLevel,
    nextEscalationAt: doc.nextEscalationAt ? doc.nextEscalationAt.toISOString() : null,
    timeline: doc.timeline.map(toPublicTimeline),
    suspectedChanges: doc.suspectedChanges.map((item) => {
      const deploymentId = item.deploymentId.toString();
      const serviceId = item.serviceId.toString();
      const enriched: PublicSuspectedChange = {
        deploymentId,
        serviceId,
        score: item.score,
        reasons: item.reasons,
        breakdown: item.breakdown ?? {},
      };
      const dep = suspectDeployments?.get(deploymentId);
      if (dep) enriched.deployment = dep;
      const svc = suspectServices?.get(serviceId);
      if (svc) enriched.service = svc;
      return enriched;
    }),
    suspectsComputedAt: doc.suspectsComputedAt ? doc.suspectsComputedAt.toISOString() : null,
    algorithmVersion: doc.algorithmVersion ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };

  if (service) {
    result.service = service;
  }
  return result;
}

function encodeIncidentCursor(startedAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ startedAt: startedAt.toISOString(), id }), 'utf8').toString(
    'base64url',
  );
}

function decodeIncidentCursor(cursor: string): { startedAt: Date; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('startedAt' in parsed) ||
      !('id' in parsed)
    ) {
      return null;
    }
    const { startedAt, id } = parsed as { startedAt: unknown; id: unknown };
    if (typeof startedAt !== 'string' || typeof id !== 'string' || !OBJECT_ID_RE.test(id)) {
      return null;
    }
    const date = new Date(startedAt);
    if (Number.isNaN(date.getTime())) {
      return null;
    }
    return { startedAt: date, id };
  } catch {
    return null;
  }
}

async function fetchServiceSummaries(
  serviceIds: Types.ObjectId[],
): Promise<Map<string, IncidentServiceSummary>> {
  const uniqueIds = [...new Set(serviceIds.map((id) => id.toString()))].map(
    (id) => new Types.ObjectId(id),
  );
  if (uniqueIds.length === 0) {
    return new Map();
  }

  const services = await ServiceModel.find({ _id: trusted({ $in: uniqueIds }) })
    .select('_id name slug')
    .lean<Array<{ _id: Types.ObjectId; name: string; slug: string }>>()
    .exec();

  return new Map(
    services.map((svc) => [
      svc._id.toString(),
      { id: svc._id.toString(), name: svc.name, slug: svc.slug },
    ]),
  );
}

async function fetchDeploymentSummaries(
  deploymentIds: Types.ObjectId[],
): Promise<Map<string, SuspectedDeploymentSummary>> {
  const uniqueIds = [...new Set(deploymentIds.map((id) => id.toString()))].map(
    (id) => new Types.ObjectId(id),
  );
  if (uniqueIds.length === 0) {
    return new Map();
  }

  const rows = await DeploymentModel.find({ _id: trusted({ $in: uniqueIds }) })
    .select('_id version commitSha author deployedAt')
    .lean<
      Array<{
        _id: Types.ObjectId;
        version: string;
        commitSha: string;
        author: string;
        deployedAt: Date;
      }>
    >()
    .exec();

  return new Map(
    rows.map((dep) => [
      dep._id.toString(),
      {
        version: dep.version,
        commitSha: dep.commitSha,
        author: dep.author,
        deployedAt: dep.deployedAt.toISOString(),
      },
    ]),
  );
}

async function enrichIncident(doc: IncidentDoc): Promise<PublicIncident> {
  const serviceIds = [doc.serviceId, ...doc.suspectedChanges.map((item) => item.serviceId)];
  const deploymentIds = doc.suspectedChanges.map((item) => item.deploymentId);

  const [serviceMap, deploymentMap] = await Promise.all([
    fetchServiceSummaries(serviceIds),
    fetchDeploymentSummaries(deploymentIds),
  ]);

  return toPublicIncident(doc, serviceMap.get(doc.serviceId.toString()), deploymentMap, serviceMap);
}

export async function computeSuspects(
  incidentId: string,
  params: Partial<CorrelationParams> = {},
  now: Date = new Date(),
): Promise<PublicIncident> {
  const incident = await IncidentModel.findById(incidentId).lean<IncidentDoc>().exec();
  if (!incident) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Incident not found');
  }

  const effectiveParams: CorrelationParams = {
    ...DEFAULT_CORRELATION_PARAMS,
    ...params,
  };

  // Single query to load the full dependsOn adjacency graph.
  const services = await ServiceModel.find({})
    .select('_id dependsOn')
    .lean<Array<{ _id: Types.ObjectId; dependsOn: Types.ObjectId[] }>>()
    .exec();

  const dependsOn: Record<string, string[]> = {};
  const adjacencyMap = new Map<string, string[]>();
  for (const svc of services) {
    const deps = svc.dependsOn.map((id) => id.toString());
    dependsOn[svc._id.toString()] = deps;
    adjacencyMap.set(svc._id.toString(), deps);
  }

  const relevantIds = [
    ...upstreamDistances(
      adjacencyMap,
      incident.serviceId.toString(),
      effectiveParams.maxDepth,
    ).keys(),
  ]
    .filter((id) => OBJECT_ID_RE.test(id))
    .map((id) => new Types.ObjectId(id));

  const windowStart = new Date(
    incident.startedAt.getTime() - effectiveParams.lookbackMinutes * 60_000,
  );

  // Single indexed query for candidate deployments in the lookback window.
  const candidateRows =
    relevantIds.length === 0
      ? []
      : await DeploymentModel.find({
          serviceId: trusted({ $in: relevantIds }),
          env: 'production',
          status: trusted({ $in: ['success', 'rolled_back'] }),
          deployedAt: trusted({ $gte: windowStart, $lte: incident.startedAt }),
        })
          .select('_id serviceId env status commitSha author deployedAt')
          .lean<
            Array<{
              _id: Types.ObjectId;
              serviceId: Types.ObjectId;
              env: string;
              status: string;
              commitSha: string;
              author: string;
              deployedAt: Date;
            }>
          >()
          .exec();

  const suspects = rankSuspects({
    incident: {
      serviceId: incident.serviceId.toString(),
      startedAt: incident.startedAt,
    },
    dependsOn,
    deployments: candidateRows.map((row) => ({
      id: row._id.toString(),
      serviceId: row.serviceId.toString(),
      env: row.env,
      status: row.status,
      commitSha: row.commitSha,
      author: row.author,
      deployedAt: row.deployedAt,
    })),
    params: effectiveParams,
  });

  const updated = await IncidentModel.findByIdAndUpdate(
    incident._id,
    {
      $set: {
        suspectedChanges: suspects.map((item) => ({
          deploymentId: new Types.ObjectId(item.deploymentId),
          serviceId: new Types.ObjectId(item.serviceId),
          score: item.score,
          reasons: item.reasons,
          breakdown: item.breakdown,
        })),
        suspectsComputedAt: now,
        algorithmVersion: ALGORITHM_VERSION,
      },
      $push: {
        timeline: {
          type: 'suspects_updated',
          at: now,
          message: `Ranked ${suspects.length} suspected deployment(s) (${ALGORITHM_VERSION})`,
          public: false,
          meta: { count: suspects.length, algorithmVersion: ALGORITHM_VERSION },
        },
      },
    },
    { returnDocument: 'after' },
  )
    .lean<IncidentDoc>()
    .exec();

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Incident not found');
  }

  return enrichIncident(updated);
}

async function attachAlertToIncident(
  alert: PublicAlert,
  incident: IncidentDoc,
  now: Date,
): Promise<IncidentDoc> {
  // Atomically link alert only if unset so repeated deduped deliveries don't duplicate timeline entries.
  const claimed = await AlertModel.findOneAndUpdate(
    { _id: alert.id, incidentId: trusted({ $exists: false }) },
    { $set: { incidentId: incident._id } },
    { returnDocument: 'after' },
  )
    .lean()
    .exec();

  let latest = incident;

  if (claimed) {
    const pushed = await IncidentModel.findByIdAndUpdate(
      incident._id,
      {
        $push: {
          timeline: {
            type: 'alert_attached',
            at: now,
            message: `Alert attached: ${alert.title}`,
            public: false,
            meta: { alertId: alert.id, severity: alert.severity },
          },
        },
      },
      { returnDocument: 'after' },
    )
      .lean<IncidentDoc>()
      .exec();
    if (pushed) {
      latest = pushed;
    }
  }

  const lowerSeverities = SEVERITIES.filter((sev) => rankOf(sev) < alert.severityRank);
  if (lowerSeverities.length > 0 && alert.severityRank > rankOf(latest.severity)) {
    const bumped = await IncidentModel.findOneAndUpdate(
      {
        _id: incident._id,
        active: true,
        severity: trusted({ $in: lowerSeverities }),
      },
      {
        $set: { severity: alert.severity },
        $push: {
          timeline: {
            type: 'severity_changed',
            at: now,
            message: `Severity raised from ${latest.severity} to ${alert.severity}`,
            public: false,
            meta: { from: latest.severity, to: alert.severity, alertId: alert.id },
          },
        },
      },
      { returnDocument: 'after' },
    )
      .lean<IncidentDoc>()
      .exec();
    if (bumped) {
      latest = bumped;
    }
  }

  return latest;
}

export interface HandleAlertOptions {
  minSeverity: Severity;
  correlationParams?: Partial<CorrelationParams>;
  logger?: Logger;
  now?: Date;
}

export async function handleAlertForIncident(
  alert: PublicAlert,
  minSeverityOrOptions: Severity | HandleAlertOptions,
  nowArg: Date = new Date(),
): Promise<PublicIncident | null> {
  const options: HandleAlertOptions =
    typeof minSeverityOrOptions === 'string'
      ? { minSeverity: minSeverityOrOptions, now: nowArg }
      : minSeverityOrOptions;
  const now = options.now ?? new Date();

  const serviceObjectId = new Types.ObjectId(alert.serviceId);
  const active = await IncidentModel.findOne({ serviceId: serviceObjectId, active: true })
    .lean<IncidentDoc>()
    .exec();

  if (active) {
    const updated = await attachAlertToIncident(alert, active, now);
    return toPublicIncident(updated);
  }

  if (alert.severityRank < rankOf(options.minSeverity)) {
    return null;
  }

  const serviceDoc = await ServiceModel.findById(serviceObjectId)
    .select('escalationPolicy')
    .lean<{ escalationPolicy?: EscalationPolicy }>()
    .exec();
  const policySteps =
    serviceDoc?.escalationPolicy?.steps && serviceDoc.escalationPolicy.steps.length > 0
      ? serviceDoc.escalationPolicy.steps
      : DEFAULT_ESCALATION_STEPS;
  const startedAt = new Date(alert.firstSeenAt);
  const firstStep = policySteps[0];
  const nextEscalationAt = firstStep
    ? new Date(startedAt.getTime() + firstStep.afterMinutes * 60_000)
    : null;

  const number = await nextSequence('incident');
  try {
    const created = await IncidentModel.create({
      number,
      serviceId: serviceObjectId,
      title: alert.title,
      severity: alert.severity,
      status: 'open',
      active: true,
      startedAt,
      escalationLevel: 0,
      nextEscalationAt,
      timeline: [
        {
          type: 'incident_opened',
          at: now,
          message: `Incident opened by ${alert.severity} alert: ${alert.title}`,
          public: false,
          meta: { alertId: alert.id, severity: alert.severity },
        },
      ],
    });

    await AlertModel.findOneAndUpdate(
      { _id: alert.id, incidentId: trusted({ $exists: false }) },
      { $set: { incidentId: created._id } },
      { returnDocument: 'after' },
    ).exec();

    // Compute suspects automatically; never let correlation failure block incident creation.
    try {
      return await computeSuspects(created._id.toString(), options.correlationParams, now);
    } catch (err: unknown) {
      options.logger?.error(
        { err, incidentId: created._id.toString() },
        'Failed to compute suspected changes after incident creation',
      );
      return toPublicIncident(created.toObject<IncidentDoc>());
    }
  } catch (err: unknown) {
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
    const winner = await IncidentModel.findOne({ serviceId: serviceObjectId, active: true })
      .lean<IncidentDoc>()
      .exec();
    if (!winner) {
      throw err;
    }
    const updated = await attachAlertToIncident(alert, winner, now);
    return toPublicIncident(updated);
  }
}

export async function hasActiveIncident(serviceId: string): Promise<boolean> {
  if (!OBJECT_ID_RE.test(serviceId)) {
    return false;
  }
  const found = await IncidentModel.exists({
    serviceId: new Types.ObjectId(serviceId),
    active: true,
  }).exec();
  return found !== null;
}

export async function listIncidents(
  query: ListIncidentsQuery,
): Promise<{ items: PublicIncident[]; nextCursor: string | null }> {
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
  if (query.active !== undefined) {
    conditions.push({ active: query.active });
  }
  if (query.cursor) {
    const decoded = decodeIncidentCursor(query.cursor);
    if (!decoded) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Invalid pagination cursor');
    }
    const cursorId = new Types.ObjectId(decoded.id);
    conditions.push({
      $or: [
        { startedAt: trusted({ $lt: decoded.startedAt }) },
        { startedAt: decoded.startedAt, _id: trusted({ $lt: cursorId }) },
      ],
    });
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {};
  const rows = await IncidentModel.find(filter)
    .sort({ startedAt: -1, _id: -1 })
    .limit(query.limit + 1)
    .lean<IncidentDoc[]>()
    .exec();

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const serviceMap = await fetchServiceSummaries(page.map((item) => item.serviceId));
  const lastItem = page[page.length - 1];

  return {
    items: page.map((doc) => toPublicIncident(doc, serviceMap.get(doc.serviceId.toString()))),
    nextCursor:
      hasMore && lastItem
        ? encodeIncidentCursor(lastItem.startedAt, lastItem._id.toString())
        : null,
  };
}

export async function getIncidentByIdOrNumber(idOrNumber: string): Promise<PublicIncident> {
  let doc: IncidentDoc | null = null;
  if (OBJECT_ID_RE.test(idOrNumber)) {
    doc = await IncidentModel.findById(idOrNumber).lean<IncidentDoc>().exec();
  } else {
    const match = INCIDENT_CODE_RE.exec(idOrNumber);
    if (match && match[1]) {
      doc = await IncidentModel.findOne({ number: Number(match[1]) })
        .lean<IncidentDoc>()
        .exec();
    }
  }

  if (!doc) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Incident not found');
  }

  return enrichIncident(doc);
}

export async function acknowledgeIncident(
  id: string,
  actorId: string,
  now: Date = new Date(),
): Promise<PublicIncident> {
  const actorObjectId = new Types.ObjectId(actorId);
  const entry = {
    type: 'acknowledged',
    at: now,
    actorId: actorObjectId,
    message: 'Incident acknowledged',
    public: false,
  };

  const updated = await IncidentModel.findOneAndUpdate(
    { _id: id, status: 'open' },
    [
      {
        $set: {
          status: 'acknowledged',
          acknowledgedAt: now,
          assigneeId: { $ifNull: ['$assigneeId', actorObjectId] },
          nextEscalationAt: null,
          timeline: { $concatArrays: [{ $ifNull: ['$timeline', []] }, [entry]] },
          updatedAt: now,
        },
      },
    ],
    { returnDocument: 'after', timestamps: false, updatePipeline: true },
  )
    .lean<IncidentDoc>()
    .exec();

  if (updated) {
    return toPublicIncident(updated);
  }

  const exists = await IncidentModel.exists({ _id: id }).exec();
  if (!exists) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Incident not found');
  }
  throw new AppError(ERROR_CODES.INVALID_TRANSITION, 409, 'Incident cannot be acknowledged');
}

export async function resolveIncident(
  id: string,
  actorId: string,
  message?: string,
  now: Date = new Date(),
): Promise<PublicIncident> {
  const actorObjectId = new Types.ObjectId(actorId);
  const updated = await IncidentModel.findOneAndUpdate(
    { _id: id, status: trusted({ $in: ['open', 'acknowledged'] }) },
    {
      $set: {
        status: 'resolved',
        active: false,
        resolvedAt: now,
        nextEscalationAt: null,
      },
      $push: {
        timeline: {
          type: 'resolved',
          at: now,
          actorId: actorObjectId,
          message: message && message.length > 0 ? message : 'Incident resolved',
          public: false,
        },
      },
    },
    { returnDocument: 'after' },
  )
    .lean<IncidentDoc>()
    .exec();

  if (!updated) {
    const exists = await IncidentModel.exists({ _id: id }).exec();
    if (!exists) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Incident not found');
    }
    throw new AppError(ERROR_CODES.INVALID_TRANSITION, 409, 'Incident is already resolved');
  }

  await AlertModel.updateMany(
    { incidentId: updated._id, status: 'open' },
    { $set: { status: 'resolved', resolvedAt: now } },
  ).exec();

  return toPublicIncident(updated);
}

export async function addIncidentUpdate(
  id: string,
  actorId: string,
  input: AddIncidentUpdateInput,
  now: Date = new Date(),
): Promise<PublicIncident> {
  const updated = await IncidentModel.findByIdAndUpdate(
    id,
    {
      $push: {
        timeline: {
          type: 'update',
          at: now,
          actorId: new Types.ObjectId(actorId),
          message: input.message,
          public: input.public,
        },
      },
    },
    { returnDocument: 'after' },
  )
    .lean<IncidentDoc>()
    .exec();

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Incident not found');
  }
  return toPublicIncident(updated);
}

export async function assignIncident(
  id: string,
  actorId: string,
  assigneeId: string | null,
  now: Date = new Date(),
): Promise<PublicIncident> {
  let message = 'Incident unassigned';
  const update: Record<string, unknown> = {};

  if (assigneeId !== null) {
    const assignee = await UserModel.findById(assigneeId)
      .select('_id name')
      .lean<{ _id: Types.ObjectId; name: string }>()
      .exec();
    if (!assignee) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Assignee user not found');
    }
    update.$set = { assigneeId: assignee._id };
    message = `Assigned to ${assignee.name}`;
  } else {
    update.$unset = { assigneeId: 1 };
  }

  update.$push = {
    timeline: {
      type: 'assigned',
      at: now,
      actorId: new Types.ObjectId(actorId),
      message,
      public: false,
      meta: { assigneeId },
    },
  };

  const updated = await IncidentModel.findByIdAndUpdate(id, update, { returnDocument: 'after' })
    .lean<IncidentDoc>()
    .exec();

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Incident not found');
  }
  return toPublicIncident(updated);
}
