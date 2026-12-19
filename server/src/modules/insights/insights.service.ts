import { Types, trusted } from 'mongoose';
import { deriveHealth, type HealthStatus } from '../../lib/health';
import { formatIncidentNumber, type IncidentStatus } from '../../lib/incident-state';
import type { Severity } from '../../lib/severity';
import { AlertModel } from '../alerts/alerts.model';
import { DeploymentModel, type DeploymentDoc } from '../deployments/deployments.model';
import { IncidentModel, type IncidentDoc } from '../incidents/incidents.model';
import { ServiceModel } from '../services/services.model';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface DashboardSummary {
  openIncidentsBySeverity: Record<Severity, number>;
  servicesByHealth: Record<HealthStatus, number>;
  recentDeployments: Array<{
    id: string;
    serviceId: string;
    service: { id: string; name: string; slug: string } | null;
    env: string;
    version: string;
    commitSha: string;
    author: string;
    status: string;
    deployedAt: string;
  }>;
  recentIncidents: Array<{
    id: string;
    number: number;
    code: string;
    serviceId: string;
    service: { id: string; name: string; slug: string } | null;
    title: string;
    severity: Severity;
    status: IncidentStatus;
    active: boolean;
    startedAt: string;
    resolvedAt: string | null;
  }>;
  mttrMinutes30d: number | null;
  rawAlertEvents24h: number;
  uniqueAlerts24h: number;
  noiseReductionPercent: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function getDashboardSummary(now: Date = new Date()): Promise<DashboardSummary> {
  const thirtyDaysAgo = new Date(now.getTime() - THIRTY_DAYS_MS);
  const twentyFourHoursAgo = new Date(now.getTime() - TWENTY_FOUR_HOURS_MS);

  const [
    severityBuckets,
    allServices,
    activeIncidents,
    recentDeployments,
    recentIncidents,
    mttrAgg,
    alertAgg,
  ] = await Promise.all([
    IncidentModel.aggregate<{ _id: Severity; count: number }>([
      { $match: { active: true } },
      { $group: { _id: '$severity', count: { $sum: 1 } } },
    ]).exec(),
    ServiceModel.find({})
      .select('_id name slug')
      .lean<Array<{ _id: Types.ObjectId; name: string; slug: string }>>()
      .exec(),
    IncidentModel.find({ active: true })
      .select('serviceId severity')
      .lean<Array<{ serviceId: Types.ObjectId; severity: Severity }>>()
      .exec(),
    DeploymentModel.find({})
      .sort({ deployedAt: -1, _id: -1 })
      .limit(10)
      .lean<DeploymentDoc[]>()
      .exec(),
    IncidentModel.find({}).sort({ startedAt: -1, _id: -1 }).limit(5).lean<IncidentDoc[]>().exec(),
    IncidentModel.aggregate<{ avgMs: number }>([
      {
        $match: {
          status: 'resolved',
          resolvedAt: { $gte: thirtyDaysAgo, $lte: now },
        },
      },
      {
        $project: {
          durationMs: { $subtract: ['$resolvedAt', '$startedAt'] },
        },
      },
      {
        $group: {
          _id: null,
          avgMs: { $avg: '$durationMs' },
        },
      },
    ]).exec(),
    AlertModel.aggregate<{ raw: number; unique: number }>([
      { $match: { lastSeenAt: trusted({ $gte: twentyFourHoursAgo, $lte: now }) } },
      {
        $group: {
          _id: null,
          raw: { $sum: '$count' },
          unique: { $sum: 1 },
        },
      },
    ]).exec(),
  ]);

  const openIncidentsBySeverity: Record<Severity, number> = {
    low: 0,
    medium: 0,
    high: 0,
    critical: 0,
  };
  for (const bucket of severityBuckets) {
    openIncidentsBySeverity[bucket._id] = bucket.count;
  }

  const serviceById = new Map(
    allServices.map((s) => [
      s._id.toString(),
      { id: s._id.toString(), name: s.name, slug: s.slug },
    ]),
  );

  const activeSeverityByService = new Map<string, Severity>();
  for (const inc of activeIncidents) {
    activeSeverityByService.set(inc.serviceId.toString(), inc.severity);
  }

  const servicesByHealth: Record<HealthStatus, number> = {
    healthy: 0,
    degraded: 0,
    down: 0,
  };
  for (const svc of allServices) {
    const health = deriveHealth(activeSeverityByService.get(svc._id.toString()) ?? null);
    servicesByHealth[health] += 1;
  }

  const mttrRow = mttrAgg[0];
  const mttrMinutes30d =
    mttrRow && Number.isFinite(mttrRow.avgMs) ? round2(mttrRow.avgMs / 60_000) : null;

  const rawAlertEvents24h = alertAgg[0]?.raw ?? 0;
  const uniqueAlerts24h = alertAgg[0]?.unique ?? 0;
  const noiseReductionPercent =
    rawAlertEvents24h > 0
      ? round2(((rawAlertEvents24h - uniqueAlerts24h) / rawAlertEvents24h) * 100)
      : 0;

  return {
    openIncidentsBySeverity,
    servicesByHealth,
    recentDeployments: recentDeployments.map((dep) => ({
      id: dep._id.toString(),
      serviceId: dep.serviceId.toString(),
      service: serviceById.get(dep.serviceId.toString()) ?? null,
      env: dep.env,
      version: dep.version,
      commitSha: dep.commitSha,
      author: dep.author,
      status: dep.status,
      deployedAt: dep.deployedAt.toISOString(),
    })),
    recentIncidents: recentIncidents.map((inc) => ({
      id: inc._id.toString(),
      number: inc.number,
      code: formatIncidentNumber(inc.number),
      serviceId: inc.serviceId.toString(),
      service: serviceById.get(inc.serviceId.toString()) ?? null,
      title: inc.title,
      severity: inc.severity,
      status: inc.status,
      active: inc.active,
      startedAt: inc.startedAt.toISOString(),
      resolvedAt: inc.resolvedAt ? inc.resolvedAt.toISOString() : null,
    })),
    mttrMinutes30d,
    rawAlertEvents24h,
    uniqueAlerts24h,
    noiseReductionPercent,
  };
}
