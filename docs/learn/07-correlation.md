# 07 — Change-to-Incident Correlation Engine (`corr-v1`)

## What I built
Implemented the pure correlation scorer (`src/lib/correlation.ts`), env parameters (`CORRELATION_LOOKBACK_MINUTES=360`, `CORRELATION_TAU_MINUTES=60`), automatic suspect computation on incident creation (non-blocking on failure), batched deployment/service enrichment on `GET /incidents/:idOrNumber`, `POST /api/v1/incidents/:id/suspects/recompute`, and 14 unit + integration tests.

## Why this design
- A transparent formula (`timeScore * graphScore`) gives responders exact reasons and breakdowns without black-box behavior or calling a heuristic "AI".
- Running `rankSuspects()` in pure `src/lib/` makes edge cases (cycles, tie-breaks, monotonicity, cutoffs) trivially testable without MongoDB.
- Wrapping the automatic creation hook in `try/catch` ensures a correlation hiccup never prevents an incident from opening.

## How it works
1. `upstreamDistances()` (cycle-safe BFS over `dependsOn`) finds the incident service (`0` hops), direct dependencies (`1` hop), and transitive dependencies (`2` hops).
2. Candidate deployments are filtered to `env === 'production'`, `status in ('success', 'rolled_back')`, and `0 <= minutesBefore <= 360`.
3. `timeScore = exp(-minutesBefore / 60)` decays smoothly with age; `graphScore` is `1.0` (0 hops), `0.6` (1 hop), or `0.3` (2 hops).
4. `score = round4(timeScore * graphScore)`. Results sort deterministically by `score` desc, `deployedAt` desc, `deploymentId` asc, taking the top 3.
5. `computeSuspects()` saves `suspectedChanges`, `suspectsComputedAt`, `algorithmVersion: 'corr-v1'`, and appends a `suspects_updated` timeline entry.

## Worked numeric example
Suppose `web-app -> api-gateway -> checkout-api` and `web-app` opens an incident at `12:00`:
- **Deploy A (`api-gateway`, 1 hop, `11:55`, 5 min ago):** `timeScore = exp(-5 / 60) ≈ 0.9200`, `graphScore = 0.6` → **`score = 0.5520`** (#1).
- **Deploy C (`checkout-api`, 2 hops, `11:50`, 10 min ago):** `timeScore = exp(-10 / 60) ≈ 0.8465`, `graphScore = 0.3` → **`score = 0.2539`** (#2).
- **Deploy B (`web-app`, 0 hops, `10:00`, 120 min ago):** `timeScore = exp(-120 / 60) ≈ 0.1353`, `graphScore = 1.0` → **`score = 0.1353`** (#3).

## Failure modes handled
- Cyclic `dependsOn` graph → BFS `visited` set terminates safely.
- Deploys after `startedAt`, older than lookback, `failed`, or `staging` → excluded.
- Equal scores and timestamps → deterministic `deploymentId` tie-breaker verified across 100 shuffles.
- Error inside correlation DB query during incident creation → logged via Pino; incident still opens normally.

## 5 questions a reviewer might ask
1. **Why exponential decay instead of a linear window?** An incident 5 min after a deploy is far more suspicious than 60 min after, while still keeping older deploys ranked smoothly rather than jumping abruptly to zero.
2. **Why exclude `failed` deployments?** A failed deploy typically never rolled out to production traffic (though in real life partial rollouts exist—a known limitation).
3. **Can a recent upstream deploy outrank an older same-service deploy?** Yes: a 5-min-old direct dependency (`0.5520`) outranks a 120-min-old same-service deploy (`0.1353`).
4. **Why store `algorithmVersion: 'corr-v1'` on each incident?** So historical rankings remain auditable if scoring weights change in future versions.
5. **What can `corr-v1` NOT detect?** Non-deploy changes (feature flags, DNS, cloud outages, traffic spikes), bugs older than 6 hours, or downstream issues misattributed as upstream.
