# 13 — Public Portal, Status Page, Dependency Graph, Demo Lab, Code0 Page

## What I built
- Ecosystem portal at `/` reading `GET /api/v1/ecosystem` with an unofficial-project banner, lifecycle stepper, verified offering cards with deep links, a links-only "More from Frigga" row, and an inline SVG pipeline diagram.
- Public status page at `/status` polling every 30s with no auth required, showing overall status, public services, active incidents (public updates only), and resolved incidents from the last 7 days.
- Dependency graph at `/app/graph` using `@xyflow/react`, a pure layered layout helper (`client/src/lib/graph-layout.ts`), upstream/downstream highlighting, an impact side panel (`GET /api/v1/services/:id/impact`), and an accessible Table view toggle.
- Demo Lab at `/app/demo` gated by `VITE_DEMO_MODE`, with scenario buttons, an HMAC-bypass disclaimer, a live incident polling panel displaying suspect #1, and a "What to look for" checklist.
- "Built with Code0" page at `/code0` importing `docs/CODE0_LOG.md?raw` through `react-markdown`, linked in the nav and footer, plus per-route `document.title` and meta tags.

## Why this design
- Pure `computeHighlightSets` and `computeLayeredLayout` keep graph behavior trivially unit-testable without mocking React Flow or adding a layout dependency like dagre.
- Table view provides full keyboard accessibility and a readable fallback on narrow viewports where panning a node canvas is awkward.
- Reading `VITE_DEMO_MODE` inside the component keeps gating testable with `vi.stubEnv` and matches the sidebar check in `AppLayout`.
- Rendering `docs/CODE0_LOG.md?raw` directly ensures the `/code0` page never drifts from the single source of truth in the repo.

## How it works
1. `PublicHomePage` filters `byStage` groups client-side when a lifecycle stage pill is clicked and maps each verified offering's `contextOpsFeature` to `/app/graph`, `/app/incidents`, or `/status`.
2. `OfferingCard` only renders for `verified: true` offerings; `moreFromFrigga` renders `<a>` tags with name + URL only so unverified descriptions can never appear.
3. `StatusPage` fetches `/public/status` with `refetchInterval: 30_000` and displays `useSecondsAgo(query.dataUpdatedAt)`.
4. `GraphPage` relaxes node depths iteratively (capped at `nodes.length` passes for cycle safety), joins live health from `/services?limit=100`, and on node click colors upstream paths blue (`#38bdf8`) and downstream paths orange (`#fb923c`).
5. `DemoLabPage` triggers `/demo/scenarios/*`, stores the returned incident code, polls `/incidents/:code` every 5s, and invalidates dashboard, incidents, services, and public status queries.

## Failure modes handled
- Cycles, self-edges, diamonds, and disconnected nodes in `graph-layout.ts` always terminate and never include the selected node in its own highlight sets.
- Unauthenticated access to `/status` works cleanly; missing or failed API responses show `ErrorState` with a retry button.
- Viewers see disabled scenario buttons on `/app/demo`; only admins see the destructive "Reset Demo Data" button (behind a confirmation dialog).
- Setting `VITE_DEMO_MODE=false` hides all scenario controls and renders an unavailable card.

## 5 questions a reviewer might ask
1. **Why didn't you use dagre/elk for graph layout?** We only need a clean left-to-right dependency view; a ~45-line iterative depth relaxation avoids an extra dependency and handles cycles predictably.
2. **How do you guarantee unverified Frigga offerings have no claims?** The server Zod schema rejects descriptions on `verified: false` items, and the UI component only reads `name` and `officialUrl` for `moreFromFrigga`.
3. **Why does Demo Lab bypass HMAC?** Demo Lab lets reviewers trigger cascades from the browser without managing signing secrets; a prominent banner and server note explain that real webhooks require `X-ContextOps-Signature`.
4. **How do you ensure `/app/graph` is accessible?** Every service and its upstream/downstream edges are also available via the Table view toggle with standard links and semantic table headers.
5. **How does `/code0` stay in sync with the repo?** Vite imports `docs/CODE0_LOG.md?raw` at build time (enabled via `server.fs.allow: ['..']` for dev) and renders it with `react-markdown`.
