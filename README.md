# ContextOps

**Connected engineering context for incident response: when production breaks, see *what changed* in seconds.**

[![CI](https://github.com/Aqib-jawed/ContextOps/actions/workflows/ci.yml/badge.svg)](https://github.com/Aqib-jawed/ContextOps/actions/workflows/ci.yml)
![Stack](https://img.shields.io/badge/stack-MongoDB%20·%20Express%20·%20React%20·%20Node-3c873a)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![License](https://img.shields.io/badge/license-MIT-blue)

> **Unofficial candidate project.** Built for the Frigga Cloud Software Developer Intern practical challenge. It is not affiliated with, endorsed by, or built by Frigga Cloud. Product descriptions on the portal page are limited to what Frigga publishes on its own website.

| | |
|---|---|
| **Live demo** | [ADD: https://your-client-url] |
| **API docs (Swagger)** | [ADD: https://your-api-url/api/v1/docs] |
| **Demo video (2 min)** | [ADD: link] |
| **Demo logins** | See [Demo accounts](#demo-accounts) (public, demo deployment only) |

## Table of contents
1. [The problem and the solution](#1-the-problem-and-the-solution)
2. [Features and user workflows](#2-features-and-user-workflows)
3. [Screenshots and demo](#3-screenshots-and-demo)
4. [Technology stack](#4-technology-stack)
5. [System design](#5-system-design)
6. [Database design](#6-database-design)
7. [API overview](#7-api-overview)
8. [Validation and error handling](#8-validation-and-error-handling)
9. [Testing and quality](#9-testing-and-quality)
10. [Getting started](#10-getting-started)
11. [Deployment](#11-deployment)
12. [Project structure](#12-project-structure)
13. [AI development experience](#13-ai-development-experience)
14. [Known limitations](#14-known-limitations)
15. [Roadmap](#15-roadmap)
16. [Documentation index](#16-documentation-index)
17. [License and author](#17-license-and-author)

---

## 1. The problem and the solution

### The problem
At 2 a.m. an alert fires. To answer the first question, **"what changed?"**, an on-call engineer opens the deploy tool, the repository, the monitoring dashboard and the paging tool, then correlates timestamps by hand. Meanwhile:
- the same failure fires **dozens of near-identical alerts**, burying the real signal;
- nobody is sure **which service's** change is to blame when services depend on each other;
- stakeholders ask for status, and an engineer has to stop debugging to write updates.

### The solution
ContextOps connects those signals around a **service**. Deploys and alerts arrive as signed webhooks; duplicate alerts collapse into one; a single incident opens per service; and a transparent correlation engine ranks the recent deploys, on that service and the services it depends on, that most likely caused the incident, each with human-readable reasons. A public status page communicates safely to everyone else.

It mirrors the "connected engineering context" idea Frigga describes for its products, implemented as a small system the author fully owns.

### Impact (by design)
- **Noise reduction:** the built-in Demo Lab scenario sends 25 near-duplicate alert events. ContextOps collapses them into **1 alert with `count: 25`** and **1 incident**, i.e. 96% fewer items to triage.
- **One-screen answer to "what changed?":** every incident lists its top suspected changes with score, version, commit, author and reasons.
- **Safe communication:** the public status page exposes only generated titles and updates explicitly marked public, never internal details.
- **Operational safety by construction:** replayed or duplicated webhooks are harmless, and concurrent alerts can never produce two incidents for one service (enforced by the database, not just by code).

---

## 2. Features and user workflows

### Features
**Service catalog and dependency graph**
- Create services with owner, tier, repo and public-status flag
- Declare dependencies (`dependsOn`); cycles are rejected (`409 CYCLE_DETECTED`)
- Interactive dependency graph with health colors and upstream/downstream impact highlighting
- Per-service unified timeline (deploys, alerts, incident events) and impact view

**Secure event ingestion**
- Per-service webhook secret, **shown once**, stored **encrypted (AES-256-GCM)**, rotatable
- HMAC-SHA256 signatures over the raw body, timestamp tolerance (replay protection), timing-safe comparison
- Idempotent delivery by `eventId`: retries and duplicates never double-process

**Alert pipeline**
- Fingerprinting with normalization (digits and ids masked) so "latency 512 ms" and "latency 530 ms" are one alert
- Atomic upsert dedupe with a counter and severity that only escalates

**Incident management**
- Automatic incident creation by severity threshold; exactly one active incident per service
- Lifecycle `open -> acknowledged -> resolved`, assignment, timeline, public/private updates
- Escalation policies per service with an in-process scheduler (notifications are simulated)

**Correlation engine (highlight)**
- Ranks recent deploys by time proximity and dependency-graph distance, with reasons (`corr-v1`)

**Visibility**
- Dashboard: open incidents by severity, health grid, MTTR (30 days), alert noise reduction, recent deploys
- Public status page and a public **ecosystem portal** that groups Frigga's published offerings by lifecycle stage and maps each to the ContextOps capability that demonstrates the idea
- **Demo Lab**: one click runs a full failure cascade so reviewers see everything in seconds

**Platform quality**
- JWT authentication with role-based access control (viewer, member, admin)
- OpenAPI/Swagger documentation, structured JSON logging with request ids, health and readiness probes
- Dockerized, CI-checked, seeded demo data

### Roles
| Capability | viewer | member | admin |
|---|:-:|:-:|:-:|
| Read services, deploys, alerts, incidents, graph, dashboard | yes | yes | yes |
| Acknowledge/resolve incidents, post updates, assign, recompute suspects | no | yes | yes |
| Run non-destructive Demo Lab scenarios | no | yes | yes |
| Manage services, rotate secrets, escalation policy | no | no | yes |
| Manage user roles, reset demo data | no | no | yes |

### Core user workflows
1. **Onboard a service (admin):** create service -> copy the webhook secret (shown once) -> configure CI to send signed deploy events.
2. **Ship a change:** CI posts a signed deploy event -> stored once -> visible in the service timeline.
3. **Something breaks:** monitoring posts signed alerts -> duplicates collapse -> if severity >= threshold an incident opens -> suspected changes are ranked.
4. **Respond (member):** acknowledge (stops escalation) -> post updates (optionally public) -> resolve.
5. **Communicate:** the public status page reflects service health and public updates.
6. **Evaluate (reviewer):** open Demo Lab -> run "full cascade" -> follow the incident.

---

## 3. Screenshots and demo

<!-- Capture these and save under docs/img/. Keep file names stable so the links below work. -->
| View | Screenshot |
|---|---|
| Ecosystem portal | ![Portal](docs/img/portal.png) [ADD] |
| Dashboard | ![Dashboard](docs/img/dashboard.png) [ADD] |
| Incident with ranked suspects | ![Incident](docs/img/incident.png) [ADD] |
| Dependency graph with impact highlighting | ![Graph](docs/img/graph.png) [ADD] |
| Public status page | ![Status](docs/img/status.png) [ADD] |
| Demo Lab | ![Demo Lab](docs/img/demo-lab.png) [ADD] |

**Demo video:** [ADD: link]. **Suggested 90-second walkthrough:** portal -> login -> graph -> Demo Lab "full cascade" -> incident page (one deduped alert, payments deploy ranked first with reasons) -> acknowledge -> resolve -> status page recovers.

---

## 4. Technology stack

| Layer | Technology | Why |
|---|---|---|
| Database | **MongoDB 7** + Mongoose | Document model fits event and timeline data; partial unique indexes and atomic upserts give race-safe invariants |
| API | **Node.js 24, Express 5, TypeScript (strict)** | Native async error propagation; end-to-end typing |
| Validation | **Zod** (strict schemas) | One source of truth for runtime validation and types |
| Auth | JWT (HS256), bcryptjs | Stateless auth; pure-JS hashing avoids native build issues |
| Security middleware | helmet, cors allow-list, express-rate-limit | Standard hardening |
| Logging | pino + pino-http | Structured JSON logs with request ids |
| Docs | OpenAPI 3 + swagger-ui-express | Browsable API contract |
| Frontend | **React, Vite, TypeScript, React Router, TanStack Query, Tailwind CSS** | Fast dev loop, server-state caching and polling |
| Graph UI | `@xyflow/react` | Interactive dependency graph |
| Testing | Vitest, Supertest, mongodb-memory-server, React Testing Library | Fast, hermetic tests with a real MongoDB engine |
| Tooling | ESLint, Prettier, npm workspaces | Consistent quality gates |
| DevOps | Docker, Docker Compose, GitHub Actions | Reproducible builds and CI |

---

## 5. System design

### 5.1 Requirements
**Functional**
- Ingest authenticated deploy and alert events from external systems
- Deduplicate alerts, open and manage incidents, escalate unacknowledged ones
- Explain incidents with ranked suspected changes
- Provide a role-protected console and a privacy-safe public status page

**Non-functional**
| Quality | How it is addressed |
|---|---|
| Correctness under concurrency | Partial unique indexes, atomic upserts, conditional state transitions |
| Reliability of ingestion | Idempotency keys, delivery table, retry-safe failure handling |
| Security | HMAC webhooks, encrypted secrets, RBAC, rate limits, strict validation, no leakage on public endpoints |
| Explainability | Transparent scoring formula, reasons per suspect, no black boxes |
| Observability | Structured logs with request ids, `/health` and `/ready` |
| Maintainability | Layered modules, pure `lib/`, strict TypeScript, lint and coverage gates |
| Operability | Docker, CI, seed/demo tooling, smoke test script |

### 5.2 System context
```mermaid
flowchart LR
    subgraph Sources["Event sources (signed webhooks)"]
        CI["CI/CD pipeline"]
        MON["Monitoring / alerting tools"]
    end
    subgraph People["People"]
        ENG["Engineers<br/>(viewer / member / admin)"]
        PUB["Public visitors"]
    end
    subgraph ContextOps["ContextOps"]
        WEB["React SPA<br/>(Vite, TanStack Query)"]
        API["Express API<br/>(Node 24, TypeScript)"]
        SCH["Escalation scheduler<br/>(in-process)"]
        DB[("MongoDB")]
    end
    CI -- "POST /webhooks/:slug/deployments<br/>HMAC + timestamp" --> API
    MON -- "POST /webhooks/:slug/alerts<br/>HMAC + timestamp" --> API
    ENG --> WEB
    PUB --> WEB
    WEB -- "REST/JSON + JWT" --> API
    API <--> DB
    SCH --> DB
    SCH -. "same process" .- API
```

### 5.3 Layered architecture (backend)
```mermaid
flowchart TB
    R["Routes + middleware<br/>auth · RBAC · rate limit · request id"]
    C["Controllers<br/>validate (Zod) · call service · shape response"]
    S["Services<br/>business logic and data access"]
    M["Models (Mongoose)<br/>schemas and indexes only"]
    DB[("MongoDB")]
    L["lib/ pure functions<br/>fingerprint · hmac · crypto · graph · correlation · state machine · health"]
    J["jobs/<br/>escalation tick + scheduler"]
    R --> C --> S --> M --> DB
    S --> L
    J --> S
```
**Rules that keep it maintainable:** controllers hold no business logic; services own business logic and DB access; models hold schema and indexes only; `lib/` has no Express or Mongoose imports, so the interesting algorithms are plain, unit-testable functions; all configuration is read once from a Zod-validated `env.ts` that fails fast.

### 5.4 Key flow: signed alert to incident
```mermaid
sequenceDiagram
    autonumber
    participant M as Monitoring tool
    participant A as API (webhook router)
    participant D as webhookdeliveries
    participant AL as alerts
    participant I as incidents
    participant C as correlation (pure fn)
    M->>A: POST /webhooks/checkout-api/alerts<br/>raw body + timestamp + v1=HMAC
    A->>A: decrypt service secret, verify timestamp window and HMAC (timing-safe)
    A->>D: insert {serviceId, kind, eventId}  (unique)
    alt eventId already seen
        D-->>A: duplicate key
        A-->>M: 200 {duplicate: true}
    else first delivery
        A->>AL: atomic upsert by fingerprint (count++, severity = max)
        AL-->>A: alert (new or deduplicated)
        A->>I: active incident for this service?
        alt exists
            I-->>A: attach alert, bump severity if higher
        else none and severity >= threshold
            A->>I: create incident (unique partial index: one active per service)
            I->>C: rankSuspects(incident, dependsOn graph, candidate deploys)
            C-->>I: top suspects with scores and reasons
        end
        A-->>M: 201 created / 200 deduplicated
    end
```

### 5.5 Incident state machine
```mermaid
stateDiagram-v2
    [*] --> open: alert at or above threshold
    open --> open: escalate (scheduler, unacknowledged)
    open --> acknowledged: acknowledge (member)
    open --> resolved: resolve (member)
    acknowledged --> resolved: resolve (member)
    resolved --> [*]
```
Transitions are **conditional atomic updates** (`findOneAndUpdate` filtered by current status), so two simultaneous requests cannot both win; the loser receives `409 INVALID_TRANSITION`. `resolved` is terminal (a new alert opens a new incident).

### 5.6 The correlation engine (`corr-v1`)
A pure function with no database access. For an incident on service *S* starting at time *T*:

1. **Upstream distances:** BFS over `dependsOn` from *S* (0 = same service, 1 = direct dependency, 2 = dependency of a dependency), cycle-safe, `maxDepth = 2`.
2. **Candidates:** deployments on those services with `env = production`, `status ∈ {success, rolled_back}`, and `T - lookback ≤ deployedAt ≤ T`.
3. **Score** = `timeScore × graphScore`, where `timeScore = exp(-minutesBefore / τ)` (τ = 60 min) and `graphScore = {0: 1.0, 1: 0.6, 2: 0.3}`.
4. **Order** by score, then `deployedAt` (newest), then id for full determinism; keep the top 3.
5. **Explain** each suspect: *"Deployed 12 min before the first alert"*, *"Direct dependency (1 hop upstream)"*, *"Commit abc1234 by &lt;author&gt;"*.

**Worked example.** `checkout-api` depends on `payments-api`. An incident starts on `checkout-api` at 14:00.

| Deploy | Minutes before | Hops | timeScore | graphScore | Score |
|---|---:|---:|---:|---:|---:|
| `payments-api` v2.4.1 at 13:48 | 12 | 1 | e^(-0.2) = 0.8187 | 0.6 | **0.4912** |
| `checkout-api` v1.9.0 at 11:00 | 180 | 0 | e^(-3) = 0.0498 | 1.0 | 0.0498 |

The recent upstream change outranks an old change on the incident's own service, which matches engineering intuition. Deploys on *downstream* services (those that depend on checkout) are never candidates, because they cannot have caused an upstream failure.

**What it is not:** a root-cause analyzer. It is a transparent, tunable heuristic (`CORRELATION_LOOKBACK_MINUTES`, `CORRELATION_TAU_MINUTES`) whose output a human can sanity-check, deliberately not presented as "AI".

### 5.7 Reliability and failure-mode analysis
| Failure or abuse case | Mitigation |
|---|---|
| Provider retries or sends duplicates | `eventId` idempotency via unique delivery record; duplicates return `200 {duplicate:true}` |
| Replay of a captured request | Timestamp window (default ±300 s) plus signature over `timestamp.body` |
| Forged or tampered payload | HMAC-SHA256 on raw bytes, `timingSafeEqual`; identical `401` for unknown slug and bad signature (no enumeration) |
| 20 alerts arrive in parallel | Atomic upsert; partial unique index `(serviceId, fingerprint)` for open alerts; one retry on duplicate-key race |
| Two incidents created at once for one service | Partial unique index `(serviceId)` where `active = true`; the loser re-fetches and attaches |
| Ack and resolve race | Conditional atomic transitions; loser gets `409` |
| Scheduler runs on two instances | Escalation uses a conditional update on `escalationLevel`, so each level fires at most once |
| Processing fails after the delivery record is written | Delivery record is removed so the sender's retry can succeed |
| Correlation throws | Logged and swallowed; incident creation is never blocked |
| MongoDB unavailable | `/ready` returns `503`; liveness (`/health`) stays independent |
| Webhook secret exposure | Encrypted at rest, never returned after creation, one-click rotation (old signatures stop working immediately) |
| Producer clock skew | Documented tolerance window; future-dated events beyond 2 minutes rejected |

### 5.8 Security design
| Concern | Control |
|---|---|
| Passwords | bcryptjs, generic login errors, dummy-hash compare for unknown emails |
| Sessions | Short-lived JWT; the user is re-loaded per request so role changes and deletions apply immediately |
| Authorization | Role hierarchy (viewer < member < admin) enforced in middleware and tested as a matrix |
| Input | Strict Zod schemas everywhere; Mongoose `sanitizeFilter`; body size limits (`413`) |
| Abuse | Rate limits: global, stricter on auth and webhooks |
| Transport/headers | helmet, CORS allow-list from env, `x-powered-by` disabled |
| Data exposure | Passwords, secrets and `__v` never serialized; public endpoints use generated titles and only public updates (leak test included) |
| Secrets in logs | Authorization header redacted; webhook bodies never logged |
| Dependencies | `npm audit` reviewed; allow-list of dependencies for the project |

Full control-to-code mapping: [`docs/SECURITY.md`](docs/SECURITY.md).

### 5.9 Deployment topology (reference)
```mermaid
flowchart LR
    DEV["Developer"] -->|git push| GH["GitHub"]
    GH -->|Actions| CI["CI: lint · typecheck · test · build · docker build"]
    GH -->|auto-deploy| VCL["Vercel<br/>React SPA"]
    GH -->|auto-deploy| RND["Render<br/>Express API container"]
    VCL -->|HTTPS REST| RND
    RND -->|TLS| ATL[("MongoDB Atlas")]
```
Locally, `docker compose` runs `web` (nginx) + `api` + `mongo`.

### 5.10 Scalability path and honest bottlenecks
Not load-tested. The design intentionally keeps the path to scale clear:
- **API is stateless** -> scale horizontally behind a load balancer (rate limiting needs a shared store at that point).
- **Scheduler is multi-instance safe** by conditional updates; at larger scale move it to a dedicated worker.
- **Ingestion** is synchronous; for bursty traffic put a queue between the webhook endpoint and processing (at-least-once + the existing idempotency model still apply).
- **MongoDB:** replica set for availability, read replicas for dashboards; if ever sharding, `serviceId` is the natural key for events. High-volume `alerts`/`deployments` could move to time-series collections.
- **Known hot spots:** per-incident embedded timeline growth, and the dashboard aggregations (indexed, measured with `scripts/explain.ts`, see [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md)).

### 5.11 Key design decisions
| Decision | Alternative considered | Why this choice |
|---|---|---|
| Encrypt webhook secrets (AES-256-GCM) | Hash them | HMAC verification needs the key itself; hashing would make verification impossible |
| Raw-body signature verification | Verify after JSON parsing | Re-serialized JSON can differ from the signed bytes |
| Delivery table for idempotency | In-memory cache | Survives restarts and works across instances |
| `active` flag + partial unique index | Application-level "check then insert" | The check-then-insert pattern is racy; the database enforces the invariant |
| `setInterval` scheduler with conditional updates | cron library / job queue | Fewer moving parts; still safe under multiple instances |
| Transparent scoring heuristic | ML model | Explainable in a review, tunable, deterministic and testable |
| JWT in `Authorization` header | httpOnly cookies | Cross-origin deployment (Vercel + Render) makes cookies awkward; trade-off documented (XSS exposure) |
| CommonJS TypeScript output | ESM | Avoids import-extension friction with no functional loss |

All decisions are recorded as ADRs in [`docs/DECISIONS.md`](docs/DECISIONS.md).

---

## 6. Database design

### 6.1 Why MongoDB here
- Incident timelines and event payloads are **document-shaped** and read together.
- The core correctness needs, "one active incident per service", "one open alert per fingerprint", "one record per event id", map directly onto **partial and unique indexes** plus **single-document atomic operations**, so no multi-document transactions are required.
- The dependency graph is small (tens to hundreds of services); adjacency lists stored on each service are sufficient and cheap to load.

### 6.2 Entity-relationship diagram
```mermaid
erDiagram
    USERS {
        ObjectId _id PK
        string email UK
        string role "viewer | member | admin"
        date lastLoginAt
    }
    SERVICES {
        ObjectId _id PK
        string name UK
        string slug UK "immutable"
        int tier
        boolean isPublic
        array dependsOn "refs to SERVICES"
        object webhookSecret "AES-256-GCM, select false"
        object escalationPolicy
    }
    DEPLOYMENTS {
        ObjectId _id PK
        ObjectId serviceId FK
        string eventId "unique with serviceId"
        string env
        string version
        string commitSha
        string status
        date deployedAt
    }
    ALERTS {
        ObjectId _id PK
        ObjectId serviceId FK
        ObjectId incidentId FK
        string fingerprint "unique among open"
        string severity
        int severityRank
        int count
        string status "open | resolved"
        date firstSeenAt
        date lastSeenAt
    }
    INCIDENTS {
        ObjectId _id PK
        int number UK "INC-0001"
        ObjectId serviceId FK
        ObjectId assigneeId FK
        string severity
        string status
        boolean active "unique per service when true"
        int escalationLevel
        date nextEscalationAt
        array timeline "embedded"
        array suspectedChanges "embedded snapshot"
    }
    WEBHOOKDELIVERIES {
        ObjectId _id PK
        ObjectId serviceId FK
        string kind
        string eventId
        string status
        date createdAt "TTL 7 days"
    }
    COUNTERS {
        string _id PK
        int seq
    }
    SERVICES ||--o{ DEPLOYMENTS : "receives"
    SERVICES ||--o{ ALERTS : "emits"
    SERVICES ||--o{ INCIDENTS : "has"
    SERVICES ||--o{ WEBHOOKDELIVERIES : "dedupes"
    SERVICES }o--o{ SERVICES : "dependsOn"
    INCIDENTS ||--o{ ALERTS : "groups"
    USERS |o--o{ INCIDENTS : "assigned to"
    INCIDENTS }o--o{ DEPLOYMENTS : "suspected changes"
```

### 6.3 Collections
All collections also carry `createdAt` and `updatedAt`.

**`users`**
| Field | Type | Notes |
|---|---|---|
| `name` | string | 2-80 chars |
| `email` | string | unique, lowercase, trimmed |
| `passwordHash` | string | bcrypt, `select:false` |
| `role` | enum | `viewer` (default), `member`, `admin` |
| `lastLoginAt` | date | |

**`services`**
| Field | Type | Notes |
|---|---|---|
| `name` / `slug` | string | both unique; slug immutable, kebab-case |
| `description`, `owner`, `repoUrl` | string | `repoUrl` must be https |
| `tier` | 1 / 2 / 3 | criticality |
| `isPublic` | boolean | appears on the public status page |
| `dependsOn` | ObjectId[] | "I call these"; validated: exist, no self, no cycles |
| `webhookSecret` | `{ciphertext, iv, tag}` | AES-256-GCM, `select:false`, shown once |
| `secretRotatedAt` | date | |
| `escalationPolicy.steps` | `[{afterMinutes, notifyRole}]` | default `[{5, member}, {15, admin}]` |

**`deployments`**: `serviceId`, `eventId`, `env` (production/staging/development), `version`, `commitSha` (7-40 hex), `author`, `message?`, `status` (success/failed/rolled_back), `deployedAt`, `receivedAt`.

**`alerts`**: `serviceId`, `fingerprint`, `title`, `message?`, `source`, `labels`, `severity` + `severityRank` (1-4), `count`, `firstSeenAt`, `lastSeenAt`, `status` (open/resolved), `resolvedAt?`, `incidentId?`.

**`incidents`**: `number`, `serviceId`, `title`, `severity`, `status`, `active`, `assigneeId?`, `startedAt`, `acknowledgedAt?`, `resolvedAt?`, `escalationLevel`, `nextEscalationAt?`, `timeline[]`, `suspectedChanges[]`, `suspectsComputedAt`, `algorithmVersion`.
Timeline entry types: `incident_opened`, `alert_attached`, `severity_changed`, `acknowledged`, `assigned`, `escalated`, `update`, `suspects_updated`, `resolved`, each with `at`, `actorId?`, `message`, `public`, `meta`.

**`webhookdeliveries`**: `serviceId`, `kind` (deployment/alert), `eventId`, `status` (processing/done), `createdAt`.
**`counters`**: `_id` (e.g. `incident`), `seq`; used for atomic human-friendly incident numbers.

### 6.4 Indexes and the queries they serve
| Collection | Index | Purpose |
|---|---|---|
| `users` | unique `email` | login lookup, duplicate prevention |
| `services` | unique `name`, unique `slug` | uniqueness, lookup by slug (webhook routing, UI routes) |
| `deployments` | unique `(serviceId, eventId)` | per-service idempotency safety net |
| `deployments` | `(serviceId, deployedAt -1)` | service timeline; correlation candidate window query |
| `deployments` | `(deployedAt -1)` | dashboard "recent deployments" |
| `alerts` | **partial unique** `(serviceId, fingerprint)` where `status = 'open'` | atomic dedupe; one open alert per fingerprint |
| `alerts` | `(serviceId, lastSeenAt -1)` | service timeline and alert lists |
| `alerts` | `(incidentId)` | alerts of an incident |
| `incidents` | **partial unique** `(serviceId)` where `active = true` | **at most one active incident per service**, race-safe |
| `incidents` | `(status, startedAt -1)` | incident lists and filters |
| `incidents` | unique `(number)` | `INC-0001` lookup |
| `webhookdeliveries` | unique `(serviceId, kind, eventId)` | idempotency |
| `webhookdeliveries` | TTL on `createdAt` (7 days) | automatic cleanup of idempotency records |

Hot-query plans are checked by `scripts/explain.ts` and recorded in [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md).

### 6.5 Embed or reference?
| Data | Choice | Reasoning |
|---|---|---|
| Incident `timeline` | **Embedded** | Bounded, always read with the incident, append-only |
| Incident `suspectedChanges` | **Embedded snapshot** | The ranking must stay stable and explainable even if deployments change later |
| Alerts, deployments | **Referenced collections** | Unbounded, queried independently, need their own indexes |
| `dependsOn` | **Embedded array of refs** | Tiny, read as a whole to build the graph in one query |
| Secrets | **Embedded, encrypted, hidden by default** | Co-located with the service, never selected unless verifying a webhook |

### 6.6 Consistency and concurrency strategy
No multi-document transactions are needed because each invariant is enforced by **one document write plus an index**:
- **Alert dedupe:** `findOneAndUpdate(..., {upsert: true})` + partial unique index; a duplicate-key race triggers a single retry.
- **One active incident per service:** insert with `active: true` + partial unique index; the loser attaches to the winner.
- **State transitions:** conditional `findOneAndUpdate` on current status.
- **Escalation:** conditional update on `escalationLevel`, so each step is applied once even with multiple workers.
- **Idempotent ingestion:** unique delivery key inserted *before* processing; removed if processing fails.
- **Incident numbers:** atomic `$inc` on `counters`.

### 6.7 Lifecycle and retention
- Idempotency records expire automatically after 7 days (TTL).
- Alerts, deployments and incidents are retained for the life of the demo; production use would add retention windows or archival (see [Roadmap](#15-roadmap)).
- Seed script (`npm run db:seed`) is idempotent and `--reset` only touches ContextOps collections.

### 6.8 Sample incident document
```json
{
  "id": "6761c0f2a8c1d2e3f4a5b6c7",
  "number": "INC-0007",
  "serviceId": "6761bf00a8c1d2e3f4a5b611",
  "title": "High error rate on checkout-api",
  "severity": "critical",
  "status": "acknowledged",
  "active": true,
  "startedAt": "2026-12-19T14:00:12.000Z",
  "escalationLevel": 0,
  "nextEscalationAt": null,
  "timeline": [
    { "type": "incident_opened", "at": "2026-12-19T14:00:12.000Z", "message": "Incident opened by alert (high)", "public": false },
    { "type": "severity_changed", "at": "2026-12-19T14:01:05.000Z", "message": "high -> critical", "public": false },
    { "type": "acknowledged", "at": "2026-12-19T14:03:40.000Z", "message": "Acknowledged", "public": false },
    { "type": "update", "at": "2026-12-19T14:06:00.000Z", "message": "Rolling back the payments-api release", "public": true }
  ],
  "suspectedChanges": [
    {
      "deploymentId": "6761bf99a8c1d2e3f4a5b6d0",
      "serviceId": "6761bf00a8c1d2e3f4a5b60f",
      "score": 0.4912,
      "reasons": ["Deployed 12 min before the first alert", "Direct dependency (1 hop upstream)", "Commit 3fa9c21 by dev@example.com"],
      "breakdown": { "minutesBefore": 12, "hops": 1, "timeScore": 0.8187, "graphScore": 0.6 }
    }
  ],
  "algorithmVersion": "corr-v1"
}
```
*(Illustrative document: ids and values are examples.)*

---

## 7. API overview
Interactive documentation: **`/api/v1/docs`** (Swagger UI) and **`/api/v1/openapi.json`**.

**Conventions:** base path `/api/v1`; success `{ "data": …, "meta"?: … }`; errors `{ "error": { "code", "message", "details?", "requestId" } }`; cursor pagination via `?limit` (default 20, max 100) and `cursor`; ids are strings (`id`); timestamps are ISO-8601 UTC.

| Area | Endpoints | Access |
|---|---|---|
| Ops | `GET /health`, `GET /ready`, `GET /docs` | public |
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | public / any |
| Users | `GET /users`, `PATCH /users/:id/role` | admin |
| Services | `GET /services`, `GET /services/:idOrSlug`, `GET /graph`, `GET /services/:id/timeline`, `GET /services/:id/impact` | viewer |
| Services (manage) | `POST /services`, `PATCH`/`DELETE /services/:id`, `POST /services/:id/rotate-secret`, `PUT /services/:id/escalation-policy` | admin |
| Webhooks | `POST /webhooks/:slug/deployments`, `POST /webhooks/:slug/alerts` | HMAC signature |
| Events | `GET /deployments`, `GET /alerts` (+ `/:id`) | viewer |
| Alerts | `POST /alerts/:id/resolve` | member |
| Incidents | `GET /incidents`, `GET /incidents/:idOrNumber` | viewer |
| Incident actions | `POST /incidents/:id/ack`, `/resolve`, `/updates`, `/suspects/recompute`; `PATCH /incidents/:id/assignee` | member |
| Insights | `GET /dashboard/summary` | viewer |
| Public | `GET /public/status`, `GET /ecosystem` | public |
| Demo (only if `DEMO_MODE=true`) | `POST /demo/scenarios/:name`, `POST /demo/reset` | member / admin |

### Webhook contract
**Headers:** `X-ContextOps-Timestamp` (unix seconds), `X-ContextOps-Signature: v1=<hex>`.
**Signature:** `HMAC-SHA256(secret, "<timestamp>.<raw request body>")`, hex-encoded.

```js
// Node example: signing a deployment event
const crypto = require('crypto');
const body = JSON.stringify({
  eventId: 'deploy-2026-12-19-001', env: 'production', version: '2.4.1',
  commitSha: '3fa9c21', author: 'dev@example.com', status: 'success',
  deployedAt: new Date().toISOString(),
});
const ts = Math.floor(Date.now() / 1000).toString();
const sig = crypto.createHmac('sha256', process.env.WEBHOOK_SECRET)
  .update(`${ts}.${body}`).digest('hex');
await fetch(`${API}/api/v1/webhooks/payments-api/deployments`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json',
             'X-ContextOps-Timestamp': ts, 'X-ContextOps-Signature': `v1=${sig}` },
  body,
});
```
| Payload | Required fields |
|---|---|
| Deployment | `eventId, env, version, commitSha, author, status, deployedAt` (+ optional `message`) |
| Alert | `eventId, title, severity, source, firedAt` (+ optional `message`, `labels`) |

**Responses:** `201` created, `200 {duplicate:true}` for a repeated `eventId`, `200 {deduplicated:true,count}` for a merged alert, `401 INVALID_SIGNATURE` / `REPLAY_REJECTED`, `400 VALIDATION_ERROR`, `413 PAYLOAD_TOO_LARGE`.

---

## 8. Validation and error handling
- **Everything validated with strict Zod schemas** (unknown fields rejected): body, query and params. Field-level errors come back in `error.details`.
- **One central error handler** converts `AppError`, Zod errors, malformed JSON and oversized bodies to the standard error shape; unexpected errors become `INTERNAL` without leaking stacks in production. Every error includes the `requestId`.

| Code | HTTP | Meaning |
|---|:-:|---|
| `VALIDATION_ERROR` / `INVALID_JSON` | 400 | Bad input |
| `UNAUTHENTICATED` / `INVALID_SIGNATURE` / `REPLAY_REJECTED` | 401 | Missing/invalid token, bad webhook signature, stale timestamp |
| `FORBIDDEN` | 403 | Role too low |
| `NOT_FOUND` | 404 | Unknown resource or route |
| `CONFLICT` / `CYCLE_DETECTED` / `INVALID_TRANSITION` | 409 | Duplicate, dependency cycle, illegal state change |
| `PAYLOAD_TOO_LARGE` | 413 | Body over limit |
| `RATE_LIMITED` | 429 | Too many requests |
| `INTERNAL` | 500 | Unexpected error |

The client normalizes these into a typed `ApiError`, shows field-level messages in forms, handles `401` by clearing the session, and refetches on `409 INVALID_TRANSITION`.

---

## 9. Testing and quality

### Strategy
| Level | What is covered |
|---|---|
| Unit (`server/src/lib`) | fingerprinting, HMAC, crypto round-trip and tamper detection, graph (cycles, diamonds, depth), correlation (ordering, exclusions, determinism, ties), state machine, health derivation |
| Integration (Supertest + in-memory MongoDB) | auth and full RBAC matrix, service CRUD and cycle rules, secret visibility, webhook failure modes, idempotency under concurrency, alert dedupe (20 parallel -> 1), incident creation races, transitions, escalation idempotency, public-status leak test, dashboard aggregations |
| End-to-end cascade | signed deploy -> alert burst -> exactly one incident -> correct top suspect -> escalation -> acknowledge -> resolve -> status page recovers |
| Client (Vitest + React Testing Library) | route guards, API error normalization, secret shown once, permission-aware actions, suspects rendering |
| Manual QA | 30+ case matrix in [`docs/QA.md`](docs/QA.md) (roles, failure modes, keyboard use, 375 px viewport) |

### Quality gates
`lint`, `typecheck`, tests and builds run on every push in GitHub Actions. Coverage thresholds: `server/src/lib` >= 95%, server overall >= 80%.

**Coverage gates enforced in CI:** `server/src/lib` >= 95% lines, server overall >= 80% lines.

<!-- METRICS:START -->
_Results appear here after running `npm run metrics:readme` (see `docs/README_FILL_IN.md`). Until then no numbers are claimed._
<!-- METRICS:END -->

CI history: [GitHub Actions runs](https://github.com/Aqib-jawed/ContextOps/actions).

### Bugs found and fixed during QA
See [`docs/QA.md`](docs/QA.md) ("Bugs found and fixed").

---

## 10. Getting started

### Prerequisites
Node.js 24+, npm 11+, Docker (for MongoDB), Git.

### Setup
```powershell
git clone https://github.com/Aqib-jawed/ContextOps.git
cd ContextOps
npm install

# environment files
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env

# generate secrets, then paste into server/.env
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # SECRETS_ENCRYPTION_KEY
```
*(macOS/Linux: use `cp` instead of `Copy-Item`.)*

### Run in development
```powershell
docker compose up -d mongo      # MongoDB
npm run db:seed                  # demo users, services, history (prints webhook secrets once)
npm run dev                      # API on :4000, client on :5173
```
Open http://localhost:5173. API docs: http://localhost:4000/api/v1/docs.

### Demo accounts
Created by `npm run db:seed` from the `SEED_*` variables in `server/.env.example` (these defaults are intentionally public and for demos only):

| Role | Email | Password |
|---|---|---|
| admin | `admin@contextops.dev` | `Demo@Admin2026` |
| member | `member@contextops.dev` | `Demo@Member2026` |
| viewer | `viewer@contextops.dev` | `Demo@Viewer2026` |

Change all three before using the app for anything other than a demo.

### Try the flow
1. Sign in as the demo admin/member.
2. Open **Demo Lab** and click **Full cascade**.
3. Open the new incident: one deduplicated alert, and the `payments-api` deploy ranked first with reasons.
4. Acknowledge, post a public update, resolve, then check `/status`.

### Send a real signed webhook
```powershell
# payload.json contains a valid deployment payload (see "Webhook contract")
npm run webhook:send -- --url http://localhost:4000 --slug payments-api --secret whsec_xxx --kind deployment --file payload.json
```
Try changing one character of the payload after signing to see `401 INVALID_SIGNATURE`.

### Run everything in Docker
```powershell
docker compose up --build       # web (nginx) + api + mongo
```
The web app is served on the port mapped in `docker-compose.yml`.

### Useful scripts
| Script | Purpose |
|---|---|
| `npm run dev` | API + client with hot reload |
| `npm test` | all tests (`npm run test -w server` / `-w client` for one side) |
| `npm run lint` / `typecheck` / `format` | quality checks |
| `npm run build` | production builds |
| `npm run db:seed` | seed demo data (`-- --reset` to rebuild) |
| `npm run user:create-admin` | create or promote an admin from `SEED_ADMIN_*` |
| `npm run webhook:send` | send a signed deployment/alert |
| `npm run smoke` | smoke test against a running deployment (`BASE_URL=...`) |

### Configuration
Full variable list and defaults: [`server/.env.example`](server/.env.example) and [`PROJECT.md`](PROJECT.md#12-non-functional). Key ones: `MONGODB_URI`, `JWT_SECRET`, `SECRETS_ENCRYPTION_KEY`, `CORS_ORIGINS`, `INCIDENT_MIN_SEVERITY`, `CORRELATION_LOOKBACK_MINUTES`, `CORRELATION_TAU_MINUTES`, `ESCALATION_TICK_SECONDS`, `DEMO_MODE`.

---

## 11. Deployment
Reference setup: **MongoDB Atlas** (database), **Render** (API container, health check `/api/v1/health`), **Vercel** (SPA with rewrite and security headers). Step-by-step instructions, environment variables and a smoke-test procedure: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). Free tiers may cold-start; open the API URL once before a demo to warm it.

---

## 12. Project structure
```
ContextOps/
├── AGENTS.md, PROJECT.md          # engineering contract and scope
├── docker-compose.yml
├── .github/workflows/ci.yml
├── docs/
│   ├── DECISIONS.md  SECURITY.md  PERFORMANCE.md  QA.md  KNOWN_LIMITATIONS.md
│   ├── DEPLOYMENT.md  CODE0_LOG.md  PHASE_PROMPTS.md  learn/
├── server/
│   ├── src/
│   │   ├── app.ts  server.ts  config/  middleware/
│   │   ├── modules/        # auth, users, services, deployments, alerts, incidents, status, ecosystem, demo
│   │   │   └── <name>/     #   routes · controller · service · model · schemas · tests
│   │   ├── lib/            # pure logic: fingerprint, hmac, crypto, graph, correlation, state machine, health
│   │   ├── jobs/           # escalation tick + scheduler
│   │   └── data/           # verified ecosystem content
│   ├── scripts/            # seed, create-admin, send-webhook, explain, smoke
│   ├── tests/              # helpers, end-to-end cascade test
│   └── openapi.yaml
└── client/
    └── src/                # app, api, features, components/ui, pages, hooks, lib, types
```

---

## 13. AI development experience

### Code0 (required tool)
I used the **Code0 VS Code extension** during development for [ADD: the parts of the work, e.g. understanding the codebase, planning, tracing flows, reviewing diffs]. The full, dated log with prompts, screenshots, what I verified and what I rejected is in [`docs/CODE0_LOG.md`](docs/CODE0_LOG.md).

<!--
Fill the table with 3-5 REAL tasks from docs/CODE0_LOG.md. Be specific. Include at least one thing Code0 got wrong or incomplete and how you caught it.
-->
| # | Task where I used Code0 | How it helped | What I independently verified | Outcome |
|---|---|---|---|---|
| 1 | [ADD] | [ADD] | [ADD] | [ADD commit/file] |
| 2 | [ADD] | [ADD] | [ADD] | [ADD] |
| 3 | [ADD] | [ADD] | [ADD] | [ADD] |
| 4 | [ADD, optional] | | | |
| 5 | [ADD, optional] | | | |

**Setup note:** [ADD any honest note, e.g. the Code0 agent credential error I hit, when I contacted Frigga, how it was resolved or worked around.]

### Other AI assistance (disclosure)
I also used **Antigravity** as a coding agent to implement the project phase by phase from a written specification (`PROJECT.md`, `AGENTS.md`, `docs/PHASE_PROMPTS.md`). [ADD or adjust to be accurate.]

### How I kept ownership of the code
- **Specification first:** the architecture, schemas, algorithms and API were designed before generation, and each phase required an approved plan before any code was written.
- **Verification, not trust:** every phase had to pass lint, typecheck and tests, and I ran the verification steps myself; the manual QA matrix was executed by me.
- **Understanding:** each phase produced a short note (`docs/learn/`) with the design reasoning and likely review questions, which I studied. I can explain every module, including the concurrency model in section 6.6.
- **Corrections I made to AI output:** [ADD 2-3 concrete examples, e.g. a wrong assumption, a missing edge case, a test I rewrote].

---

## 14. Known limitations
Documented honestly in [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md); the main ones:
- Notifications are **simulated** (timeline entry + log); there is no real email, SMS or paging.
- Correlation is a **heuristic**, not root-cause analysis, and considers `production` deployments only.
- Single-tenant; no SSO.
- The UI uses **polling**, not WebSockets/SSE.
- Webhook payloads use a **simplified generic schema**, not real GitHub or Datadog formats.
- JWT is stored in `localStorage` (XSS trade-off; cookie auth is awkward across separate origins).
- `resolved` incidents cannot be reopened; a new alert creates a new incident.
- The incident timeline is embedded; extremely long-running incidents would need compaction.
- Not load-tested; free-tier hosting has cold starts.
- Public demo credentials are, by design, public on the demo deployment.
- [ADD any limitation discovered during QA]

## 15. Roadmap
- Real notification channels (email/Slack) behind a notification service
- Adapters for real CI/monitoring payload formats (GitHub Actions, Datadog, Prometheus Alertmanager)
- Server-Sent Events for live incident updates
- Incident reopen, post-incident review notes, runbook links
- Queue-based ingestion and dedicated workers for burst traffic
- Retention policies and archival; time-series collections for high-volume events
- Tuning correlation from historical outcomes (feedback on suspects)
- Multi-tenant organizations and SSO

## 16. Documentation index
| Document | Contents |
|---|---|
| [`PROJECT.md`](PROJECT.md) | Scope, schemas, algorithms, API, schedule |
| [`AGENTS.md`](AGENTS.md) | Engineering rules and AI-agent contract |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Architecture decision records |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Controls mapped to code and tests |
| [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) | Index and query-plan analysis |
| [`docs/QA.md`](docs/QA.md) | Manual test matrix and bugs found/fixed |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deployment guide |
| [`docs/CODE0_LOG.md`](docs/CODE0_LOG.md) | Code0 usage log |
| [`docs/learn/`](docs/learn) | Per-module design notes |

## 17. License and author
Released under the **MIT License**.

**Author:** Aqib Jawed, B.Tech CSE (GITAM University, Visakhapatnam)
[GitHub](https://github.com/Aqib-jawed) · [LinkedIn](https://www.linkedin.com/in/aqibjawed) · ajawed.work@gmail.com

*ContextOps is an independent educational/assessment project. Product names referenced on the ecosystem page belong to their respective owners.*
