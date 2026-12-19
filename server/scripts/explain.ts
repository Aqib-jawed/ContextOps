import { MongoMemoryServer } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import { connectDb, disconnectDb } from '../src/config/db';
import { env } from '../src/config/env';
import { AlertModel } from '../src/modules/alerts/alerts.model';
import { DeploymentModel } from '../src/modules/deployments/deployments.model';
import { IncidentModel } from '../src/modules/incidents/incidents.model';
import { seedDatabase } from '../src/modules/demo/seed.service';
import { ServiceModel } from '../src/modules/services/services.model';

interface ExecutionStats {
  executionStats?: {
    nReturned?: number;
    totalKeysExamined?: number;
    totalDocsExamined?: number;
    executionTimeMillis?: number;
  };
  queryPlanner?: {
    winningPlan?: {
      stage?: string;
      inputStage?: { stage?: string; indexName?: string; inputStage?: { stage?: string } };
    };
  };
}

function summarizePlan(name: string, raw: unknown): string {
  const explain = raw as ExecutionStats;
  const stats = explain.executionStats ?? {};
  const plan = explain.queryPlanner?.winningPlan;
  const stage = plan?.inputStage?.stage
    ? `${plan.stage} -> ${plan.inputStage.stage}${plan.inputStage.indexName ? ` (${plan.inputStage.indexName})` : ''}`
    : (plan?.stage ?? 'UNKNOWN');

  return [
    `### ${name}`,
    `- Winning plan: \`${stage}\``,
    `- nReturned: \`${stats.nReturned ?? 0}\``,
    `- totalKeysExamined: \`${stats.totalKeysExamined ?? 0}\``,
    `- totalDocsExamined: \`${stats.totalDocsExamined ?? 0}\``,
    `- executionTimeMillis: \`${stats.executionTimeMillis ?? 0}ms\``,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const useMemory = process.argv.includes('--memory');
  let memoryServer: MongoMemoryServer | undefined;

  if (useMemory) {
    memoryServer = await MongoMemoryServer.create();
    await connectDb(memoryServer.getUri());
  } else {
    await connectDb(env.MONGODB_URI);
  }

  try {
    await seedDatabase({ reset: true, config: env });
    const services = await ServiceModel.find({}).select('_id slug').lean().exec();
    const targetService = services.find((s) => s.slug === 'checkout-api') ?? services[0];
    if (!targetService) {
      throw new Error('No services seeded');
    }

    const now = new Date();
    // Insert 2,500 alerts and 2,500 deployments (5,000 total documents).
    const alerts = Array.from({ length: 2500 }, (_, i) => {
      const svc = services[i % services.length];
      return {
        serviceId: (svc?._id ?? targetService._id) as Types.ObjectId,
        fingerprint: `explain-fp-${i}`,
        title: `Synthetic alert ${i}`,
        source: 'explain',
        labels: {},
        severity: i % 2 === 0 ? 'high' : 'medium',
        severityRank: i % 2 === 0 ? 3 : 2,
        count: 1,
        firstSeenAt: new Date(now.getTime() - i * 60_000),
        lastSeenAt: new Date(now.getTime() - i * 30_000),
        status: i % 5 === 0 ? 'open' : 'resolved',
      };
    });

    const deployments = Array.from({ length: 2500 }, (_, i) => {
      const svc = services[i % services.length];
      return {
        serviceId: (svc?._id ?? targetService._id) as Types.ObjectId,
        eventId: `explain-dep-${i}`,
        env: i % 4 === 0 ? 'staging' : 'production',
        version: `1.0.${i}`,
        commitSha: i.toString(16).padStart(7, '0'),
        author: 'explain',
        status: 'success',
        deployedAt: new Date(now.getTime() - i * 60_000),
        receivedAt: new Date(now.getTime() - i * 60_000),
      };
    });

    await AlertModel.insertMany(alerts);
    await DeploymentModel.insertMany(deployments);
    await IncidentModel.create({
      number: 9999,
      serviceId: targetService._id,
      title: 'Explain active incident',
      severity: 'high',
      status: 'open',
      active: true,
      startedAt: now,
      escalationLevel: 0,
      timeline: [],
    });

    await Promise.all([
      AlertModel.syncIndexes(),
      DeploymentModel.syncIndexes(),
      IncidentModel.syncIndexes(),
    ]);

    const windowStart = new Date(now.getTime() - 360 * 60_000);

    const [p1, p2, p3, p4] = await Promise.all([
      AlertModel.collection
        .find({ serviceId: targetService._id, fingerprint: 'explain-fp-5', status: 'open' })
        .explain('executionStats'),
      DeploymentModel.collection
        .find({
          serviceId: targetService._id,
          env: 'production',
          status: { $in: ['success', 'rolled_back'] },
          deployedAt: { $gte: windowStart, $lte: now },
        })
        .sort({ deployedAt: -1 })
        .explain('executionStats'),
      IncidentModel.collection
        .find({ serviceId: targetService._id, active: true })
        .explain('executionStats'),
      IncidentModel.collection
        .find({ status: 'open' })
        .sort({ startedAt: -1 })
        .explain('executionStats'),
    ]);

    process.stdout.write(
      [
        `Dataset: ${alerts.length} alerts, ${deployments.length} deployments (total ${alerts.length + deployments.length})\n`,
        summarizePlan('1. Alert upsert filter (serviceId, fingerprint, status: open)', p1),
        summarizePlan('2. Deployments by service + time window (correlation)', p2),
        summarizePlan('3. Active incident by service', p3),
        summarizePlan('4. Incidents list by status sorted startedAt desc', p4),
      ].join('\n'),
    );
  } finally {
    await disconnectDb();
    if (memoryServer) {
      await memoryServer.stop();
    }
  }
}

void main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Explain failed: ${message}\n`);
  process.exit(1);
});
