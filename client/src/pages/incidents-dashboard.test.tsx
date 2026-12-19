import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui/Toast';
import { AuthProvider } from '../features/auth/auth-context';
import { setStoredToken } from '../lib/token';
import type { DashboardSummary, Incident, Role } from '../types/api';
import { DashboardPage } from './DashboardPage';
import { IncidentDetailPage } from './IncidentDetailPage';

function makeJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeUser(role: Role) {
  return {
    id: `u-${role}`,
    name: `${role} user`,
    email: `${role}@example.com`,
    role,
    lastLoginAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const SAMPLE_INCIDENT: Incident = {
  id: 'inc-1',
  number: 1,
  code: 'INC-0001',
  serviceId: 'svc-checkout',
  service: { id: 'svc-checkout', name: 'Checkout API', slug: 'checkout-api' },
  title: 'Checkout 500 spike',
  severity: 'high',
  status: 'open',
  active: true,
  assigneeId: null,
  startedAt: '2026-01-10T12:00:00.000Z',
  acknowledgedAt: null,
  resolvedAt: null,
  escalationLevel: 0,
  nextEscalationAt: '2026-01-10T12:05:00.000Z',
  timeline: [
    {
      type: 'incident_opened',
      at: '2026-01-10T12:00:00.000Z',
      actorId: null,
      message: 'Incident opened by high alert',
      public: false,
      meta: null,
    },
  ],
  suspectedChanges: [
    {
      deploymentId: 'd-top',
      serviceId: 'svc-payments',
      score: 0.552,
      reasons: ['Deployed 5 min before the first alert', 'Direct dependency (1 hop upstream)'],
      breakdown: { minutesBefore: 5, hops: 1, timeScore: 0.92, graphScore: 0.6 },
      deployment: {
        version: '2.9.1',
        commitSha: 'abcdef1234567',
        author: 'Alice',
        deployedAt: '2026-01-10T11:55:00.000Z',
      },
      service: { id: 'svc-payments', name: 'Payments API', slug: 'payments-api' },
    },
    {
      deploymentId: 'd-second',
      serviceId: 'svc-checkout',
      score: 0.1353,
      reasons: ['Deployed 120 min before the first alert', 'Same service as the incident'],
      breakdown: { minutesBefore: 120, hops: 0, timeScore: 0.1353, graphScore: 1 },
      deployment: {
        version: '1.8.0',
        commitSha: '9999999abcdef',
        author: 'Bob',
        deployedAt: '2026-01-10T10:00:00.000Z',
      },
      service: { id: 'svc-checkout', name: 'Checkout API', slug: 'checkout-api' },
    },
  ],
  suspectsComputedAt: '2026-01-10T12:00:01.000Z',
  algorithmVersion: 'corr-v1',
  createdAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:01.000Z',
};

const SAMPLE_SUMMARY: DashboardSummary = {
  openIncidentsBySeverity: { low: 0, medium: 0, high: 1, critical: 1 },
  servicesByHealth: { healthy: 5, degraded: 1, down: 1 },
  recentDeployments: [
    {
      id: 'd1',
      serviceId: 'svc-payments',
      service: { id: 'svc-payments', name: 'Payments API', slug: 'payments-api' },
      env: 'production',
      version: '2.9.1',
      commitSha: 'abcdef1234',
      author: 'Alice',
      status: 'success',
      deployedAt: '2026-01-10T11:55:00.000Z',
    },
  ],
  recentIncidents: [
    {
      id: 'inc-1',
      number: 1,
      code: 'INC-0001',
      serviceId: 'svc-checkout',
      service: { id: 'svc-checkout', name: 'Checkout API', slug: 'checkout-api' },
      title: 'Checkout 500 spike',
      severity: 'high',
      status: 'open',
      active: true,
      startedAt: '2026-01-10T12:00:00.000Z',
      resolvedAt: null,
    },
  ],
  mttrMinutes30d: 30,
  rawAlertEvents24h: 25,
  uniqueAlerts24h: 1,
  noiseReductionPercent: 96,
};

function renderPage(element: React.ReactElement, initialPath: string, routePath: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <AuthProvider>
            <Routes>
              <Route path={routePath} element={element} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Dashboard & Incident Detail pages', () => {
  it('renders dashboard summary fixtures including MTTR and noise reduction', async () => {
    setStoredToken('viewer-token');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return makeJsonResponse({ data: makeUser('viewer') });
      if (url.endsWith('/dashboard/summary')) return makeJsonResponse({ data: SAMPLE_SUMMARY });
      if (url.includes('/services'))
        return makeJsonResponse({ data: [], meta: { nextCursor: null } });
      return makeJsonResponse({ data: {} });
    });

    renderPage(<DashboardPage />, '/app', '/app');

    expect(await screen.findByText('30m')).toBeInTheDocument();
    expect(screen.getByText('96%')).toBeInTheDocument();
    expect(screen.getByText('25 raw → 1 unique alerts')).toBeInTheDocument();
    expect(screen.getByText('INC-0001')).toBeInTheDocument();
    expect(screen.getByText(/2\.9\.1/)).toBeInTheDocument();

    fetchSpy.mockRestore();
  });

  it('renders suspects in rank order with reasons and hides action buttons for viewers', async () => {
    setStoredToken('viewer-token');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return makeJsonResponse({ data: makeUser('viewer') });
      if (url.endsWith('/incidents/INC-0001')) return makeJsonResponse({ data: SAMPLE_INCIDENT });
      if (url.includes('/alerts')) return makeJsonResponse({ data: [] });
      return makeJsonResponse({ data: {} });
    });

    renderPage(<IncidentDetailPage />, '/app/incidents/INC-0001', '/app/incidents/:number');

    expect(await screen.findByText('#1')).toBeInTheDocument();
    expect(screen.getByText('#2')).toBeInTheDocument();
    expect(screen.getByText('Deployed 5 min before the first alert')).toBeInTheDocument();
    expect(screen.getByText('Direct dependency (1 hop upstream)')).toBeInTheDocument();
    expect(screen.getByText('55.2%')).toBeInTheDocument();
    expect(screen.getByText('13.5%')).toBeInTheDocument();

    // Viewer sees no action buttons.
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();

    fetchSpy.mockRestore();
  });

  it('shows Ack/Resolve for members and handles 409 INVALID_TRANSITION by refetching', async () => {
    setStoredToken('member-token');
    let incidentGetCount = 0;

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return makeJsonResponse({ data: makeUser('member') });
      if (url.endsWith('/incidents/INC-0001') && (init?.method ?? 'GET') === 'GET') {
        incidentGetCount += 1;
        return makeJsonResponse({
          data:
            incidentGetCount > 1 ? { ...SAMPLE_INCIDENT, status: 'acknowledged' } : SAMPLE_INCIDENT,
        });
      }
      if (url.endsWith('/incidents/inc-1/ack') && init?.method === 'POST') {
        return makeJsonResponse(
          {
            error: {
              code: 'INVALID_TRANSITION',
              message: 'Incident cannot be acknowledged',
              requestId: 'req-409',
            },
          },
          409,
        );
      }
      if (url.includes('/alerts')) return makeJsonResponse({ data: [] });
      return makeJsonResponse({ data: {} });
    });

    const user = userEvent.setup();
    renderPage(<IncidentDetailPage />, '/app/incidents/INC-0001', '/app/incidents/:number');

    const ackButton = await screen.findByRole('button', { name: 'Acknowledge' });
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument();

    await user.click(ackButton);

    expect(await screen.findByRole('alert')).toHaveTextContent(/state changed on the server/i);
    await waitFor(() => {
      expect(incidentGetCount).toBeGreaterThanOrEqual(2);
    });

    fetchSpy.mockRestore();
  });
});
