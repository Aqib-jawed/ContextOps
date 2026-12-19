# PROJECT.md: ContextOps

> **Unofficial candidate project.** Built for the Frigga Cloud Software Developer Intern practical challenge. Not affiliated with, endorsed by, or built by Frigga Cloud.

## 1. Summary
When production breaks, engineers jump between the repo, the deploy tool, monitoring alerts and the on-call tool to answer one question: **"what changed?"** ContextOps connects those signals around a **service** so every incident automatically shows the deploys most likely to have caused it, with human-readable reasons. It mirrors the "connected engineering context" idea that Frigga describes for its products, as a small system the author fully owns.

Two parts of one MERN + TypeScript app:
- **A. Ecosystem portal (public):** groups Frigga's offerings by lifecycle stage and maps each to the ContextOps capability that demonstrates the idea. Includes a public status page.
- **B. Console (authenticated):** service catalog + dependency graph, signed webhook ingestion (deploys, alerts), alert dedupe, incident lifecycle with escalation, and the **change -> incident correlation** engine.

## 2. Assessment mapping
| Requirement (from Frigga's email) | Where it is satisfied |
|---|---|
| MongoDB, Express, React, Node | Whole stack (TypeScript) |
| Practical problem, core features, workflows | Sections 1, 5 |
| Validation and error handling | Zod on every route, central error handler, typed error codes (AGENTS.md section 6) |
| Structured, maintainable architecture | Layered modules, pure `lib/` (AGENTS.md sections 5-6) |
| Test major workflows, validate APIs and DB ops | Section 12; unit + integration + e2e cascade test |
| Known limitations documented | `docs/KNOWN_LIMITATIONS.md` (section 15) |
| Use Code0, document 3-5 activities | `docs/CODE0_LOG.md`, "Code0 slot" in phases 1, 4, 7, 10, 14 |
| Public repo + README (name, features, tech, architecture, setup, run, screenshots, AI experience) | Phase 15 |
| Independent understanding | `docs/learn/NN-*.md` per phase, `docs/DECISIONS.md` |

| Rubric weight | Addressed by |
|---|---|
| Technical skills 25% | HMAC webhooks, idempotency, atomic upserts, graph algorithms, partial unique indexes |
| Code quality 20% | Strict TS, layering, lint/format gates, coverage thresholds |
| Problem-solving 15% | Correlation engine, dedupe fingerprinting, escalation state machine |
| AI tool usage 15% | Code0 log + honest per-phase AI notes |
| Functionality and testing 10% | e2e cascade test, QA doc, live demo |
| Repo and docs 10% | README, ADRs, OpenAPI, diagrams |
| Independent understanding 5% | Learn notes, small explainable algorithms |

## 3. Scope
**MUST:** auth + RBAC; service catalog with dependency graph (cycle-safe); signed deploy + alert webhooks with replay protection and idempotency; alert dedupe; incident lifecycle; correlation engine; dashboard; console UI; public status page; ecosystem portal; seed + Demo Lab; tests; Docker; CI; README; live deployment.
**SHOULD:** escalation job; OpenAPI docs; graph view; `/code0` page; coverage thresholds.
**COULD (only if ahead of schedule):** SSE live updates, LLM incident summary (optional, never core), CSV export.
**Non-goals:** real paging/email/SMS, multi-tenancy, SSO, real GitHub/Datadog payload formats, mobile app.

## 4. Roles
| Capability | viewer | member | admin |
|---|:-:|:-:|:-:|
| Read services, deployments, alerts, incidents, graph, dashboard | yes | yes | yes |
| Ack / resolve incidents, post updates, assign, recompute suspects, resolve alerts | no | yes | yes |
| Run non-destructive Demo Lab scenarios | no | yes | yes |
| Create/edit/delete services, rotate secrets, edit escalation policy | no | no | yes |
| Manage user roles, demo reset | no | no | yes |
Self-registration creates `viewer`. Role hierarchy: viewer < member < admin.

## 5. Core workflows
1. **Onboard a service (admin):** create service -> receive webhook secret ONCE -> configure CI to POST signed deploy events.
2. **Ship a change:** CI sends a signed deploy event -> stored once (idempotent) -> appears in service timeline.
3. **Something breaks:** monitoring sends signed alerts -> duplicates collapse into one alert with a count -> if severity >= threshold, an incident opens (one active incident per service) -> suspects are ranked.
4. **Respond (member):** acknowledge (stops escalation) -> post updates (optionally public) -> resolve.
5. **Communicate:** public status page shows service status and public updates only.
6. **Evaluate (reviewer):** Demo Lab runs a full cascade in seconds.

## 6. Data model (MongoDB / Mongoose)
All collections have `createdAt`/`updatedAt` (timestamps). `ObjectId` refs shown as `->`.

**users**: `name`, `email` (unique, lowercase), `passwordHash` (select:false), `role` enum viewer|member|admin (default viewer), `lastLoginAt`.

**services**: `name` (unique), `slug` (unique, kebab, immutable), `description`, `repoUrl` (https), `owner`, `tier` 1|2|3, `isPublic` bool, `dependsOn: [->services]` ("I call these"), `webhookSecret {ciphertext, iv, tag}` (select:false), `secretRotatedAt`, `escalationPolicy.steps: [{afterMinutes, notifyRole}]` (default `[{5,member},{15,admin}]`).

**deployments**: `serviceId->`, `eventId`, `env` (production|staging|development), `version`, `commitSha` (7-40 hex), `author`, `message?`, `status` (success|failed|rolled_back), `deployedAt`, `receivedAt`.
Indexes: unique `(serviceId, eventId)`; `(serviceId, deployedAt -1)`; `(deployedAt -1)`.

**alerts**: `serviceId->`, `fingerprint`, `title`, `message?`, `source`, `labels` (object of strings), `severity` (low|medium|high|critical), `severityRank` (1-4), `count`, `firstSeenAt`, `lastSeenAt`, `status` (open|resolved), `resolvedAt?`, `incidentId?->`.
Indexes: **partial unique** `(serviceId, fingerprint)` where `status:'open'`; `(serviceId, lastSeenAt -1)`; `(incidentId)`.

**incidents**: `number` (int, from counters) shown as `INC-0001`, `serviceId->`, `title`, `severity`, `status` (open|acknowledged|resolved), `active` bool, `assigneeId?->`, `startedAt`, `acknowledgedAt?`, `resolvedAt?`, `escalationLevel` (int, default 0), `nextEscalationAt?`, `timeline: [{type, at, actorId?, message, public, meta}]`, `suspectedChanges: [{deploymentId, serviceId, score, reasons[], breakdown}]`, `suspectsComputedAt`, `algorithmVersion`.
Timeline types: `incident_opened | alert_attached | severity_changed | acknowledged | assigned | escalated | update | suspects_updated | resolved`.
Indexes: **partial unique** `(serviceId)` where `active:true` (guarantees one active incident per service, race-safe); `(status, startedAt -1)`; unique `(number)`.

**webhookdeliveries**: `serviceId->`, `kind` (deployment|alert), `eventId`, `status` (processing|done), `createdAt`. Unique `(serviceId, kind, eventId)`; TTL 7 days on `createdAt`.

**counters**: `_id` (e.g. `incident`), `seq`.

## 7. Algorithms
### 7.1 Webhook signature
Headers: `X-ContextOps-Timestamp` (unix seconds), `X-ContextOps-Signature: v1=<hex>`. Signature = `HMAC-SHA256(secret, timestamp + "." + rawBody)`. Reject if timestamp skew > `WEBHOOK_TOLERANCE_SECONDS` (default 300) -> `REPLAY_REJECTED`. Compare with `crypto.timingSafeEqual` (check lengths first). Unknown slug and bad signature both return `INVALID_SIGNATURE` (no slug enumeration).

### 7.2 Idempotency
Each payload has an `eventId`. Insert into `webhookdeliveries` (`processing`) first; duplicate-key error => respond `200 { data: { duplicate: true } }` without reprocessing. On processing failure delete the delivery record so a retry can succeed.

### 7.3 Alert fingerprint and dedupe
`normalizedTitle` = lowercase, trim, collapse whitespace, replace digit runs with `#`, replace UUID/hex-ids with `<id>`. `fingerprint = sha256(serviceId | normalizedTitle | source | sortedLabels)`.
Upsert atomically: `findOneAndUpdate({serviceId, fingerprint, status:'open'}, {$inc:{count:1}, $max:{severityRank}, $set:{lastSeenAt, severity, message}, $setOnInsert:{...}}, {upsert:true})`; on `E11000` (race) retry once.

### 7.4 Incident rules
- Severity ranks: low=1, medium=2, high=3, critical=4. `INCIDENT_MIN_SEVERITY` default `high`.
- Alert arrives: if the service has an active incident -> attach (any severity); else if `severityRank >= min` -> create incident (on `E11000` race, re-fetch the active one and attach); else store alert only.
- Transitions: `open -> acknowledged -> resolved`, `open -> resolved`. `resolved` is terminal (no reopen; documented limitation). Use conditional atomic updates (`findOneAndUpdate` with status filter) to avoid races. Invalid -> `INVALID_TRANSITION`.
- Resolving an incident sets `active:false` and resolves its open alerts.

### 7.5 Correlation (the highlight; pure function, version `corr-v1`)
Inputs: incident `{serviceId, startedAt}`, `dependsOn` adjacency, candidate deployments, params `{lookbackMinutes=360, tauMinutes=60, maxDepth=2, topN=3}`.
1. **Upstream distances** by BFS over `dependsOn` from the incident service: distance 0 = same service, 1 = direct dependency, 2 = dependency of a dependency (cycle-safe via visited set).
2. **Candidates:** deployments on those services with `env=production`, `status in (success, rolled_back)`, and `startedAt - lookback <= deployedAt <= startedAt`.
3. **Score** = `timeScore * graphScore`; `timeScore = exp(-minutesBefore / tau)`; `graphScore = {0:1.0, 1:0.6, 2:0.3}`.
4. **Sort** by score desc, then `deployedAt` desc, then id; take `topN`.
5. **Reasons**, e.g. `"Deployed 12 min before the first alert"`, `"Same service as the incident"` or `"Direct dependency (1 hop upstream)"`, `"Commit abc1234 by <author>"`.
It is a transparent heuristic, not root-cause analysis. Do not call it AI.

### 7.6 Health
`down` if the service has an active incident with severity `critical`; `degraded` if it has any other active incident; else `healthy`.

### 7.7 Escalation
On incident creation: `escalationLevel=0`, `nextEscalationAt = startedAt + steps[0].afterMinutes`. Tick (every `ESCALATION_TICK_SECONDS`): find `{active:true, status:'open', nextEscalationAt <= now}`; for each, conditional update (`escalationLevel == current`) bumps the level, appends a `escalated` timeline entry (notifies role, simulated) and schedules the next step or `null` when the policy is exhausted. Ack or resolve clears `nextEscalationAt`. Safe across multiple instances because the conditional update is atomic.

## 8. API (base `/api/v1`)
| Method + path | Auth | Phase |
|---|---|:-:|
| GET `/health`, `/ready` | public | 1 |
| POST `/auth/register`, `/auth/login`; GET `/auth/me` | public / any | 2 |
| GET `/users`; PATCH `/users/:id/role` | admin | 2 |
| GET `/services`, `/services/:idOrSlug` | viewer | 3, 9 |
| POST `/services`; PATCH/DELETE `/services/:id`; POST `/services/:id/rotate-secret` | admin | 3 |
| GET `/graph` | viewer | 3 |
| POST `/webhooks/:slug/deployments` | signature | 4 |
| GET `/deployments`, `/deployments/:id` | viewer | 4 |
| POST `/webhooks/:slug/alerts` | signature | 5 |
| GET `/alerts`, `/alerts/:id`; POST `/alerts/:id/resolve` | viewer / member | 5 |
| GET `/incidents`, `/incidents/:idOrNumber` | viewer | 6 |
| POST `/incidents/:id/ack`, `/resolve`, `/updates`; PATCH `/incidents/:id/assignee` | member | 6 |
| POST `/incidents/:id/suspects/recompute` | member | 7 |
| PUT `/services/:id/escalation-policy` | admin | 8 |
| GET `/services/:id/timeline`, `/services/:id/impact`; GET `/dashboard/summary` | viewer | 9 |
| GET `/public/status`, `/ecosystem` | public | 9 |
| POST `/demo/scenarios/:name` (member); POST `/demo/reset` (admin); only when `DEMO_MODE=true`, else 404 | | 10 |
| GET `/docs`, `/openapi.json` | public | 10 |

**Webhook payloads (Zod strict):**
- Deployment: `{eventId, env, version, commitSha, author, message?, status, deployedAt}`
- Alert: `{eventId, title, severity, source, message?, labels?, firedAt}`
Responses: new -> `201`; duplicate eventId -> `200 {duplicate:true}`; deduped alert -> `200` with `deduplicated:true,count`.

## 9. Public status privacy
`GET /public/status` returns only services with `isPublic:true`. Incident titles shown are generated (`"<Service>: degraded performance"` / `"<Service>: major outage"`), never the internal title. Only timeline entries with `public:true` are included. No user ids, emails, assignees, secrets or internal timeline entries.

## 10. Frontend
Routes: public `/` (ecosystem portal), `/status`, `/login`, `/register`, `/code0`; app `/app` (dashboard), `/app/services`, `/app/services/:slug`, `/app/incidents`, `/app/incidents/:number`, `/app/graph`, `/app/demo`, `/app/users` (admin).
UX requirements: dark theme, responsive down to 375 px, loading/empty/error states everywhere, permission-aware buttons (hidden or disabled with tooltip), keyboard accessible, `aria-live` toasts, polling (10 s on incidents/dashboard, 30 s on status).

## 11. Ecosystem portal content
### 11.1 Lifecycle stages
Understand -> Plan -> Build -> Deploy -> Operate -> Respond.
### 11.2 Verified content ONLY (do not add claims)
- **CodeZero (Code0):** AI workspace inside VS Code that gives coding agents multi-repository context (code graph, feature mapping, plan-first execution). Official: https://www.frigga.cloud/codezero. Stages: Understand, Plan, Build. ContextOps equivalent: dependency graph + impact view.
- **Vörr AI:** gives AI assistants live engineering context from cloud, repositories, deployments and observability. Official: https://www.frigga.cloud/. Stage: cross-cutting context. ContextOps equivalent: correlated timeline linking deploys to incidents.
- **Shankh:** incident management and alerting (dedupe, routing, escalation, on-call, dashboards, status pages). Official: https://www.frigga.cloud/. Stages: Operate, Respond. ContextOps equivalent: alert pipeline, incidents, escalation, public status.
- **Managed DevOps (service, not a product):** embedded cloud architects/SREs for startups. Official: https://www.frigga.cloud/about.
- **Other names listed by Frigga (Juno, Drasil, Dvarpala, Runes, Brokk):** descriptions NOT verified. Show name + link to the official site only, under "More from Frigga", with `verified:false`. The developer will update these after reading each product page.

## 12. Non-functional
**Env vars (server):** `NODE_ENV, PORT, MONGODB_URI, JWT_SECRET (>=32 chars), JWT_EXPIRES_IN (default 1h), BCRYPT_ROUNDS (12; 4 in tests), SECRETS_ENCRYPTION_KEY (32 bytes base64), CORS_ORIGINS (comma list), TRUST_PROXY, WEBHOOK_TOLERANCE_SECONDS, INCIDENT_MIN_SEVERITY, CORRELATION_LOOKBACK_MINUTES, CORRELATION_TAU_MINUTES, ESCALATION_TICK_SECONDS, SCHEDULER_ENABLED, DEMO_MODE, RATE_LIMIT_ENABLED, LOG_LEVEL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD`. **Client:** `VITE_API_URL, VITE_DEMO_MODE`.
**Observability:** pino JSON logs with request id; `/health` (liveness), `/ready` (Mongo).
**Rate limits:** global 300/min/IP; auth 10/15 min/IP; webhooks 120/min/IP; demo 20/min/user.
**Token storage trade-off:** JWT in `Authorization` header, stored in `localStorage` (documented XSS trade-off; cookie auth is awkward across Vercel + Render origins).

## 13. Testing strategy (minimum cases)
- **lib unit:** fingerprint (digits/uuid/label-order/case), HMAC (valid, tampered, wrong length), crypto round-trip + tamper, graph (cycle, diamond, depth, self-dep), correlation (see phase 7), state machine, health derivation.
- **Integration:** auth + RBAC matrix; service CRUD + cycle + delete rules + secret visibility; webhooks (bad sig, stale ts, replay, 5 concurrent duplicates => 1 record, payload validation, 413); alert dedupe (20 parallel => 1 alert, count 20); incident create/attach/race; transitions; escalation tick idempotency; public status leak test; dashboard MTTR.
- **e2e cascade (phase 14):** signed deploy -> alert burst -> exactly one incident -> suspect #1 is the upstream deploy -> escalation tick -> ack -> resolve -> status page recovers.
- **Client:** auth guard, API error normalization, secret-shown-once dialog, permission-aware incident actions, suspects rendering.
- Coverage targets: `server/src/lib` >= 95%, server overall >= 80%.

## 14. Seed data (phase 10)
Users: admin / member / viewer demo accounts. Services (`dependsOn` in brackets): `web-app` [api-gateway]; `api-gateway` [auth-service, checkout-api]; `auth-service` []; `checkout-api` [payments-api, inventory-api]; `payments-api` [notification-worker]; `inventory-api` []; `notification-worker` []. Historical deploys over 7 days; 3 resolved incidents with timelines (for MTTR); all services public except `auth-service`. No active incident after seeding; Demo Lab creates one.

## 15. Planned limitations (write these in `docs/KNOWN_LIMITATIONS.md`)
Simulated notifications only; correlation is a heuristic; single-tenant; polling not websockets; simplified webhook schema (not real GitHub/Datadog formats); `localStorage` JWT; no incident reopen; free-tier hosting cold starts; demo credentials are public on the demo deployment.

## 16. Phase map and 24-hour schedule
| # | Phase | Priority | Budget |
|--:|---|:-:|:-:|
| 1 | Foundation, tooling, CI | MUST | 1h30 |
| 2 | Auth, users, RBAC | MUST | 1h15 |
| 3 | Service catalog + dependency graph | MUST | 1h15 |
| 4 | Webhook security + deployments | MUST | 1h15 |
| 5 | Alert ingestion + dedupe | MUST | 1h00 |
| 6 | Incident engine | MUST | 1h15 |
| 7 | Correlation engine | MUST | 1h15 |
| 8 | Escalation scheduler | SHOULD | 1h00 |
| 9 | Read models: health, timeline, impact, dashboard, public status, ecosystem | MUST | 1h00 |
| 10 | Seed, Demo Lab API, OpenAPI, hardening | MUST | 1h15 |
| 11 | Client foundation | MUST | 1h15 |
| 12 | Console pages | MUST | 1h45 |
| 13 | Portal, status page, graph, Demo Lab UI | MUST (graph SHOULD) | 1h30 |
| 14 | Testing, QA, Docker, CI | MUST | 1h30 |
| 15 | Docs, deployment, submission | MUST | 1h30 |
Total about 19.5 h of work + about 4.5 h buffer for review, meals, sleep and surprises. Do not skip sleep: tired review is how bugs and unexplained code slip in.
**Cut line (if behind at hour 12):** minimize phase 8 (policy fields + one tick test), skip graph polish and `/code0` page, keep client tests to the 5 listed. **Never cut:** webhook/dedupe/correlation tests, README, Code0 log, deployment.

## 17. Final submission checklist
- [ ] Public GitHub repo, CI badge green, no secrets in history
- [ ] README has every section Frigga requested (name, description, features, tech, architecture, setup, run, screenshots/demo, AI development experience with 3-5 Code0 tasks)
- [ ] Live demo URL + demo credentials + short demo video link
- [ ] `docs/CODE0_LOG.md` has 3-5 honest entries (what it did, what you verified)
- [ ] `docs/KNOWN_LIMITATIONS.md`, `docs/DECISIONS.md`, `docs/SECURITY.md`, `docs/QA.md` complete
- [ ] You can explain every file (read all `docs/learn/*.md` once)
- [ ] Submission email sent to the address confirmed with Frigga
