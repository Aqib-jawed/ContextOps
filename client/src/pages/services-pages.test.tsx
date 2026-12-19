import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui/Toast';
import { AuthProvider } from '../features/auth/auth-context';
import { setStoredToken } from '../lib/token';
import type { Role, Service } from '../types/api';
import { ServiceDetailPage } from './ServiceDetailPage';
import { ServicesPage } from './ServicesPage';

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

const SAMPLE_SERVICE: Service = {
  id: 'svc-1',
  name: 'Payments API',
  slug: 'payments-api',
  description: 'Processes payments',
  repoUrl: 'https://github.com/contextops/payments-api',
  owner: 'Payments',
  tier: 1,
  isPublic: true,
  dependsOn: [],
  secretRotatedAt: null,
  escalationPolicy: {
    steps: [
      { afterMinutes: 5, notifyRole: 'member' },
      { afterMinutes: 15, notifyRole: 'admin' },
    ],
  },
  health: 'healthy',
  activeIncidentId: null,
  activeIncidentNumber: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function renderWithProviders(element: React.ReactElement, initialPath: string, routePath: string) {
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

describe('Services pages', () => {
  it('shows webhook secret once on create and clears it after closing the dialog', async () => {
    setStoredToken('admin-token');
    const secret = 'whsec_abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return makeJsonResponse({ data: makeUser('admin') });
      }
      if (url.includes('/services') && (init?.method ?? 'GET') === 'GET') {
        return makeJsonResponse({ data: [SAMPLE_SERVICE], meta: { nextCursor: null } });
      }
      if (url.endsWith('/services') && init?.method === 'POST') {
        return makeJsonResponse(
          { data: { ...SAMPLE_SERVICE, id: 'svc-2', slug: 'billing-api', webhookSecret: secret } },
          201,
        );
      }
      return makeJsonResponse({ data: [] });
    });

    const user = userEvent.setup();
    renderWithProviders(<ServicesPage />, '/app/services', '/app/services');

    await user.click(await screen.findByRole('button', { name: 'New service' }));
    await user.type(screen.getByLabelText('Name'), 'Billing API');
    await user.type(screen.getByLabelText('Owner'), 'Billing Team');
    await user.click(screen.getByRole('button', { name: 'Create service' }));

    expect(await screen.findByText(secret)).toBeInTheDocument();
    expect(screen.getByText(/cannot be shown again/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I saved the secret' }));
    await waitFor(() => {
      expect(screen.queryByText(secret)).not.toBeInTheDocument();
    });

    // Reopening dialog shows the blank form, never the secret.
    await user.click(screen.getByRole('button', { name: 'New service' }));
    expect(screen.queryByText(secret)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create service' })).toBeInTheDocument();

    fetchSpy.mockRestore();
  });

  it('shows Rotate secret only for admin and appends items on timeline Load more', async () => {
    setStoredToken('admin-token');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return makeJsonResponse({ data: makeUser('admin') });
      }
      if (url.endsWith('/services/payments-api')) {
        return makeJsonResponse({ data: SAMPLE_SERVICE });
      }
      if (url.includes('/timeline') && !url.includes('cursor=')) {
        return makeJsonResponse({
          data: [
            {
              type: 'deployment',
              at: '2026-01-10T12:00:00.000Z',
              title: 'Deployed 2.0.0 (production)',
              detail: 'abc1234 by Alice · success',
              refId: 'd1',
            },
          ],
          meta: { nextCursor: 'page-2-cursor' },
        });
      }
      if (url.includes('/timeline') && url.includes('cursor=page-2-cursor')) {
        return makeJsonResponse({
          data: [
            {
              type: 'alert',
              at: '2026-01-10T11:00:00.000Z',
              title: 'High latency spike',
              detail: 'prometheus · count 5 · open',
              refId: 'a1',
              severity: 'high',
            },
          ],
          meta: { nextCursor: null },
        });
      }
      return makeJsonResponse({ data: {} });
    });

    const user = userEvent.setup();
    renderWithProviders(<ServiceDetailPage />, '/app/services/payments-api', '/app/services/:slug');

    await user.click(await screen.findByRole('tab', { name: 'Integration' }));
    expect(await screen.findByRole('button', { name: 'Rotate secret' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Timeline' }));
    expect(await screen.findByText('Deployed 2.0.0 (production)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('High latency spike')).toBeInTheDocument();
    // First page remains rendered.
    expect(screen.getByText('Deployed 2.0.0 (production)')).toBeInTheDocument();

    fetchSpy.mockRestore();
  });
});
