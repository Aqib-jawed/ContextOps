import { Types, trusted } from 'mongoose';
import { decryptSecret, encryptSecret, generateWebhookSecret } from '../../lib/crypto';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { detectCycle } from '../../lib/graph';
import { deriveHealth, type HealthStatus } from '../../lib/health';
import { formatIncidentNumber } from '../../lib/incident-state';
import { decodeCursor, encodeCursor } from '../../lib/pagination';
import type { Severity } from '../../lib/severity';
import { IncidentModel } from '../incidents/incidents.model';
import { ServiceModel, type EscalationPolicy, type ServiceDoc } from './services.model';
import {
  OBJECT_ID_RE,
  slugSchema,
  type CreateServiceInput,
  type EscalationPolicyInput,
  type ListServicesQuery,
  type UpdateServiceInput,
} from './services.schemas';

export interface PublicService {
  id: string;
  name: string;
  slug: string;
  description: string;
  repoUrl: string;
  owner: string;
  tier: 1 | 2 | 3;
  isPublic: boolean;
  dependsOn: string[];
  secretRotatedAt: string | null;
  escalationPolicy: EscalationPolicy;
  health?: HealthStatus;
  activeIncidentId?: string | null;
  activeIncidentNumber?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceWithSecret extends PublicService {
  webhookSecret: string;
}

export interface RotatedSecretResult {
  id: string;
  slug: string;
  webhookSecret: string;
  secretRotatedAt: string;
}

export interface GraphResponse {
  nodes: Array<{ id: string; slug: string; name: string; tier: 1 | 2 | 3; isPublic: boolean }>;
  edges: Array<{ from: string; to: string }>;
}

const NEW_NODE_KEY = '__new_service__';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

function slugifyName(name: string): string {
  const candidate = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');

  const parsed = slugSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      400,
      'Could not derive a valid slug from name; please provide slug explicitly',
    );
  }
  return parsed.data;
}

export function toPublicService(doc: ServiceDoc): PublicService {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description,
    repoUrl: doc.repoUrl,
    owner: doc.owner,
    tier: doc.tier,
    isPublic: doc.isPublic,
    dependsOn: doc.dependsOn.map((depId) => depId.toString()),
    secretRotatedAt: doc.secretRotatedAt ? doc.secretRotatedAt.toISOString() : null,
    escalationPolicy: {
      steps: doc.escalationPolicy.steps.map((step) => ({
        afterMinutes: step.afterMinutes,
        notifyRole: step.notifyRole,
      })),
    },
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

async function assertValidDependencies(
  targetId: string | null,
  dependsOnIds: string[],
): Promise<Types.ObjectId[]> {
  const uniqueIds = [...new Set(dependsOnIds)];

  if (targetId && uniqueIds.includes(targetId)) {
    throw new AppError(ERROR_CODES.CYCLE_DETECTED, 409, 'A service cannot depend on itself', {
      cycle: [targetId, targetId],
    });
  }

  if (uniqueIds.length === 0) {
    return [];
  }

  const objectIds = uniqueIds.map((id) => new Types.ObjectId(id));
  const found = await ServiceModel.find({ _id: trusted({ $in: objectIds }) })
    .select('_id')
    .lean<Array<{ _id: Types.ObjectId }>>()
    .exec();

  const foundSet = new Set(found.map((doc) => doc._id.toString()));
  const missing = uniqueIds.filter((id) => !foundSet.has(id));
  if (missing.length > 0) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Unknown dependency service id(s)', {
      missing,
    });
  }

  const allServices = await ServiceModel.find({})
    .select('_id dependsOn')
    .lean<Array<{ _id: Types.ObjectId; dependsOn: Types.ObjectId[] }>>()
    .exec();

  const adjacency = new Map<string, string[]>();
  for (const svc of allServices) {
    adjacency.set(
      svc._id.toString(),
      svc.dependsOn.map((depId) => depId.toString()),
    );
  }
  adjacency.set(targetId ?? NEW_NODE_KEY, uniqueIds);

  const cycle = detectCycle(adjacency);
  if (cycle) {
    throw new AppError(ERROR_CODES.CYCLE_DETECTED, 409, 'Dependency introduces a cycle', {
      cycle,
    });
  }

  return objectIds;
}

export async function createService(
  input: CreateServiceInput,
  encryptionKey: string,
): Promise<ServiceWithSecret> {
  const slug = input.slug ?? slugifyName(input.name);
  const dependsOn = await assertValidDependencies(null, input.dependsOn);
  const plaintextSecret = generateWebhookSecret();
  const encryptedSecret = encryptSecret(plaintextSecret, encryptionKey);

  try {
    const doc = await ServiceModel.create({
      name: input.name,
      slug,
      description: input.description,
      repoUrl: input.repoUrl,
      owner: input.owner,
      tier: input.tier,
      isPublic: input.isPublic,
      dependsOn,
      webhookSecret: encryptedSecret,
    });
    return {
      ...toPublicService(doc.toObject<ServiceDoc>()),
      webhookSecret: plaintextSecret,
    };
  } catch (err: unknown) {
    if (isDuplicateKeyError(err)) {
      throw new AppError(ERROR_CODES.CONFLICT, 409, 'Service name or slug already exists');
    }
    throw err;
  }
}

interface ActiveIncidentSummary {
  _id: Types.ObjectId;
  serviceId: Types.ObjectId;
  number: number;
  severity: Severity;
}

async function fetchActiveIncidentMap(
  serviceIds: Types.ObjectId[],
): Promise<Map<string, ActiveIncidentSummary>> {
  if (serviceIds.length === 0) {
    return new Map();
  }
  const active = await IncidentModel.find({
    serviceId: trusted({ $in: serviceIds }),
    active: true,
  })
    .select('_id serviceId number severity')
    .lean<ActiveIncidentSummary[]>()
    .exec();

  return new Map(active.map((inc) => [inc.serviceId.toString(), inc]));
}

function attachHealth(
  service: PublicService,
  activeIncident?: ActiveIncidentSummary,
): PublicService {
  return {
    ...service,
    health: deriveHealth(activeIncident?.severity ?? null),
    activeIncidentId: activeIncident ? activeIncident._id.toString() : null,
    activeIncidentNumber: activeIncident ? formatIncidentNumber(activeIncident.number) : null,
  };
}

export async function listServices(
  query: ListServicesQuery,
): Promise<{ items: PublicService[]; nextCursor: string | null }> {
  const filter: Record<string, unknown> = {};

  if (query.cursor) {
    const decodedId = decodeCursor(query.cursor);
    if (!decodedId || !OBJECT_ID_RE.test(decodedId)) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Invalid pagination cursor');
    }
    filter._id = trusted({ $lt: new Types.ObjectId(decodedId) });
  }

  if (query.tier !== undefined) {
    filter.tier = query.tier;
  }

  if (query.q && query.q.length > 0) {
    filter.name = trusted({ $regex: escapeRegex(query.q), $options: 'i' });
  }

  const rows = await ServiceModel.find(filter)
    .sort({ _id: -1 })
    .limit(query.limit + 1)
    .lean<ServiceDoc[]>()
    .exec();

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const healthMap = await fetchActiveIncidentMap(page.map((doc) => doc._id));
  const lastItem = page[page.length - 1];

  return {
    items: page.map((doc) => attachHealth(toPublicService(doc), healthMap.get(doc._id.toString()))),
    nextCursor: hasMore && lastItem ? encodeCursor(lastItem._id.toString()) : null,
  };
}

export async function getServiceByIdOrSlug(idOrSlug: string): Promise<PublicService> {
  const filter = OBJECT_ID_RE.test(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug.toLowerCase() };

  const service = await ServiceModel.findOne(filter).lean<ServiceDoc>().exec();
  if (!service) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Service not found');
  }
  const healthMap = await fetchActiveIncidentMap([service._id]);
  return attachHealth(toPublicService(service), healthMap.get(service._id.toString()));
}

export async function updateService(id: string, input: UpdateServiceInput): Promise<PublicService> {
  const existing = await ServiceModel.findById(id).lean<ServiceDoc>().exec();
  if (!existing) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Service not found');
  }

  const updateFields: Record<string, unknown> = {};
  if (input.name !== undefined) updateFields.name = input.name;
  if (input.description !== undefined) updateFields.description = input.description;
  if (input.repoUrl !== undefined) updateFields.repoUrl = input.repoUrl;
  if (input.owner !== undefined) updateFields.owner = input.owner;
  if (input.tier !== undefined) updateFields.tier = input.tier;
  if (input.isPublic !== undefined) updateFields.isPublic = input.isPublic;
  if (input.dependsOn !== undefined) {
    updateFields.dependsOn = await assertValidDependencies(id, input.dependsOn);
  }

  try {
    const updated = await ServiceModel.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { returnDocument: 'after' },
    )
      .lean<ServiceDoc>()
      .exec();

    if (!updated) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Service not found');
    }
    return toPublicService(updated);
  } catch (err: unknown) {
    if (isDuplicateKeyError(err)) {
      throw new AppError(ERROR_CODES.CONFLICT, 409, 'Service name already exists');
    }
    throw err;
  }
}

export async function deleteService(id: string): Promise<{ id: string; deleted: true }> {
  const existing = await ServiceModel.findById(id).lean<ServiceDoc>().exec();
  if (!existing) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Service not found');
  }

  const dependents = await ServiceModel.find({ dependsOn: existing._id })
    .select('_id slug name')
    .lean<Array<{ _id: Types.ObjectId; slug: string; name: string }>>()
    .exec();

  if (dependents.length > 0) {
    throw new AppError(
      ERROR_CODES.CONFLICT,
      409,
      'Cannot delete service while other services depend on it',
      {
        dependents: dependents.map((dep) => ({
          id: dep._id.toString(),
          slug: dep.slug,
          name: dep.name,
        })),
      },
    );
  }

  const activeIncident = await IncidentModel.exists({
    serviceId: existing._id,
    active: true,
  }).exec();
  if (activeIncident) {
    throw new AppError(
      ERROR_CODES.CONFLICT,
      409,
      'Cannot delete service while it has an active incident',
    );
  }

  await ServiceModel.findByIdAndDelete(id).exec();
  return { id, deleted: true };
}

export async function rotateServiceSecret(
  id: string,
  encryptionKey: string,
  now: Date = new Date(),
): Promise<RotatedSecretResult> {
  const plaintextSecret = generateWebhookSecret();
  const encryptedSecret = encryptSecret(plaintextSecret, encryptionKey);

  const updated = await ServiceModel.findByIdAndUpdate(
    id,
    { $set: { webhookSecret: encryptedSecret, secretRotatedAt: now } },
    { returnDocument: 'after' },
  )
    .lean<ServiceDoc>()
    .exec();

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Service not found');
  }

  return {
    id: updated._id.toString(),
    slug: updated.slug,
    webhookSecret: plaintextSecret,
    secretRotatedAt: now.toISOString(),
  };
}

export async function getGraph(): Promise<GraphResponse> {
  const services = await ServiceModel.find({})
    .select('_id slug name tier isPublic dependsOn')
    .sort({ slug: 1 })
    .lean<ServiceDoc[]>()
    .exec();

  const nodes = services.map((svc) => ({
    id: svc._id.toString(),
    slug: svc.slug,
    name: svc.name,
    tier: svc.tier,
    isPublic: svc.isPublic,
  }));

  const edges: Array<{ from: string; to: string }> = [];
  for (const svc of services) {
    const fromId = svc._id.toString();
    for (const depId of svc.dependsOn) {
      edges.push({ from: fromId, to: depId.toString() });
    }
  }

  return { nodes, edges };
}

export async function updateEscalationPolicy(
  id: string,
  policy: EscalationPolicyInput,
): Promise<PublicService> {
  const updated = await ServiceModel.findByIdAndUpdate(
    id,
    { $set: { escalationPolicy: policy } },
    { returnDocument: 'after' },
  )
    .lean<ServiceDoc>()
    .exec();

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Service not found');
  }
  return toPublicService(updated);
}

// Internal helper for webhook lookup. Never expose secrets through routes.
export async function findServiceIdBySlug(slug: string): Promise<string | null> {
  const doc = await ServiceModel.findOne({ slug: slug.toLowerCase() })
    .select('_id')
    .lean<{ _id: Types.ObjectId }>()
    .exec();

  return doc ? doc._id.toString() : null;
}

// Internal helper for webhook signature verification. Never expose through a route.
export async function getServiceSecret(
  serviceId: string,
  encryptionKey: string,
): Promise<string | null> {
  if (!OBJECT_ID_RE.test(serviceId)) {
    return null;
  }
  const doc = await ServiceModel.findById(serviceId)
    .select('+webhookSecret')
    .lean<ServiceDoc>()
    .exec();

  if (!doc || !doc.webhookSecret) {
    return null;
  }
  return decryptSecret(doc.webhookSecret, encryptionKey);
}
