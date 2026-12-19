import { Types, trusted } from 'mongoose';
import type { Logger } from 'pino';
import { formatIncidentNumber } from '../lib/incident-state';
import { IncidentModel, type IncidentDoc } from '../modules/incidents/incidents.model';
import {
  DEFAULT_ESCALATION_STEPS,
  ServiceModel,
  type EscalationPolicy,
  type EscalationStep,
} from '../modules/services/services.model';

const MAX_ESCALATIONS_PER_TICK = 100;

function resolvePolicySteps(policy?: EscalationPolicy): EscalationStep[] {
  if (policy?.steps && policy.steps.length > 0) {
    return policy.steps;
  }
  return DEFAULT_ESCALATION_STEPS;
}

export async function runEscalationTick(now: Date = new Date(), logger?: Logger): Promise<number> {
  const due = await IncidentModel.find({
    active: true,
    status: 'open',
    nextEscalationAt: trusted({ $ne: null, $lte: now }),
  })
    .sort({ nextEscalationAt: 1 })
    .limit(MAX_ESCALATIONS_PER_TICK)
    .lean<IncidentDoc[]>()
    .exec();

  if (due.length === 0) {
    return 0;
  }

  const serviceIds = [...new Set(due.map((inc) => inc.serviceId.toString()))].map(
    (id) => new Types.ObjectId(id),
  );
  const services = await ServiceModel.find({ _id: trusted({ $in: serviceIds }) })
    .select('_id escalationPolicy')
    .lean<Array<{ _id: Types.ObjectId; escalationPolicy?: EscalationPolicy }>>()
    .exec();
  const policyByService = new Map(services.map((s) => [s._id.toString(), s.escalationPolicy]));

  let escalatedCount = 0;

  for (const incident of due) {
    const steps = resolvePolicySteps(policyByService.get(incident.serviceId.toString()));
    const currentLevel = incident.escalationLevel;
    const currentStep = steps[currentLevel];

    if (!currentStep) {
      // Policy exhausted or shortened: clear nextEscalationAt safely.
      await IncidentModel.findOneAndUpdate(
        { _id: incident._id, active: true, status: 'open', escalationLevel: currentLevel },
        { $set: { nextEscalationAt: null } },
      ).exec();
      continue;
    }

    const nextLevel = currentLevel + 1;
    const nextStep = steps[nextLevel];
    const nextEscalationAt = nextStep
      ? new Date(incident.startedAt.getTime() + nextStep.afterMinutes * 60_000)
      : null;

    // Atomic guard ensures two instances or parallel ticks never escalate the same level twice.
    const updated = await IncidentModel.findOneAndUpdate(
      {
        _id: incident._id,
        active: true,
        status: 'open',
        escalationLevel: currentLevel,
      },
      {
        $set: { escalationLevel: nextLevel, nextEscalationAt },
        $push: {
          timeline: {
            type: 'escalated',
            at: now,
            message: `Escalated to ${currentStep.notifyRole} (simulated notification)`,
            public: false,
            meta: { level: nextLevel, notifyRole: currentStep.notifyRole },
          },
        },
      },
      { returnDocument: 'after' },
    )
      .lean<IncidentDoc>()
      .exec();

    if (updated) {
      escalatedCount += 1;
      logger?.info(
        {
          incidentId: updated._id.toString(),
          code: formatIncidentNumber(updated.number),
          level: nextLevel,
          notifyRole: currentStep.notifyRole,
        },
        'Incident escalated',
      );
    }
  }

  return escalatedCount;
}
