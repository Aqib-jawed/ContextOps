# 09 — Read Models, Dashboard & Public Privacy

## What I built
Added pure health derivation (`src/lib/health.ts`), batched health enrichment on `GET /services` and `GET /services/:idOrSlug`, unified `GET /services/:id/timeline`, diamond-safe `GET /services/:id/impact` (maxDepth 3), `GET /dashboard/summary` (MTTR + 24h alert dedupe stats), leak-safe `GET /public/status` (`Cache-Control: public, max-age=30`), and Zod-validated `GET /ecosystem` using only verified Frigga Cloud facts.

## Why this design
- Computing service health with one batched `$in` query avoids N+1 database calls as the catalog grows.
- Generated public titles and strict field allow-listing make accidental leaks of internal incident titles, emails, or private notes structurally impossible.
- Keeping `src/data/ecosystem.ts` validated by Zod at startup guarantees unverified entries never pick up fabricated descriptions.

## How it works
1. `deriveHealth()` maps `critical` → `down`, any other active incident → `degraded`, and `null` → `healthy`.
2. `getServiceTimeline()` queries deployments, alerts, and incidents (`limit + 1` each), flattens them with deterministic `refId` keys (`${incidentId}:${index}` for embedded entries), filters cursor ties, sorts newest first, and cuts `limit`.
3. `getServiceImpact()` runs `upstreamDistances()` and `downstreamDistances()` (`maxDepth = 3`) over the full service graph and counts `downstreamAtRisk` (`health !== 'healthy'`).
4. `getDashboardSummary()` runs MongoDB aggregations for `mttrMinutes30d` (returning `null` when empty), `openIncidentsBySeverity`, and `rawAlertEvents24h` vs `uniqueAlerts24h` (`noiseReductionPercent`).
5. `getPublicStatus()` restricts output to `isPublic: true` services, generated titles, and `public: true` timeline messages for active and 7-day resolved incidents.

## Failure modes handled
- Zero resolved incidents in last 30 days → `mttrMinutes30d` returns `null` (never `NaN` or `0`).
- Zero alerts in last 24 hours → `noiseReductionPercent` returns `0` (no divide-by-zero).
- Tied timestamps on the unified timeline → broken deterministically via `refId` descending.
- Internal incident title/assignee/email/private update or non-public service → verified absent by the public status leak test.
- Unverified Frigga offerings → carry `verified: false` with no `description` field.

## 5 questions a reviewer might ask
1. **How do you prove `GET /services` has no N+1 query?** `read-models.test.ts` spies on `IncidentModel.find` and asserts it is called exactly once when listing 3 services.
2. **Why does `/public/status` generate its own titles?** Engineers often write internal hostnames, customer IDs, or secrets in incident titles; generating `<Service>: major outage` prevents leaking them.
3. **What is the trade-off of the timeline's per-source fetch?** It avoids a separate event-store collection, though very deep pagination over incidents with many embedded entries is an approximation (`ADR-015`).
4. **How is `downstreamAtRisk` computed?** It counts all services reachable downstream within 3 hops (`dependsOn` reversed) whose derived health is `degraded` or `down`.
5. **Why is `ECOSYSTEM_DATA` validated with Zod at module load?** It catches any accidental schema drift or unverified `description` field immediately at boot and in tests.
