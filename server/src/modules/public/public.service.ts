import { Types, trusted } from 'mongoose';
import { ECOSYSTEM_DATA, type EcosystemData } from '../../data/ecosystem';
import { deriveHealth, deriveOverallStatus, type HealthStatus } from '../../lib/health';
import { formatIncidentNumber, type IncidentStatus } from '../../lib/incident-state';
import type { Severity } from '../../lib/severity';
import { IncidentModel, type IncidentDoc } from '../incidents/incidents.model';
import { ServiceModel } from '../services/services.model';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export interface PublicStatusIncident {
  code: string;
  serviceName: string;
  serviceSlug: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  startedAt: string;
  resolvedAt: string | null;
  updates: Array<{ at: string; message: string }>;
}

export interface PublicStatusResponse {
  status: HealthStatus;
  updatedAt: string;
  services: Array<{ name: string; slug: string; status: HealthStatus }>;
  activeIncidents: PublicStatusIncident[];
  recentResolvedIncidents: PublicStatusIncident[];
}

function generatePublicTitle(serviceName: string, severity: Severity): string {
  return severity === 'critical'
    ? `${serviceName}: major outage`
    : `${serviceName}: degraded performance`;
}

function toPublicStatusIncident(
  doc: IncidentDoc,
  service: { name: string; slug: string },
): PublicStatusIncident {
  return {
    code: formatIncidentNumber(doc.number),
    serviceName: service.name,
    serviceSlug: service.slug,
    title: generatePublicTitle(service.name, doc.severity),
    severity: doc.severity,
    status: doc.status,
    startedAt: doc.startedAt.toISOString(),
    resolvedAt: doc.resolvedAt ? doc.resolvedAt.toISOString() : null,
    // Strict privacy filter: expose only entries explicitly marked public: true.
    updates: doc.timeline
      .filter((entry) => entry.public === true)
      .map((entry) => ({ at: entry.at.toISOString(), message: entry.message })),
  };
}

export async function getPublicStatus(now: Date = new Date()): Promise<PublicStatusResponse> {
  const publicServices = await ServiceModel.find({ isPublic: true })
    .select('_id name slug')
    .sort({ name: 1 })
    .lean<Array<{ _id: Types.ObjectId; name: string; slug: string }>>()
    .exec();

  const publicServiceIds = publicServices.map((svc) => svc._id);
  const serviceMap = new Map(
    publicServices.map((svc) => [svc._id.toString(), { name: svc.name, slug: svc.slug }]),
  );

  if (publicServiceIds.length === 0) {
    return {
      status: 'healthy',
      updatedAt: now.toISOString(),
      services: [],
      activeIncidents: [],
      recentResolvedIncidents: [],
    };
  }

  const sevenDaysAgo = new Date(now.getTime() - SEVEN_DAYS_MS);

  const [activeDocs, resolvedDocs] = await Promise.all([
    IncidentModel.find({
      serviceId: trusted({ $in: publicServiceIds }),
      active: true,
    })
      .select('number serviceId severity status startedAt resolvedAt timeline')
      .sort({ startedAt: -1 })
      .lean<IncidentDoc[]>()
      .exec(),
    IncidentModel.find({
      serviceId: trusted({ $in: publicServiceIds }),
      status: 'resolved',
      resolvedAt: trusted({ $gte: sevenDaysAgo, $lte: now }),
    })
      .select('number serviceId severity status startedAt resolvedAt timeline')
      .sort({ resolvedAt: -1 })
      .lean<IncidentDoc[]>()
      .exec(),
  ]);

  const activeSeverityByService = new Map<string, Severity>();
  for (const inc of activeDocs) {
    activeSeverityByService.set(inc.serviceId.toString(), inc.severity);
  }

  const services = publicServices.map((svc) => ({
    name: svc.name,
    slug: svc.slug,
    status: deriveHealth(activeSeverityByService.get(svc._id.toString()) ?? null),
  }));

  const mapIncidents = (docs: IncidentDoc[]): PublicStatusIncident[] => {
    const result: PublicStatusIncident[] = [];
    for (const doc of docs) {
      const svc = serviceMap.get(doc.serviceId.toString());
      if (svc) {
        result.push(toPublicStatusIncident(doc, svc));
      }
    }
    return result;
  };

  return {
    status: deriveOverallStatus(services.map((s) => s.status)),
    updatedAt: now.toISOString(),
    services,
    activeIncidents: mapIncidents(activeDocs),
    recentResolvedIncidents: mapIncidents(resolvedDocs),
  };
}

export function getEcosystem(): EcosystemData {
  return ECOSYSTEM_DATA;
}
