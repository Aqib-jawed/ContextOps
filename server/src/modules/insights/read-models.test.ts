import bcrypt from 'bcryptjs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb, createTestApp, createTestConfig, request } from '../../../tests/helpers';
import { ecosystemSchema } from '../../data/ecosystem';
import { signAccessToken } from '../../lib/jwt';
import { AlertModel } from '../alerts/alerts.model';
import { DeploymentModel } from '../deployments/deployments.model';
import { CounterModel } from '../incidents/counter.model';
import { IncidentModel } from '../incidents/incidents.model';
import { ServiceModel } from '../services/services.model';
import { UserModel } from '../users/users.model';
import { getDashboardSummary } from './insights.service';

async function createUser(role: 'admin' | 'member' | 'viewer', email: string, name: string) {
  const config = createTestConfig();
  const passwordHash = await bcrypt.hash('Password123', config.BCRYPT_ROUNDS);
  const user = await UserModel.create({ name, email, passwordHash, role });
  return {
    id: user._id.toString(),
    email,
    name,
    token: signAccessToken({ sub: user._id.toString(), role }, config.JWT_SECRET, '1h'),
  };
}

async function createService(
  app: ReturnType<typeof createTestApp>,
  adminToken: string,
  slug: string,
  opts: { isPublic?: boolean; dependsOn?: string[]; name?: string } = {},
) {
  const res = await request(app)
    .post('/api/v1/services')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: opts.name ?? `Service ${slug}`,
      slug,
      repoUrl: `https://github.com/contextops/${slug}`,
      owner: 'Platform',
      tier: 1,
      isPublic: opts.isPublic ?? true,
      dependsOn: opts.dependsOn ?? [],
    });

  return {
    id: res.body.data.id as string,
    slug: res.body.data.slug as string,
    name: res.body.data.name as string,
  };
}

describe('Phase 9 read models & public endpoints', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await Promise.all([
      IncidentModel.deleteMany({}).exec(),
      CounterModel.deleteMany({}).exec(),
      AlertModel.deleteMany({}).exec(),
      DeploymentModel.deleteMany({}).exec(),
      ServiceModel.deleteMany({}).exec(),
      UserModel.deleteMany({}).exec(),
    ]);
  });

  it('adds health and active incident fields to services with a single batched query', async () => {
    const app = createTestApp();
    const admin = await createUser('admin', 'admin@example.com', 'Admin');
    const svcHealthy = await createService(app, admin.token, 'healthy-svc');
    const svcDegraded = await createService(app, admin.token, 'degraded-svc');
    const svcDown = await createService(app, admin.token, 'down-svc');

    const incHigh = await IncidentModel.create({
      number: 1,
      serviceId: svcDegraded.id,
      title: 'High latency',
      severity: 'high',
      status: 'open',
      active: true,
      startedAt: new Date(),
      escalationLevel: 0,
      timeline: [],
    });
    const incCrit = await IncidentModel.create({
      number: 2,
      serviceId: svcDown.id,
      title: 'Outage',
      severity: 'critical',
      status: 'open',
      active: true,
      startedAt: new Date(),
      escalationLevel: 0,
      timeline: [],
    });

    const findSpy = vi.spyOn(IncidentModel, 'find');
    const listRes = await request(app)
      .get('/api/v1/services')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(listRes.status).toBe(200);
    // Single batched query for all 3 services (no N+1).
    expect(findSpy).toHaveBeenCalledTimes(1);

    const bySlug = new Map<string, Record<string, unknown>>(
      (listRes.body.data as Array<Record<string, unknown>>).map((item) => [
        item.slug as string,
        item,
      ]),
    );
    expect(bySlug.get(svcHealthy.slug)).toMatchObject({
      health: 'healthy',
      activeIncidentId: null,
      activeIncidentNumber: null,
    });
    expect(bySlug.get(svcDegraded.slug)).toMatchObject({
      health: 'degraded',
      activeIncidentId: incHigh._id.toString(),
      activeIncidentNumber: 'INC-0001',
    });
    expect(bySlug.get(svcDown.slug)).toMatchObject({
      health: 'down',
      activeIncidentId: incCrit._id.toString(),
      activeIncidentNumber: 'INC-0002',
    });

    const detailRes = await request(app)
      .get(`/api/v1/services/${svcDown.slug}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(detailRes.body.data).toMatchObject({
      health: 'down',
      activeIncidentId: incCrit._id.toString(),
      activeIncidentNumber: 'INC-0002',
    });
  });

  it('merges deployments, alerts, and incident events and paginates tied timestamps', async () => {
    const app = createTestApp();
    const admin = await createUser('admin', 'admin@example.com', 'Admin');
    const svc = await createService(app, admin.token, 'checkout-api');

    const tiedAt = new Date('2026-01-10T12:00:00.000Z');
    const earlierAt = new Date('2026-01-10T11:00:00.000Z');

    await DeploymentModel.create({
      serviceId: svc.id,
      eventId: 'd1',
      env: 'production',
      version: '2.0.0',
      commitSha: 'abcdef1',
      author: 'Alice',
      status: 'success',
      deployedAt: tiedAt,
      receivedAt: tiedAt,
    });
    await AlertModel.create({
      serviceId: svc.id,
      fingerprint: 'fp1',
      title: 'Error spike',
      source: 'prometheus',
      labels: {},
      severity: 'high',
      severityRank: 3,
      count: 4,
      firstSeenAt: tiedAt,
      lastSeenAt: tiedAt,
      status: 'open',
    });
    await IncidentModel.create({
      number: 1,
      serviceId: svc.id,
      title: 'Checkout incident',
      severity: 'high',
      status: 'open',
      active: true,
      startedAt: earlierAt,
      escalationLevel: 0,
      timeline: [
        { type: 'incident_opened', at: earlierAt, message: 'Opened', public: false },
        { type: 'update', at: tiedAt, message: 'Investigating', public: true },
      ],
    });

    const page1 = await request(app)
      .get(`/api/v1/services/${svc.id}/timeline?limit=2`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(2);
    expect(typeof page1.body.meta.nextCursor).toBe('string');

    const page2 = await request(app)
      .get(`/api/v1/services/${svc.id}/timeline?limit=2&cursor=${page1.body.meta.nextCursor}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(page2.status).toBe(200);
    expect(page2.body.data).toHaveLength(2);
    expect(page2.body.meta.nextCursor).toBeNull();

    const allRefs = [...page1.body.data, ...page2.body.data].map(
      (item: { refId: string }) => item.refId,
    );
    // No duplicates and all 4 distinct events covered.
    expect(new Set(allRefs).size).toBe(4);
    expect(page2.body.data[1].type).toBe('incident');
  });

  it('computes upstream/downstream distances and downstreamAtRisk on a diamond graph', async () => {
    const app = createTestApp();
    const admin = await createUser('admin', 'admin@example.com', 'Admin');

    // Diamond: web -> api -> payments; web -> payments
    const payments = await createService(app, admin.token, 'payments');
    const api = await createService(app, admin.token, 'api', { dependsOn: [payments.id] });
    const web = await createService(app, admin.token, 'web', { dependsOn: [api.id, payments.id] });

    await IncidentModel.create({
      number: 1,
      serviceId: web.id,
      title: 'Web outage',
      severity: 'critical',
      status: 'open',
      active: true,
      startedAt: new Date(),
      escalationLevel: 0,
      timeline: [],
    });

    const impactRes = await request(app)
      .get(`/api/v1/services/${payments.id}/impact`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(impactRes.status).toBe(200);
    expect(impactRes.body.data.upstream).toEqual([]);
    expect(impactRes.body.data.downstream).toEqual([
      { id: api.id, slug: 'api', name: 'Service api', hops: 1, health: 'healthy' },
      { id: web.id, slug: 'web', name: 'Service web', hops: 1, health: 'down' },
    ]);
    expect(impactRes.body.data.downstreamAtRisk).toBe(1);
  });

  it('computes exact dashboard MTTR (and null when none) plus 24h alert dedupe stats', async () => {
    const now = new Date();
    const app = createTestApp();
    const admin = await createUser('admin', 'admin@example.com', 'Admin');
    const svc = await createService(app, admin.token, 'core-api');

    // Empty state: MTTR is null
    const empty = await getDashboardSummary(now);
    expect(empty.mttrMinutes30d).toBeNull();
    expect(empty.rawAlertEvents24h).toBe(0);
    expect(empty.uniqueAlerts24h).toBe(0);
    expect(empty.noiseReductionPercent).toBe(0);

    // Resolved incidents: 10 min and 20 min => exact MTTR = 15 min
    await IncidentModel.create([
      {
        number: 1,
        serviceId: svc.id,
        title: 'Inc 1',
        severity: 'high',
        status: 'resolved',
        active: false,
        startedAt: new Date(now.getTime() - 60 * 60_000),
        resolvedAt: new Date(now.getTime() - 50 * 60_000),
        escalationLevel: 0,
        timeline: [],
      },
      {
        number: 2,
        serviceId: svc.id,
        title: 'Inc 2',
        severity: 'critical',
        status: 'resolved',
        active: false,
        startedAt: new Date(now.getTime() - 120 * 60_000),
        resolvedAt: new Date(now.getTime() - 100 * 60_000),
        escalationLevel: 0,
        timeline: [],
      },
    ]);

    // Active incident
    await IncidentModel.create({
      number: 3,
      serviceId: svc.id,
      title: 'Inc 3',
      severity: 'high',
      status: 'open',
      active: true,
      startedAt: new Date(now.getTime() - 10 * 60_000),
      escalationLevel: 0,
      timeline: [],
    });

    // Alerts in last 24h: counts 8 and 2 => raw=10, unique=2, reduction=80%
    await AlertModel.create([
      {
        serviceId: svc.id,
        fingerprint: 'f1',
        title: 'A1',
        source: 'prom',
        labels: {},
        severity: 'high',
        severityRank: 3,
        count: 8,
        firstSeenAt: new Date(now.getTime() - 2 * 60 * 60_000),
        lastSeenAt: new Date(now.getTime() - 60 * 60_000),
        status: 'open',
      },
      {
        serviceId: svc.id,
        fingerprint: 'f2',
        title: 'A2',
        source: 'prom',
        labels: {},
        severity: 'medium',
        severityRank: 2,
        count: 2,
        firstSeenAt: new Date(now.getTime() - 2 * 60 * 60_000),
        lastSeenAt: new Date(now.getTime() - 30 * 60_000),
        status: 'open',
      },
    ]);

    const summary = await getDashboardSummary(now);
    expect(summary.mttrMinutes30d).toBe(15);
    expect(summary.rawAlertEvents24h).toBe(10);
    expect(summary.uniqueAlerts24h).toBe(2);
    expect(summary.noiseReductionPercent).toBe(80);
    expect(summary.openIncidentsBySeverity).toEqual({ low: 0, medium: 0, high: 1, critical: 0 });
    expect(summary.servicesByHealth).toEqual({ healthy: 0, degraded: 1, down: 0 });

    // HTTP endpoint returns 200 for viewer
    const res = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.mttrMinutes30d).toBe(15);
  });

  it('never leaks internal titles, assignees, emails, private updates, or non-public services on /public/status', async () => {
    const app = createTestApp();
    const admin = await createUser('admin', 'secret-oncall@internal.example', 'OnCall SecretName');
    const pubSvc = await createService(app, admin.token, 'storefront', {
      name: 'Storefront',
      isPublic: true,
    });
    const privSvc = await createService(app, admin.token, 'internal-auth', {
      name: 'InternalAuthSecretSlug',
      isPublic: false,
    });

    const internalTitle = 'DB_PASSWORD_LEAK_CRASH_XYZ';
    const privateNote = 'PRIVATE_ROOT_CAUSE_NOTE_999';
    const publicNote = 'We are investigating elevated checkout latency.';

    await IncidentModel.create({
      number: 10,
      serviceId: pubSvc.id,
      title: internalTitle,
      severity: 'critical',
      status: 'open',
      active: true,
      assigneeId: admin.id,
      startedAt: new Date(Date.now() - 5 * 60_000),
      escalationLevel: 0,
      timeline: [
        { type: 'update', at: new Date(), message: privateNote, public: false },
        { type: 'update', at: new Date(), message: publicNote, public: true },
      ],
    });

    // Active incident on non-public service must be excluded entirely.
    await IncidentModel.create({
      number: 11,
      serviceId: privSvc.id,
      title: 'PRIVATE_SERVICE_OUTAGE_TOKEN',
      severity: 'critical',
      status: 'open',
      active: true,
      startedAt: new Date(),
      escalationLevel: 0,
      timeline: [{ type: 'update', at: new Date(), message: 'PRIVATE_MSG', public: true }],
    });

    // Resolved within last 7 days should appear; older than 7 days should not.
    await IncidentModel.create({
      number: 9,
      serviceId: pubSvc.id,
      title: 'OLD_INTERNAL_TITLE_RECENT',
      severity: 'high',
      status: 'resolved',
      active: false,
      startedAt: new Date(Date.now() - 2 * 24 * 60 * 60_000),
      resolvedAt: new Date(Date.now() - 24 * 60 * 60_000),
      escalationLevel: 0,
      timeline: [],
    });
    await IncidentModel.create({
      number: 8,
      serviceId: pubSvc.id,
      title: 'ANCIENT_INCIDENT_TITLE',
      severity: 'high',
      status: 'resolved',
      active: false,
      startedAt: new Date(Date.now() - 15 * 24 * 60 * 60_000),
      resolvedAt: new Date(Date.now() - 14 * 24 * 60 * 60_000),
      escalationLevel: 0,
      timeline: [],
    });

    const res = await request(app).get('/api/v1/public/status');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=30');

    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(internalTitle);
    expect(raw).not.toContain(privateNote);
    expect(raw).not.toContain(admin.id);
    expect(raw).not.toContain(admin.email);
    expect(raw).not.toContain(admin.name);
    expect(raw).not.toContain('internal-auth');
    expect(raw).not.toContain('InternalAuthSecretSlug');
    expect(raw).not.toContain('PRIVATE_SERVICE_OUTAGE_TOKEN');
    expect(raw).not.toContain('OLD_INTERNAL_TITLE_RECENT');
    expect(raw).not.toContain('INC-0008');

    expect(res.body.data.status).toBe('down');
    expect(res.body.data.services).toEqual([
      { name: 'Storefront', slug: 'storefront', status: 'down' },
    ]);
    expect(res.body.data.activeIncidents[0].title).toBe('Storefront: major outage');
    expect(res.body.data.activeIncidents[0].updates).toEqual([
      expect.objectContaining({ message: publicNote }),
    ]);
    expect(res.body.data.recentResolvedIncidents).toHaveLength(1);
    expect(res.body.data.recentResolvedIncidents[0].title).toBe('Storefront: degraded performance');
  });

  it('serves schema-valid ecosystem data with no descriptions for unverified entries', async () => {
    const app = createTestApp();
    const res = await request(app).get('/api/v1/ecosystem');

    expect(res.status).toBe(200);
    const parsed = ecosystemSchema.safeParse(res.body.data);
    expect(parsed.success).toBe(true);

    const unverified = res.body.data.moreFromFrigga as Array<Record<string, unknown>>;
    expect(unverified.length).toBeGreaterThan(0);
    for (const item of unverified) {
      expect(item.verified).toBe(false);
      expect('description' in item).toBe(false);
    }
  });
});
