import { useEffect, useState } from 'react';

type HealthState =
  { kind: 'loading' } | { kind: 'ok'; status: string } | { kind: 'error'; message: string };

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

export function App() {
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    fetch(`${API_BASE}/api/v1/health`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`API returned HTTP ${res.status}`);
        }
        const body = (await res.json()) as { data?: { status?: string } };
        setHealth({ kind: 'ok', status: body.data?.status ?? 'unknown' });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        const message = err instanceof Error ? err.message : 'Unable to reach API';
        setHealth({ kind: 'error', message });
      });

    return () => controller.abort();
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <section className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900/70 p-8 shadow-lg">
        <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">ContextOps</p>
        <h1 className="mt-2 text-2xl font-semibold text-white">Engineering Context Console</h1>
        <p className="mt-2 text-sm text-slate-400">
          Phase 1 foundation is running. Checking backend liveness endpoint:
        </p>

        <div className="mt-6 flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-4 py-3 text-sm">
          <span className="font-mono text-slate-400">GET /api/v1/health</span>
          {health.kind === 'loading' && <span className="text-slate-400">checking...</span>}
          {health.kind === 'ok' && (
            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-emerald-400">
              {health.status}
            </span>
          )}
          {health.kind === 'error' && (
            <span className="rounded bg-rose-500/15 px-2 py-0.5 font-mono text-rose-400">
              error
            </span>
          )}
        </div>

        {health.kind === 'error' && <p className="mt-3 text-xs text-rose-400">{health.message}</p>}
      </section>
    </main>
  );
}
