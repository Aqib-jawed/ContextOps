import { describe, expect, it, vi } from 'vitest';
import { setStoredToken } from '../lib/token';
import { ApiError, apiGet, apiPost, setUnauthorizedHandler } from './client';

describe('API client', () => {
  it('injects Authorization Bearer header when token exists', async () => {
    setStoredToken('my-jwt-token');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { ok: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await apiGet<{ ok: boolean }>('/health');
    expect(res.data.ok).toBe(true);

    const [, init] = fetchSpy.mock.calls[0] ?? [];
    const headers = init?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer my-jwt-token');

    fetchSpy.mockRestore();
  });

  it('normalizes backend error envelopes into ApiError with field errors', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Validation failed',
            details: [{ path: 'email', message: 'must be a valid email' }],
            requestId: 'req-42',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      await apiPost('/auth/login', { email: 'bad' });
      expect.unreachable('Expected ApiError');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.code).toBe('VALIDATION_ERROR');
      expect(apiErr.status).toBe(400);
      expect(apiErr.requestId).toBe('req-42');
      expect(apiErr.getFieldErrors()).toEqual({ email: 'must be a valid email' });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('invokes unauthorized handler on 401 except when skipAuthRedirect is true', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: 'UNAUTHENTICATED', message: 'Invalid credentials', requestId: 'r1' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
    );

    await expect(
      apiPost('/auth/login', { email: 'a@b.com', password: 'wrong' }, { skipAuthRedirect: true }),
    ).rejects.toThrow('Invalid credentials');
    expect(onUnauthorized).not.toHaveBeenCalled();

    await expect(apiGet('/services')).rejects.toThrow(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    setUnauthorizedHandler(null);
    fetchSpy.mockRestore();
  });
});
