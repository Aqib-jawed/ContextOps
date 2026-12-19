import { Types, trusted } from 'mongoose';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { downstreamDistances, upstreamDistances } from '../../lib/graph';
import { deriveHealth, type HealthStatus } from '../../lib/health';
import { formatIncidentNumber } from '../../lib/incident-state';
import type { Severity } from '../../lib/severity';
import { AlertModel, type AlertDoc } from '../alerts/alerts.model';
import { DeploymentModel, type DeploymentDoc } from '../deployments/deployments.model';
import { IncidentModel, type IncidentDoc } from '../incidents/incidents.model';
import { ServiceModel, type ServiceDoc } from './services.model';

export interface TimelineItem {
  type: 'deployment' | 'alert' | 'incident';
  at: string;
  title: string;
  detail: string;
  refId: string;
  severity?: Severity;
}

export interface ImpactNode {
  id: string;
  slug: string;
  name: string;
  hops: number;
  health: HealthStatus;
}

export interface ServiceImpact {
  upstream: ImpactNode[];
  downstream: ImpactNode[];
  downstreamAtRisk: number;
}

function compareStringsDesc(a: string, b: string): number {
  if (a > b) return -1;
  if (a < b) return 1;
  return 0;
}

function encodeTimelineCursor(at: string, refId: string): string {
  return Buffer.from(JSON.stringify({ at, refId }), 'utf8').toString('base64url');
}

function decodeTimelineCursor(
  cursor: string,
): { atMs: number; atDate: Date; refId: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('at' in parsed) ||
      !('refId' in parsed)
    ) {
      return null;
    }
    const { at, refId } = parsed as { at: unknown; refId: unknown };
    if (typeof at !== 'string' || typeof refId !== 'string' || refId.length === 0) {
      return null;
    }
    const atDate = new Date(at);
    if (Number.isNaN(atDate.getTime())) {
      return null;
    }
    return { atMs: atDate.getTime(), atDate, refId };
  } catch {
    return null;
  }
}

export async function getServiceTimeline(
  serviceId: string,
  input: { limit: number; cursor?: string },
): Promise<{ items: TimelineItem[]; nextCursor: string | null }> {
  const exists = await ServiceModel.exists({ _id: serviceId }).exec();
  if (!exists) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Service not found');
  }

  let cursor: { atMs: number; atDate: Date; refId: string } | null = null;
  if (input.cursor) {
    cursor = decodeTimelineCursor(input.cursor);
    if (!cursor) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'Invalid pagination cursor');
    }
  }

  const serviceObjectId = new Types.ObjectId(serviceId);
  const fetchLimit = input.limit + 1;

  const deploymentFilter = cursor
    ? { serviceId: serviceObjectId, deployedAt: trusted({ $lte: cursor.atDate }) }
    : { serviceId: serviceObjectId };
  const alertFilter = cursor
    ? { serviceId: serviceObjectId, lastSeenAt: trusted({ $lte: cursor.atDate }) }
    : { serviceId: serviceObjectId };
  const incidentFilter = cursor
    ? { serviceId: serviceObjectId, 'timeline.at': trusted({ $lte: cursor.atDate }) }
    : { serviceId: serviceObjectId };

  const [deployments, alerts, incidents] = await Promise.all([
    DeploymentModel.find(deploymentFilter)
      .sort({ deployedAt: -1, _id: -1 })
      .limit(fetchLimit)
      .lean<DeploymentDoc[]>()
      .exec(),
    AlertModel.find(alertFilter)
      .sort({ lastSeenAt: -1, _id: -1 })
      .limit(fetchLimit)
      .lean<AlertDoc[]>()
      .exec(),
    IncidentModel.find(incidentFilter)
      .sort({ startedAt: -1, _id: -1 })
      .limit(fetchLimit)
      .lean<IncidentDoc[]>()
      .exec(),
  ]);

  const candidates: Array<TimelineItem & { atMs: number }> = [];

  for (const dep of deployments) {
    candidates.push({
      type: 'deployment',
      at: dep.deployedAt.toISOString(),
      atMs: dep.deployedAt.getTime(),
      title: `Deployed ${dep.version} (${dep.env})`,
      detail: `${dep.commitSha.slice(0, 7)} by ${dep.author} · ${dep.status}`,
      refId: dep._id.toString(),
    });
  }

  for (const alert of alerts) {
    candidates.push({
      type: 'alert',
      at: alert.lastSeenAt.toISOString(),
      atMs: alert.lastSeenAt.getTime(),
      title: alert.title,
      detail: `${alert.source} · count ${alert.count} · ${alert.status}`,
      refId: alert._id.toString(),
      severity: alert.severity,
    });
  }

  for (const inc of incidents) {
    const code = formatIncidentNumber(inc.number);
    inc.timeline.forEach((entry, index) => {
      candidates.push({
        type: 'incident',
        at: entry.at.toISOString(),
        atMs: entry.at.getTime(),
        title: `${code}: ${entry.type.replace(/_/g, ' ')}`,
        detail: entry.message,
        refId: `${inc._id.toString()}:${index}`,
        severity: inc.severity,
      });
    });
  }

  const filtered = cursor
    ? candidates.filter(
        (item) =>
          item.atMs < cursor.atMs || (item.atMs === cursor.atMs && item.refId < cursor.refId),
      )
    : candidates;

  filtered.sort((a, b) => {
    if (b.atMs !== a.atMs) return b.atMs - a.atMs;
    return compareStringsDesc(a.refId, b.refId);
  });

  const hasMore = filtered.length > input.limit;
  const page = hasMore ? filtered.slice(0, input.limit) : filtered;
  const lastItem = page[page.length - 1];

  return {
    items: page.map(({ atMs: _ignored, ...item }) => item),
    nextCursor: hasMore && lastItem ? encodeTimelineCursor(lastItem.at, lastItem.refId) : null,
  };
}

export async function getServiceImpact(serviceId: string): Promise<ServiceImpact> {
  const [services, activeIncidents] = await Promise.all([
    ServiceModel.find({})
      .select('_id slug name dependsOn')
      .lean<Array<Pick<ServiceDoc, '_id' | 'slug' | 'name' | 'dependsOn'>>>()
      .exec(),
    IncidentModel.find({ active: true })
      .select('serviceId severity')
      .lean<Array<{ serviceId: Types.ObjectId; severity: Severity }>>()
      .exec(),
  ]);

  const serviceById = new Map(services.map((s) => [s._id.toString(), s]));
  if (!serviceById.has(serviceId)) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, 'Service not found');
  }

  const healthByService = new Map<string, HealthStatus>();
  for (const inc of activeIncidents) {
    healthByService.set(inc.serviceId.toString(), deriveHealth(inc.severity));
  }

  const adjacency = new Map<string, string[]>();
  for (const svc of services) {
    adjacency.set(
      svc._id.toString(),
      svc.dependsOn.map((id) => id.toString()),
    );
  }

  const toNodes = (distanceMap: Map<string, number>): ImpactNode[] => {
    const nodes: ImpactNode[] = [];
    for (const [id, hops] of distanceMap.entries()) {
      if (hops === 0) continue;
      const svc = serviceById.get(id);
      if (!svc) continue;
      nodes.push({
        id,
        slug: svc.slug,
        name: svc.name,
        hops,
        health: healthByService.get(id) ?? 'healthy',
      });
    }
    return nodes.sort((a, b) => {
      if (a.hops !== b.hops) return a.hops - b.hops;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  };

  const upstream = toNodes(upstreamDistances(adjacency, serviceId, 3));
  const downstream = toNodes(downstreamDistances(adjacency, serviceId, 3));
  const downstreamAtRisk = downstream.filter((node) => node.health !== 'healthy').length;

  return { upstream, downstream, downstreamAtRisk };
}
