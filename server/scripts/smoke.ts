interface ApiResponse<T> {
  data: T;
}

interface LoginData {
  token: string;
}

interface IncidentData {
  id: string;
  code: string;
  suspectedChanges: Array<{ deploymentId: string }>;
}

interface FullCascadeData {
  incident: IncidentData | null;
}

const DEFAULT_BASE_URL = 'http://localhost:4000';

function resolveBaseUrl(): string {
  const argUrl = process.argv[2]?.trim();
  const envUrl = process.env.BASE_URL?.trim();
  const raw = argUrl || envUrl || DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, '');
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: ApiResponse<T> | Record<string, unknown> }> {
  const url = `${baseUrl}/api/v1${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text.length > 0) {
    parsed = JSON.parse(text) as Record<string, unknown>;
  }
  return { status: res.status, body: parsed as ApiResponse<T> | Record<string, unknown> };
}

function assertOk(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

async function main(): Promise<void> {
  const baseUrl = resolveBaseUrl();
  const demoPassword = process.env.DEMO_PASSWORD ?? 'DemoPass123!';
  process.stdout.write(`Running smoke test against ${baseUrl}\n`);

  const health = await requestJson<{ status: string }>(baseUrl, '/health');
  assertOk(health.status === 200, `GET /health expected 200, got ${health.status}`);
  process.stdout.write('  [OK] GET /api/v1/health\n');

  const ready = await requestJson<{ status: string }>(baseUrl, '/ready');
  assertOk(ready.status === 200, `GET /ready expected 200, got ${ready.status}`);
  process.stdout.write('  [OK] GET /api/v1/ready\n');

  const viewerLogin = await requestJson<LoginData>(baseUrl, '/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'viewer@contextops.dev', password: demoPassword }),
  });
  assertOk(viewerLogin.status === 200, `Viewer login expected 200, got ${viewerLogin.status}`);
  const viewerToken = (viewerLogin.body as ApiResponse<LoginData>).data.token;
  assertOk(Boolean(viewerToken), 'Viewer login did not return a token');
  process.stdout.write('  [OK] POST /api/v1/auth/login (viewer)\n');

  const services = await requestJson<unknown[]>(baseUrl, '/services', {
    headers: { Authorization: `Bearer ${viewerToken}` },
  });
  assertOk(services.status === 200, `GET /services expected 200, got ${services.status}`);
  assertOk(
    Array.isArray((services.body as ApiResponse<unknown[]>).data) &&
      (services.body as ApiResponse<unknown[]>).data.length > 0,
    'GET /services returned empty list (did you run seed?)',
  );
  process.stdout.write('  [OK] GET /api/v1/services\n');

  const publicStatus = await requestJson<Record<string, unknown>>(baseUrl, '/public/status');
  assertOk(
    publicStatus.status === 200,
    `GET /public/status expected 200, got ${publicStatus.status}`,
  );
  process.stdout.write('  [OK] GET /api/v1/public/status\n');

  const ecosystem = await requestJson<Record<string, unknown>>(baseUrl, '/ecosystem');
  assertOk(ecosystem.status === 200, `GET /ecosystem expected 200, got ${ecosystem.status}`);
  process.stdout.write('  [OK] GET /api/v1/ecosystem\n');

  const memberLogin = await requestJson<LoginData>(baseUrl, '/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'member@contextops.dev', password: demoPassword }),
  });
  assertOk(memberLogin.status === 200, `Member login expected 200, got ${memberLogin.status}`);
  const memberToken = (memberLogin.body as ApiResponse<LoginData>).data.token;

  const cascade = await requestJson<FullCascadeData>(baseUrl, '/demo/scenarios/full-cascade', {
    method: 'POST',
    headers: { Authorization: `Bearer ${memberToken}` },
    body: JSON.stringify({}),
  });

  if (cascade.status === 404) {
    process.stdout.write('  [SKIP] Demo Lab disabled (DEMO_MODE=false)\n');
  } else {
    assertOk(
      cascade.status === 200,
      `POST /demo/scenarios/full-cascade expected 200, got ${cascade.status}`,
    );
    const incident = (cascade.body as ApiResponse<FullCascadeData>).data.incident;
    assertOk(Boolean(incident), 'Full cascade did not produce an incident');
    assertOk(
      (incident?.suspectedChanges.length ?? 0) >= 1,
      'Full cascade incident has no suspectedChanges',
    );
    process.stdout.write(
      `  [OK] POST /api/v1/demo/scenarios/full-cascade (${incident?.code}, suspects=${incident?.suspectedChanges.length})\n`,
    );

    const resolveAll = await requestJson<Record<string, unknown>>(
      baseUrl,
      '/demo/scenarios/resolve-all',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` },
        body: JSON.stringify({}),
      },
    );
    assertOk(
      resolveAll.status === 200,
      `POST /demo/scenarios/resolve-all expected 200, got ${resolveAll.status}`,
    );
    process.stdout.write('  [OK] POST /api/v1/demo/scenarios/resolve-all (cleanup)\n');
  }

  process.stdout.write('Smoke test passed.\n');
}

void main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Smoke test failed: ${message}\n`);
  process.exit(1);
});
