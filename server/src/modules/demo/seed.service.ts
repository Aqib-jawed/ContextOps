import bcrypt from 'bcryptjs';
import type { Types } from 'mongoose';
import type { Env } from '../../config/env';
import { encryptSecret, generateWebhookSecret } from '../../lib/crypto';
import { formatIncidentNumber } from '../../lib/incident-state';
import type { Role } from '../../lib/roles';
import { AlertModel } from '../alerts/alerts.model';
import { DeploymentModel } from '../deployments/deployments.model';
import { CounterModel } from '../incidents/counter.model';
import { IncidentModel } from '../incidents/incidents.model';
import { ServiceModel } from '../services/services.model';
import { UserModel } from '../users/users.model';
import { WebhookDeliveryModel } from '../webhooks/webhook-delivery.model';

const DEFAULT_DEMO_ADMIN_EMAIL = 'admin@contextops.dev';
const DEFAULT_DEMO_PASSWORD = 'DemoPass123!';

interface SeedServiceDef {
  slug: string;
  name: string;
  description: string;
  owner: string;
  tier: 1 | 2 | 3;
  isPublic: boolean;
  dependsOn: string[];
}

// Matches PROJECT.md section 14 topology exactly.
const SEED_SERVICES: SeedServiceDef[] = [
  {
    slug: 'web-app',
    name: 'Web App',
    description: 'Customer-facing web portal and storefront.',
    owner: 'Frontend Team',
    tier: 1,
    isPublic: true,
    dependsOn: ['api-gateway'],
  },
  {
    slug: 'api-gateway',
    name: 'API Gateway',
    description: 'Edge routing, TLS termination, and auth enforcement.',
    owner: 'Platform Team',
    tier: 1,
    isPublic: true,
    dependsOn: ['auth-service', 'checkout-api'],
  },
  {
    slug: 'auth-service',
    name: 'Auth Service',
    description: 'Internal token issuance and session validation.',
    owner: 'Identity Team',
    tier: 1,
    isPublic: false,
    dependsOn: [],
  },
  {
    slug: 'checkout-api',
    name: 'Checkout API',
    description: 'Order orchestration and cart finalization.',
    owner: 'Commerce Team',
    tier: 1,
    isPublic: true,
    dependsOn: ['payments-api', 'inventory-api'],
  },
  {
    slug: 'payments-api',
    name: 'Payments API',
    description: 'Payment provider integration and ledger writes.',
    owner: 'Payments Team',
    tier: 1,
    isPublic: true,
    dependsOn: ['notification-worker'],
  },
  {
    slug: 'inventory-api',
    name: 'Inventory API',
    description: 'Stock checks and reservation locks.',
    owner: 'Fulfillment Team',
    tier: 2,
    isPublic: true,
    dependsOn: [],
  },
  {
    slug: 'notification-worker',
    name: 'Notification Worker',
    description: 'Asynchronous receipt and alert dispatch worker.',
    owner: 'Messaging Team',
    tier: 3,
    isPublic: true,
    dependsOn: [],
  },
];

export interface SeedResult {
  reset: boolean;
  usersCount: number;
  servicesCount: number;
  deploymentsCount: number;
  incidentsCount: number;
  createdSecrets: Array<{ slug: string; webhookSecret: string }>;
  demoCredentials: Array<{ role: Role; email: string }>;
}

type SeedConfig = Pick<
  Env,
  'BCRYPT_ROUNDS' | 'SECRETS_ENCRYPTION_KEY' | 'SEED_ADMIN_EMAIL' | 'SEED_ADMIN_PASSWORD'
>;

export async function seedDatabase(options: {
  reset: boolean;
  config: SeedConfig;
  now?: Date;
}): Promise<SeedResult> {
  const now = options.now ?? new Date();

  if (options.reset) {
    // Wipe only ContextOps collections.
    await Promise.all([
      IncidentModel.deleteMany({}).exec(),
      AlertModel.deleteMany({}).exec(),
      DeploymentModel.deleteMany({}).exec(),
      WebhookDeliveryModel.deleteMany({}).exec(),
      ServiceModel.deleteMany({}).exec(),
      UserModel.deleteMany({}).exec(),
      CounterModel.deleteMany({}).exec(),
    ]);
  }

  const adminEmail =
    options.config.SEED_ADMIN_EMAIL && options.config.SEED_ADMIN_EMAIL.length > 0
      ? options.config.SEED_ADMIN_EMAIL.toLowerCase()
      : DEFAULT_DEMO_ADMIN_EMAIL;
  const demoPassword =
    options.config.SEED_ADMIN_PASSWORD && options.config.SEED_ADMIN_PASSWORD.length >= 10
      ? options.config.SEED_ADMIN_PASSWORD
      : DEFAULT_DEMO_PASSWORD;

  const seedUsers: Array<{ name: string; email: string; role: Role }> = [
    { name: 'ContextOps Admin', email: adminEmail, role: 'admin' },
    { name: 'On-Call Member', email: 'member@contextops.dev', role: 'member' },
    { name: 'Read-Only Viewer', email: 'viewer@contextops.dev', role: 'viewer' },
  ];

  const passwordHash = await bcrypt.hash(demoPassword, options.config.BCRYPT_ROUNDS);
  for (const user of seedUsers) {
    await UserModel.findOneAndUpdate(
      { email: user.email },
      {
        $setOnInsert: {
          name: user.name,
          email: user.email,
          role: user.role,
          passwordHash,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).exec();
  }

  const createdSecrets: Array<{ slug: string; webhookSecret: string }> = [];
  const serviceIdBySlug = new Map<string, Types.ObjectId>();

  // Pass 1: create services without dependsOn so all ObjectIds exist.
  for (const svc of SEED_SERVICES) {
    const existing = await ServiceModel.findOne({ slug: svc.slug })
      .select('_id')
      .lean<{ _id: Types.ObjectId }>()
      .exec();

    if (existing) {
      serviceIdBySlug.set(svc.slug, existing._id);
      continue;
    }

    const plaintextSecret = generateWebhookSecret();
    const created = await ServiceModel.create({
      name: svc.name,
      slug: svc.slug,
      description: svc.description,
      repoUrl: `https://github.com/contextops/${svc.slug}`,
      owner: svc.owner,
      tier: svc.tier,
      isPublic: svc.isPublic,
      dependsOn: [],
      webhookSecret: encryptSecret(plaintextSecret, options.config.SECRETS_ENCRYPTION_KEY),
    });
    serviceIdBySlug.set(svc.slug, created._id);
    createdSecrets.push({ slug: svc.slug, webhookSecret: plaintextSecret });
  }

  // Pass 2: wire dependsOn edges.
  for (const svc of SEED_SERVICES) {
    const id = serviceIdBySlug.get(svc.slug);
    if (!id) continue;
    const depIds = svc.dependsOn
      .map((slug) => serviceIdBySlug.get(slug))
      .filter((depId): depId is Types.ObjectId => depId !== undefined);
    await ServiceModel.findByIdAndUpdate(id, { $set: { dependsOn: depIds } }).exec();
  }

  // Seed 40 historical deployments spread across the last 7 days (deterministic eventIds).
  const authors = ['Aqib', 'Priya', 'Devon', 'Samira'];
  const statuses: Array<'success' | 'rolled_back' | 'failed'> = [
    'success',
    'success',
    'success',
    'success',
    'success',
    'rolled_back',
    'success',
    'failed',
  ];

  for (let i = 0; i < 40; i += 1) {
    const svcDef = SEED_SERVICES[i % SEED_SERVICES.length];
    if (!svcDef) continue;
    const serviceId = serviceIdBySlug.get(svcDef.slug);
    if (!serviceId) continue;

    // Distribute between 10h and 166h ago so demo cascades ("now") always rank clearly #1.
    const hoursAgo = 10 + i * 3.9;
    const deployedAt = new Date(now.getTime() - hoursAgo * 60 * 60_000);
    const eventId = `seed-deploy-${String(i + 1).padStart(2, '0')}`;
    const shaHex = (0xa100000 + i * 4099).toString(16).slice(0, 7);

    await DeploymentModel.findOneAndUpdate(
      { serviceId, eventId },
      {
        $setOnInsert: {
          serviceId,
          eventId,
          env: i % 5 === 0 ? 'staging' : 'production',
          version: `1.${Math.floor(i / 7)}.${i % 7}`,
          commitSha: shaHex,
          author: authors[i % authors.length] ?? 'Aqib',
          message: `Historical release ${i + 1} for ${svcDef.slug}`,
          status: statuses[i % statuses.length] ?? 'success',
          deployedAt,
          receivedAt: deployedAt,
        },
      },
      { upsert: true },
    ).exec();
  }

  // Seed 3 resolved incidents with distinct durations (12m, 28m, 50m -> MTTR = 30m).
  const resolvedFixtures: Array<{
    number: number;
    slug: string;
    title: string;
    severity: 'high' | 'critical';
    startedHoursAgo: number;
    durationMinutes: number;
    publicNote: string;
  }> = [
    {
      number: 1,
      slug: 'checkout-api',
      title: 'Elevated 502 responses from checkout-api',
      severity: 'high',
      startedHoursAgo: 120,
      durationMinutes: 12,
      publicNote: 'Recovered after rolling back checkout configuration.',
    },
    {
      number: 2,
      slug: 'payments-api',
      title: 'Payment authorization timeouts',
      severity: 'critical',
      startedHoursAgo: 72,
      durationMinutes: 28,
      publicNote: 'Payment retries normalized after upstream fix.',
    },
    {
      number: 3,
      slug: 'api-gateway',
      title: 'API Gateway elevated p99 latency',
      severity: 'high',
      startedHoursAgo: 28,
      durationMinutes: 50,
      publicNote: 'Latency returned to baseline following capacity scale-up.',
    },
  ];

  for (const fx of resolvedFixtures) {
    const serviceId = serviceIdBySlug.get(fx.slug);
    if (!serviceId) continue;
    const startedAt = new Date(now.getTime() - fx.startedHoursAgo * 60 * 60_000);
    const ackedAt = new Date(startedAt.getTime() + 4 * 60_000);
    const resolvedAt = new Date(startedAt.getTime() + fx.durationMinutes * 60_000);

    await IncidentModel.findOneAndUpdate(
      { number: fx.number },
      {
        $setOnInsert: {
          number: fx.number,
          serviceId,
          title: fx.title,
          severity: fx.severity,
          status: 'resolved',
          active: false,
          startedAt,
          acknowledgedAt: ackedAt,
          resolvedAt,
          escalationLevel: 0,
          nextEscalationAt: null,
          timeline: [
            {
              type: 'incident_opened',
              at: startedAt,
              message: `${formatIncidentNumber(fx.number)} opened by ${fx.severity} alert`,
              public: false,
            },
            {
              type: 'acknowledged',
              at: ackedAt,
              message: 'Incident acknowledged',
              public: false,
            },
            {
              type: 'update',
              at: new Date(ackedAt.getTime() + 2 * 60_000),
              message: fx.publicNote,
              public: true,
            },
            {
              type: 'resolved',
              at: resolvedAt,
              message: 'Incident resolved',
              public: false,
            },
          ],
          suspectedChanges: [],
        },
      },
      { upsert: true },
    ).exec();
  }

  // Ensure counter stays ahead of seeded incident numbers without moving it backwards.
  await CounterModel.findOneAndUpdate(
    { _id: 'incident' },
    { $max: { seq: resolvedFixtures.length } },
    { upsert: true },
  ).exec();

  const [usersCount, servicesCount, deploymentsCount, incidentsCount] = await Promise.all([
    UserModel.countDocuments({}).exec(),
    ServiceModel.countDocuments({}).exec(),
    DeploymentModel.countDocuments({}).exec(),
    IncidentModel.countDocuments({}).exec(),
  ]);

  return {
    reset: options.reset,
    usersCount,
    servicesCount,
    deploymentsCount,
    incidentsCount,
    createdSecrets,
    demoCredentials: seedUsers.map((u) => ({ role: u.role, email: u.email })),
  };
}
