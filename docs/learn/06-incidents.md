# 06 — Incident Engine

## What I built
Added a pure incident state machine (`src/lib/incident-state.ts`), atomic `counters` sequencing (`INC-0001`), the `incidents` module (`GET /api/v1/incidents`, `GET /api/v1/incidents/:idOrNumber`, `POST /ack`, `POST /resolve`, `POST /updates`, `PATCH /assignee`), the alert→incident hook, the Phase 3 `DELETE /services/:id` active-incident guard, and full race/RBAC tests.

## Why this design
- A partial unique index on `(serviceId)` where `active: true` lets MongoDB enforce "at most one active incident per service" even during a 20-alert parallel burst.
- Conditional atomic `findOneAndUpdate` calls filtered by allowed `status` eliminate check-then-act races between concurrent `ack` and `resolve` requests.
- `listIncidents` resolves service `{ id, name, slug }` with one batched `$in` query, avoiding N+1 lookups.

## How it works
1. After an alert is upserted, `handleAlertForIncident()` checks for an active incident on the service; if found, it attaches the alert (`incidentId` set only if unset so `alert_attached` isn't duplicated) and conditionally bumps severity (`severity_changed`).
2. If no active incident exists and `alert.severityRank >= INCIDENT_MIN_SEVERITY`, it allocates `nextSequence('incident')` and creates the incident (`E11000` losers re-fetch the winner and attach).
3. `acknowledgeIncident` atomically matches `{ _id, status: 'open' }`, assigns the actor only if unassigned (`$ifNull`), clears `nextEscalationAt`, and appends `acknowledged`.
4. `resolveIncident` atomically matches `{ _id, status: { $in: ['open', 'acknowledged'] } }`, sets `active: false`, appends `resolved`, and marks all attached open alerts as `resolved`.
5. `DELETE /services/:id` now rejects with `409 CONFLICT` if `IncidentModel.exists({ serviceId, active: true })` is truthy.

## Failure modes handled
- Alerts below `INCIDENT_MIN_SEVERITY` → stored without opening an incident (unless an active incident already exists, in which case they attach).
- 20 parallel high-severity alerts with distinct fingerprints → 1 active incident with all 20 alerts linked.
- Double `ack` or `resolve` on a resolved incident → `409 INVALID_TRANSITION`.
- Parallel `ack` + `resolve` → always settles in `resolved` (`active: false`).
- Viewer attempting any mutation → `403 FORBIDDEN`.

## 5 questions a reviewer might ask
1. **Why store `active: true/false` instead of indexing `status: { $in: ['open', 'acknowledged'] }`?** MongoDB partial filter expressions support simple equality like `{ active: true }`, which is simpler and compatible across MongoDB versions.
2. **Why can `INC-XXXX` numbers skip values during a burst?** Losers of a parallel incident-creation race allocate a sequence number before hitting `E11000`; uniqueness and ordering are preserved without locking the counter.
3. **How do you prevent duplicate `alert_attached` timeline entries?** `AlertModel.findOneAndUpdate({ _id, incidentId: { $exists: false } }, ...)` claims the alert atomically; only the winner pushes `alert_attached`.
4. **Why does `ack` use an aggregation-pipeline update?** Using `{ $ifNull: ['$assigneeId', actorObjectId] }` sets the assignee to the actor only if unassigned in the same atomic write.
5. **How do you avoid N+1 queries when listing incidents?** We collect unique `serviceId`s from the page and fetch `{ _id, name, slug }` in a single `$in` query, then map them in memory.
