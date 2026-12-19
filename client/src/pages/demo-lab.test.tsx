import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui/Toast';
import { AuthProvider } from '../features/auth/auth-context';
import { setStoredToken } from '../lib/token';
import { DemoLabPage } from './DemoLabPage';

function makeJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderDemoLab() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/app/demo']}>
          <AuthProvider>
            <DemoLabPage />
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('DemoLabPage', () => {
  it('hides scenario controls when VITE_DEMO_MODE is false', async () => {
    vi.stubEnv('VITE_DEMO_MODE', 'false');
    setStoredToken('member-token');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeJsonResponse({
        data: {
          id: 'u-1',
          name: 'Member User',
          email: 'member@example.com',
          role: 'member',
          lastLoginAt: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      }),
    );

    renderDemoLab();

    expect(await screen.findByText('Demo Lab Unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run Full Cascade' })).not.toBeInTheDocument();
  });

  it('shows HMAC bypass disclaimer and scenario actions when enabled for members', async () => {
    vi.stubEnv('VITE_DEMO_MODE', 'true');
    setStoredToken('member-token');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeJsonResponse({
        data: {
          id: 'u-1',
          name: 'Member User',
          email: 'member@example.com',
          role: 'member',
          lastLoginAt: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      }),
    );

    renderDemoLab();

    expect(await screen.findByText(/bypasses HMAC/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run Full Cascade' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Reset Demo Data' })).not.toBeInTheDocument();
  });
});
