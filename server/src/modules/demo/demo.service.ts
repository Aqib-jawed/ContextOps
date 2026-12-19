import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Env } from '../../config/env';
import type { CorrelationParams } from '../../lib/correlation';
import { AppError, ERROR_CODES } from '../../lib/errors';
import type { Severity } from '../../lib/severity';
import { ingestAlert } from '../alerts/alerts.service';
import { ingestDeployment } from '../deployments/deployments.service';
import { IncidentModel } from '../incidents/incidents.model';
import {
  getIncidentByIdOrNumber,
  resolveIncident,
  type PublicIncident,
} from '../incidents/incidents.service';
import { ServiceModel } from '../services/services.model';
import type { AlertStormInput } from './demo.schemas';
import { seedDatabase } from './seed.service';

export const DEMO_NOTE = 'Demo Lab bypasses HMAC; real ingestion is signed';

export interface DemoRuntimeOptions {
  minSeverity: Severity;
  correlationParams: Partial<CorrelationParams>;
  logger: Logger;
  config: Env;
}

async function requireServiceIdBySlug(slug: string): Promise<string> {
  const svc = await ServiceModel.findOne({ slug: slug.toLowerCase() }).select('_id').lean().exec();
  if (!svc) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 404, `Service "${slug}" not found`);
  }
  return svc._id.toString();
}

export async function runBadDeployScenario(now: Date = new Date()) {
  const serviceId = await requireServiceIdBySlug('payments-api');
  const eventId = `demo-${randomUUID()}`;
  const result = await ingestDeployment(
    serviceId,
    {
      eventId,
      env: 'production',
      version: `2.9.${Math.floor(Math.random() * 90 + 10)}`,
      commitSha: randomUUID().replace(/-/g, '').slice(0, 12),
      author: 'demo-bot',
      message: '[demo] Bad timeout config rollout',
      status: 'success',
      deployedAt: now.toISOString(),
    },
    now,
  );

  if (result.duplicate) {
    throw new AppError(ERROR_CODES.CONFLICT, 409, 'Unexpected duplicate demo deployment');
  }

  return {
    deployment: result.deployment,
    meta: { demo: true },
    signed: false as const,
    note: DEMO_NOTE,
  };
}

export async function runAlertStormScenario(
  input: AlertStormInput,
  options: DemoRuntimeOptions,
  now: Date = new Date(),
) {
  const serviceId = await requireServiceIdBySlug(input.serviceSlug);
  let lastIncidentId: string | null = null;
  let lastAlertId: string | null = null;
  let lastCount = 0;

  for (let i = 0; i < input.count; i += 1) {
    const firedAt = new Date(now.getTime() + i);
    const result = await ingestAlert(
      serviceId,
      {
        eventId: `demo-${randomUUID()}`,
        title: `Upstream payment latency ${450 + i * 11}ms exceeded SLA`,
        severity: input.severity,
        source: 'demo-monitor',
        message: '[demo] Simulated alert storm event',
        labels: { env: 'production', demo: 'true' },
        firedAt: firedAt.toISOString(),
      },
      {
        minSeverity: options.minSeverity,
        correlationParams: options.correlationParams,
        logger: options.logger,
        now: firedAt,
      },
    );

    if (!result.duplicate) {
      lastAlertId = result.alert.id;
      lastCount = result.alert.count;
      if (result.alert.incidentId) {
        lastIncidentId = result.alert.incidentId;
      }
    }
  }

  const incident = lastIncidentId ? await getIncidentByIdOrNumber(lastIncidentId) : null;

  return {
    serviceSlug: input.serviceSlug,
    sentEvents: input.count,
    deduplicatedCount: lastCount,
    alertId: lastAlertId,
    incident,
    meta: { demo: true },
    signed: false as const,
    note: DEMO_NOTE,
  };
}

export async function runFullCascadeScenario(options: DemoRuntimeOptions, now: Date = new Date()) {
  // Place the bad deploy 4 minutes before the alert storm so correlation ranks it #1.
  const deployTime = new Date(now.getTime() - 4 * 60_000);
  const deployResult = await runBadDeployScenario(deployTime);
  const stormResult = await runAlertStormScenario(
    { serviceSlug: 'checkout-api', count: 25, severity: 'high' },
    options,
    now,
  );

  const incident: PublicIncident | null = stormResult.incident;
  const topSuspect = incident?.suspectedChanges[0] ?? null;

  return {
    deployment: deployResult.deployment,
    storm: {
      serviceSlug: stormResult.serviceSlug,
      sentEvents: stormResult.sentEvents,
      deduplicatedCount: stormResult.deduplicatedCount,
      alertId: stormResult.alertId,
    },
    incident,
    topSuspect,
    meta: { demo: true },
    signed: false as const,
    note: DEMO_NOTE,
  };
}

export async function runResolveAllScenario(actorId: string, now: Date = new Date()) {
  const active = await IncidentModel.find({ active: true }).select('_id').lean().exec();

  const resolvedIds: string[] = [];
  for (const inc of active) {
    try {
      const updated = await resolveIncident(
        inc._id.toString(),
        actorId,
        '[demo] Resolved via Demo Lab',
        now,
      );
      resolvedIds.push(updated.id);
    } catch {
      // Ignore if resolved concurrently by another request.
    }
  }

  return {
    resolvedCount: resolvedIds.length,
    resolvedIds,
    meta: { demo: true },
    signed: false as const,
    note: DEMO_NOTE,
  };
}

export async function runDemoReset(config: Env) {
  const result = await seedDatabase({ reset: true, config });
  return {
    ...result,
    // Never return raw secrets over HTTP on demo reset.
    createdSecrets: undefined,
    meta: { demo: true },
    signed: false as const,
    note: DEMO_NOTE,
  };
}
