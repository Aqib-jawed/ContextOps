# 12 — Console Pages

## What I built
Implemented every authenticated console page: `DashboardPage` (10s polling, summary cards, `"Updated Ns ago"` badge, services health grid, recent incidents/deployments), `ServicesPage` (search, tier filter, cursor `Load more`, admin `"New service"` dialog with one-time `SecretOncePanel`), `ServiceDetailPage` (Overview, Timeline with `Load more`, Dependencies/impact + cycle-safe editor, Integration + Rotate secret, Escalation policy editor), `IncidentsPage` (filters, active-first sort, 10s polling), `IncidentDetailPage` (ranked **Suspected Changes** panel with score bars and reasons, deduped alerts badges, timeline, permission-aware actions with `409 INVALID_TRANSITION` refetch recovery), and `UsersPage` (admin role updates with confirmation).

## Why this design
- `SecretOncePanel` holds plaintext webhook secrets only in ephemeral dialog state and wipes them on close so secrets never linger in memory or query caches.
- Only admins fetch `/api/v1/users` on Incident Detail; members get `"Assign to me"` / `"Unassign me"` controls so the browser never fires unauthorized `403` requests.
- Invalid state transitions disable buttons with explanatory `title` tooltips **and** handle server-side `409 INVALID_TRANSITION` gracefully by refetching fresh state.

## How it works
1. `DashboardPage` polls `/dashboard/summary` and `/services` every 10 seconds and updates a live `useSecondsAgo(dataUpdatedAt)` counter.
2. `CreateServiceDialog` submits `POST /services`, swaps to `SecretOncePanel` with a Copy button, and clears state on close.
3. `ServiceDetailPage` splits Overview, Timeline, Dependencies, Integration, and Escalation into accessible `role="tablist"` tabs.
4. `IncidentDetailPage` renders `suspectedChanges` in rank order with percentage bars, short SHA, author, and plain-English reasons from `corr-v1`.
5. `IncidentActions` hides mutating controls from `viewer`, invalidates incident/list/dashboard queries after mutations, and catches `409 INVALID_TRANSITION` to warn + refetch.

## Failure modes handled
- `409 INVALID_TRANSITION` (stale tab racing another responder) → shows inline alert + toast and immediately refetches.
- `409 CYCLE_DETECTED` when editing dependencies → displays clear server error inside the Dependencies card.
- `409 CONFLICT` when demoting last admin → toasted cleanly without corrupting UI state.
- Empty, loading, and error states (with Retry) on every page and tab.

## 5 questions a reviewer might ask
1. **Why clear `createdSecret` on dialog close?** Plaintext webhook secrets are shown once by design; wiping React state avoids leaking them if the dialog is reopened.
2. **How does the UI handle concurrent edits to an incident?** If someone acknowledges or resolves in another tab, `409 INVALID_TRANSITION` shows a clear message and triggers query invalidation/refetch.
3. **Why don't members see the full user dropdown on Incident Detail?** `GET /api/v1/users` is admin-only; members get self-assign/unassign without generating unnecessary `403` calls.
4. **How does `"Load more"` cursor pagination work on the timeline?** The first page lives in TanStack Query; subsequent pages append into local state using `meta.nextCursor`.
5. **Why show `x25 deduped` badges on alerts?** It makes alert deduplication immediately legible during incident triage and Demo Lab runs.
