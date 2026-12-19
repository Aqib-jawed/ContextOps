import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { setStoredToken } from '../../lib/token';
import type { Role } from '../../types/api';
import { AuthProvider } from './auth-context';
import { RequireAuth, RequireRole } from './guards';

function renderWithAuth(initialPath: string, mockedRole?: Role) {
  if (mockedRole) {
    setStoredToken('valid-token');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            id: 'u1',
            name: 'Test User',
            email: 'u@example.com',
            role: mockedRole,
            lastLoginAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  }

  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<div>Login Screen</div>} />
          <Route
            path="/app"
            element={
              <RequireAuth>
                <div>Protected Console</div>
              </RequireAuth>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireAuth>
                <RequireRole minRole="admin">
                  <div>Admin Only Panel</div>
                </RequireRole>
              </RequireAuth>
            }
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('auth guards', () => {
  it('redirects unauthenticated users to /login', async () => {
    renderWithAuth('/app');
    expect(await screen.findByText('Login Screen')).toBeInTheDocument();
  });

  it('blocks lower roles in RequireRole and allows admin', async () => {
    const first = renderWithAuth('/admin', 'viewer');
    expect(await screen.findByText('Access denied')).toBeInTheDocument();
    expect(screen.queryByText('Admin Only Panel')).not.toBeInTheDocument();
    first.unmount();
    vi.restoreAllMocks();

    renderWithAuth('/admin', 'admin');
    expect(await screen.findByText('Admin Only Panel')).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
