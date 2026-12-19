# ContextOps

[![CI](https://github.com/OWNER/REPO/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/REPO/actions/workflows/ci.yml)

> Replace `OWNER/REPO` with your GitHub repository slug. **CI status:** workflow updated in Phase 14; it has **not run yet** until pushed to GitHub.

ContextOps is a connected engineering context console (MERN + TypeScript) that links service dependencies, signed deployment webhooks, deduplicated alerts, and incidents so responders immediately see which recent deployments are most likely to have caused an outage, with human-readable reasons.

> **Unofficial candidate project.** Built for the Frigga Cloud Software Developer Intern practical challenge. Not affiliated with, endorsed by, or built by Frigga Cloud.

---

## Problem and solution

When production breaks, engineers jump between repositories, CI/CD deploy logs, monitoring alerts, and on-call timelines to answer one question: **"what changed?"**

ContextOps connects those signals around each **service**:
1. Services declare their upstream dependencies (`dependsOn`) in a cycle-safe graph.
2. CI pipelines send HMAC-SHA256 signed deployment events; monitoring sends signed alert events.
3. Noisy alert bursts collapse atomically into a single deduplicated alert row (`count`).
4. High-severity alerts open at most one active incident per service (enforced by a MongoDB partial unique index) and automatically rank recent upstream production deployments using a transparent time-decay + graph-hop heuristic.

---

## Features

- **Ecosystem Portal & Public Status (`/`, `/status`, `/code0`)**
  - Lifecycle-grouped Frigga ecosystem portal (`Understand → Plan → Build → Deploy → Operate → Respond`) using only verified public descriptions, with deep links to ContextOps equivalents and an inline pipeline diagram.
  - Unauthenticated public status page (`/status`, auto-refreshes every 30 s) showing only `isPublic: true` services, generated incident titles, and `public: true` updates (never internal titles, assignees, emails, or secrets).
  - `/code0` page rendering [docs/CODE0_LOG.md](docs/CODE0_LOG.md) directly.
- **Auth & RBAC (`/login`, `/register`, `/app/users`)**
  - `bcryptjs` password hashing, generic login errors with dummy-hash timing equalization, HS256 JWTs, per-request user lookup, and `viewer < member < admin` role hierarchy.
- **Service Catalog & Dependency Graph (`/app/services`, `/app/services/:slug`, `/app/graph`)**
  - Service CRUD with immutable slugs, cycle detection (`409 CYCLE_DETECTED`), AES-256-GCM encrypted webhook secrets shown once on create/rotate, and unified service timeline.
  - Interactive `@xyflow/react` dependency graph with pure layered layout, upstream (blue) / downstream (orange) path highlighting, impact side panel, and accessible Table view fallback.
- **Signed Webhook Ingestion & Alert Deduplication**
  - Raw-body `HMAC-SHA256` verification (`X-ContextOps-Timestamp` + `X-ContextOps-Signature: v1=...`) with replay protection, slug anti-enumeration, and `webhookdeliveries` idempotency.
  - Deterministic alert fingerprinting (masking digits and UUIDs/hex IDs) with atomic aggregation upserts and monotonic severity escalation.
- **Incident Engine, Correlation & Escalation (`/app`, `/app/incidents`, `/app/incidents/:number`)**
  - Race-safe incident creation, conditional atomic state transitions (`open -> acknowledged -> resolved`), timeline updates, and change-to-incident correlation (`corr-v1`).
  - Plain `setInterval` escalation scheduler with overlap guard and atomic level bumps.
- **Demo Lab (`/app/demo`)**
  - `DEMO_MODE`-gated one-click scenarios (`full-cascade`, `bad-deploy`, `alert-storm`, `resolve-all`, `reset`) with live incident polling and an explicit HMAC-bypass notice.

---

## Screenshots and demo

> Capture and commit screenshots to `docs/screenshots/` (or replace these placeholders before submission):

- **Demo video:** `[INSERT_DEMO_VIDEO_LINK]`
- **Live URL:** `[INSERT_LIVE_CLIENT_URL]`

| Screen | Placeholder |
|---|---|
| Ecosystem Portal (`/`) | `[Screenshot: docs/screenshots/portal.png]` |
| Console Dashboard (`/app`) | `[Screenshot: docs/screenshots/dashboard.png]` |
| Incident Detail + Ranked Suspects (`/app/incidents/:number`) | `[Screenshot: docs/screenshots/incident-suspects.png]` |
| Dependency Graph (`/app/graph`) | `[Screenshot: docs/screenshots/graph.png]` |
| Public Status Page (`/status`) | `[Screenshot: docs/screenshots/status.png]` |
| Demo Lab (`/app/demo`) | `[Screenshot: docs/screenshots/demo-lab.png]` |

---

## Tech stack

| Layer | Technology |
|---|---|
| Runtime & Language | Node.js 24, TypeScript (strict mode), npm workspaces |
| Backend | Express 5, Mongoose 9, Zod 4, `jsonwebtoken`, `bcryptjs`, `helmet`, `cors`, `express-rate-limit`, `pino` |
| Database | MongoDB 7 (Docker Compose locally, MongoDB Atlas in cloud, `mongodb-memory-server` in tests) |
| Frontend | React 19, Vite, Tailwind CSS v4, React Router v7, TanStack Query v5, `@xyflow/react`, `react-markdown` |
| API Docs | OpenAPI 3.0.3 (`server/openapi.yaml`) + `swagger-ui-express` + `@apidevtools/swagger-parser` |
| Testing & Quality | Vitest, Supertest, `@vitest/coverage-v8`, React Testing Library, ESLint 10, Prettier |
| Containers & CI | Multi-stage Docker (`node:24-alpine`, `nginx:alpine`), GitHub Actions |

---

## Architecture

### Server layering rules
- Dependency flow is strictly `routes -> controllers -> services -> models`.
- Controllers only parse/validate with Zod, call a service, and format `{ data, meta? }` responses; async errors propagate natively in Express 5 to a single `errorHandler`.
- `server/src/lib/` is **pure** (no Express or Mongoose imports) so core algorithms (HMAC, AES-GCM crypto, graph traversal, fingerprinting, correlation, state machine, health) are unit-tested without a database.

### Component diagram

```mermaid
flowchart LR
  Browser["Browser (React + Vite)"] -->|"HTTPS + Bearer JWT"| API["Express 5 API (/api/v1)"]
  CI["CI / Monitoring"] -->|"POST + HMAC-SHA256"| API
  API -->|"Mongoose (sanitizeFilter)"| Mongo["MongoDB 7"]
  Scheduler["Escalation Interval"] -->|"Atomic findOneAndUpdate"| Mongo
```

### Webhook to incident sequence

```mermaid
sequenceDiagram
  participant S as CI / Monitor
  participant W as Webhook Middleware
  participant D as webhookdeliveries
  participant A as Alert Service
  participant I as Incident + Correlation
  S->>W: POST /webhooks/:slug/alerts (rawBody + X-ContextOps-Signature)
  W->>W: Check timestamp skew & timingSafeEqual HMAC
  W->>D: Insert (serviceId, kind, eventId) processing
  D-->>W: Duplicate key -> 200 { duplicate: true }
  W->>A: Normalize title & compute sha256 fingerprint
  A->>A: Atomic upsert open alert (inc count, max severity)
  A->>I: Attach to active incident or create (partial unique index)
  I->>I: Rank upstream production deploys (corr-v1)
  I-->>S: 201 Created / 200 Deduplicated
```

### Core entity relationships

```mermaid
erDiagram
  SERVICE ||--o{ SERVICE : "dependsOn"
  SERVICE ||--o{ DEPLOYMENT : "receives"
  SERVICE ||--o{ ALERT : "receives"
  SERVICE ||--o{ INCIDENT : "opens (max 1 active)"
  INCIDENT ||--o{ ALERT : "attaches"
  USER ||--o{ INCIDENT : "assigned to"
```

---

## Correlation algorithm (`corr-v1`)

`rankSuspects` (`server/src/lib/correlation.ts`) is a deterministic, transparent heuristic (not AI):

1. **Graph walk:** BFS over `dependsOn` from the incident service up to `maxDepth = 2` (`0` = same service, `1` = direct dependency, `2` = transitive dependency).
2. **Candidate filter:** Production deployments (`env = "production"`, `status in ["success", "rolled_back"]`) deployed within `CORRELATION_LOOKBACK_MINUTES` (default `360`) before `incident.startedAt`.
3. **Score:**
   $$\text{score} = e^{-\Delta t / \tau} \times \text{graphScore}$$
   where $\Delta t$ is minutes before the incident, $\tau = 60$ (`CORRELATION_TAU_MINUTES`), and `graphScore` is `{ 0: 1.0, 1: 0.6, 2: 0.3 }`.
4. **Sort & explain:** Sort by `score` descending (tie-break by `deployedAt` desc, then `deploymentId`), take top 3, and attach human-readable `reasons`.

**Worked example:** `checkout-api` opens an incident at `12:00`. `payments-api` (direct dependency, `1` hop upstream, `graphScore = 0.6`) had a production deploy `4` minutes earlier at `11:56`:
- `timeScore = exp(-4 / 60) = 0.9355`
- `score = 0.9355 * 0.6 = 0.5613`
- Reasons: `["Deployed 4 min before the first alert", "Direct dependency (1 hop upstream)", "Commit deadbee by Alice"]`

---

## Security summary

- Passwords hashed with `bcryptjs`; unknown email and wrong password return identical `401` errors using dummy-hash comparison.
- Webhook secrets encrypted at rest with AES-256-GCM (`select: false`), verified on raw request bytes via `crypto.timingSafeEqual` with timestamp replay tolerance and slug anti-enumeration.
- `helmet`, env-driven CORS allow-list, 100 kb JSON body limit, per-route rate limits, strict `.strict()` Zod schemas, Mongoose `sanitizeFilter: true`, and Pino auth/signature header redaction.
- `npm audit --omit=dev` reported `0` vulnerabilities. Full control matrix and trade-offs: [docs/SECURITY.md](docs/SECURITY.md).

---

## Setup

**Prerequisites:** Node.js `24`, npm `11`, Docker (for MongoDB).

```powershell
# 1. Clone and install dependencies
git clone <YOUR_REPO_URL>
cd ContextOps
npm install

# 2. Create local env files
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env

# 3. Start MongoDB
docker compose up -d mongo

# 4. Seed demo services, users, deploys, and resolved incidents
npm run db:seed
```

---

## Run

```powershell
# Development (API on :4000, Vite client on :5173)
npm run dev

# Quality & tests
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:coverage
npm run build

# Full containerized stack (MongoDB + API on :4000 + Nginx web on :8080)
Copy-Item .env.example .env
docker compose up --build -d
docker compose exec api npm run db:seed:prod
```

---

## Using webhooks

After creating or seeding a service and capturing its one-time `whsec_...` secret, send a signed event with the included CLI:

```powershell
npm run webhook:send -- `
  --url http://localhost:4000 `
  --slug payments-api `
  --secret whsec_your_secret_here `
  --kind deployment `
  --json '{"eventId":"dep-101","env":"production","version":"2.9.10","commitSha":"abcdef1","author":"aqib","status":"success","deployedAt":"2026-12-19T12:00:00.000Z"}'
```

See [docs/API.md](docs/API.md) for alert payloads and signature headers.

---

## API documentation

- Interactive Swagger UI: `http://localhost:4000/api/v1/docs`
- Raw OpenAPI JSON: `http://localhost:4000/api/v1/openapi.json`
- Source specification: [server/openapi.yaml](server/openapi.yaml) and [docs/API.md](docs/API.md)

---

## Testing summary

Verified across 3 consecutive runs of `npm test` and `npm run test:coverage`:

- **Server (`vitest` + `supertest` + `mongodb-memory-server`):** `22` test files, `180` tests passing (including `server/tests/e2e/cascade.test.ts`).
- **Server coverage (`@vitest/coverage-v8`):** `91.55%` lines (`90.93%` statements, `95.8%` functions) overall; `99.11%` lines (`100%` functions) on pure `server/src/lib/`.
- **Client (`vitest` + React Testing Library + `jsdom`):** `9` test files, `26` tests passing.
- **Manual QA checklist:** [docs/QA.md](docs/QA.md) (`36` test cases).

---

## Demo credentials

> **Demo deployments only** (`DEMO_MODE=true`). Never reuse these credentials in a real environment.

| Role | Email | Password |
|---|---|---|
| Admin | `admin@contextops.dev` | `DemoPass123!` |
| Member | `member@contextops.dev` | `DemoPass123!` |
| Viewer | `viewer@contextops.dev` | `DemoPass123!` |

---

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for step-by-step instructions covering MongoDB Atlas, Render (`render.yaml`), Vercel (`client/vercel.json`), cloud seeding, CORS setup, and `npm run smoke`.

---

## AI development experience

### Code0 tasks (to be completed by Aqib)
> Fill in 3–5 concrete tasks from [docs/CODE0_LOG.md](docs/CODE0_LOG.md) before submission:
1. `[Code0 Task 1 — what Code0 produced and what you verified/adjusted]`
2. `[Code0 Task 2 — what Code0 produced and what you verified/adjusted]`
3. `[Code0 Task 3 — what Code0 produced and what you verified/adjusted]`

### Other AI assistance & verification workflow
Portions of boilerplate, test scaffolding, and documentation were drafted with AI coding assistance (including Google Antigravity). Every generated module and UI flow was verified through strict TypeScript checks, ESLint/Prettier gates, unit/integration/e2e tests (`180` server + `26` client tests), per-phase architectural learn notes (`docs/learn/01-*.md` through `14-*.md`), and manual QA against [docs/QA.md](docs/QA.md).

---

## Known limitations

See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

---

## Project structure

```text
/
├── .github/workflows/ci.yml   # Lint/typecheck, server coverage, client build, Docker build
├── client/                    # React + Vite + Tailwind + @xyflow/react SPA + Dockerfile
├── server/                    # Express 5 + Mongoose + Zod API + scripts + openapi.yaml + Dockerfile
├── docs/                      # ADRs, SECURITY.md, QA.md, DEPLOYMENT.md, KNOWN_LIMITATIONS.md, learn/
├── docker-compose.yml         # mongo + api + web stack
└── render.yaml                # Render Blueprint for API deployment
```

---

## License

MIT
