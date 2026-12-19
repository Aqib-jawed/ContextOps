# Architectural Decision Records (ADRs)

## ADR-001: Stack and npm workspaces monorepo
- **Context:** ContextOps is a solo-built MERN + TypeScript app that must stay simple, strictly typed, and easy to explain end-to-end in a live review.
- **Decision:** Use one repository with npm workspaces (`server`, `client`), Express 5 + Mongoose + Zod on the server, and Vite + React + Tailwind CSS on the client. No extra orchestrators (Turborepo/Nx) or external infrastructure (Redis/queues).
- **Consequences:** Single `npm install`, shared lint/format gates, and one CI pipeline. Cross-workspace imports are avoided by keeping `server` and `client` decoupled over HTTP JSON.

## ADR-002: CommonJS output for the server
- **Context:** Node 24 supports ESM, but combining ESM TypeScript with Express 5, Mongoose, `pino-http`, and Vitest/ts-node often causes extension and interop friction (`ERR_MODULE_NOT_FOUND`, CJS default-import quirks).
- **Decision:** Compile `server/` to CommonJS (`"module": "CommonJS"`, `"moduleResolution": "node"`) with `tsc` for production builds and `tsx` for local development watch mode.
- **Consequences:** Zero ESM import-extension churn and predictable runtime behavior with Express ecosystem packages. The client remains standard Vite ESM.

## ADR-003: Standard error envelope and canonical error codes
- **Context:** Clients, webhook callers, and automated tests need predictable error responses and traceable logs without leaking internal stack traces.
- **Decision:** Return every API error as `{ "error": { "code", "message", "details"?, "requestId" } }` using the 13 canonical codes in `AGENTS.md` §6 (`AppError` in `server/src/lib/errors.ts`), handled by one central `errorHandler` middleware. Unknown errors always return `500 INTERNAL` with a generic message.
- **Consequences:** Controllers never write try/catch boilerplate (Express 5 forwards async rejections natively). Every error response correlates directly to server logs via `X-Request-Id`.

## ADR-004: JWT in Authorization header, localStorage trade-off, per-request user load
- **Context:** The deployed client (Vercel) and API (Render) will run on different origins, where `SameSite` cookies add CORS/CSRF complexity for a small assessment app. Purely stateless JWTs also delay role revocations and account deletions until token expiry.
- **Decision:** Issue HS256 JWTs (`{ sub, role }`) sent via `Authorization: Bearer <token>` and stored in `localStorage` on the client (documented XSS trade-off). Verify the token on every protected request and immediately load the user from MongoDB (`.lean()`).
- **Consequences:** Simple cross-origin auth without cookie pitfalls, and role changes or user deletions take effect on the very next request. Trade-off: one extra indexed primary-key lookup per authenticated call and reliance on strict XSS hygiene (no raw HTML injection).

## ADR-005: Encrypt, do not hash, webhook secrets
- **Context:** Incoming webhooks are verified using `HMAC-SHA256(secret, timestamp + "." + rawBody)`. Unlike user passwords, the server must recover the original secret key to compute the expected HMAC.
- **Decision:** Store per-service webhook secrets (`whsec_<hex>`) encrypted with AES-256-GCM using a 32-byte `SECRETS_ENCRYPTION_KEY` from env and a fresh random 12-byte IV per encryption (`{ ciphertext, iv, tag }`), marked `select: false`, and shown in plaintext only once at creation or rotation.
- **Consequences:** Secrets are protected at rest against database dumps and authenticated against tampering via the GCM tag. Rotating `SECRETS_ENCRYPTION_KEY` later would require re-encrypting stored secrets (acceptable for single-key assessment scope).

## ADR-006: `dependsOn` edge direction semantics
- **Context:** Service graphs are confusing unless "upstream" and "downstream" have one consistent meaning across correlation, impact views, and UI edges.
- **Decision:** Store `dependsOn` as outgoing edges `from -> to` meaning "`from` depends on (calls) `to`". BFS over `dependsOn` finds upstream dependencies (used by incident correlation); reversing those edges finds downstream dependents (blast radius / impact view).
- **Consequences:** Matches how engineers naturally declare a service's dependencies (`web-app` depends on `api-gateway`), keeps graph algorithms in `src/lib/graph.ts` pure and tiny, and guarantees cycle-free DAGs via `detectCycle()` on every write.

## ADR-007: Raw body HMAC verification with timestamp replay window
- **Context:** Re-serializing `req.body` after `express.json()` can change whitespace or key order, breaking HMAC verification. Signed requests without timestamps can also be replayed indefinitely.
- **Decision:** Mount `/api/v1/webhooks` before the global JSON parser using `express.raw({ type: 'application/json', limit: '100kb' })`. Verify `HMAC-SHA256(secret, timestamp + "." + rawBody)` with `crypto.timingSafeEqual` on a single `v1=<hex>` signature, and enforce `WEBHOOK_TOLERANCE_SECONDS` (default 300 s). Check timestamp tolerance before slug lookup and return identical `401 INVALID_SIGNATURE` responses for unknown slugs, missing headers, and bad signatures.
- **Consequences:** Signatures match exact wire bytes, replays outside the window are rejected (`401 REPLAY_REJECTED`), and attackers cannot enumerate valid service slugs.

## ADR-008: Dedicated `webhookdeliveries` table for idempotency
- **Context:** Webhook senders retry on timeouts or network drops, so identical `eventId` deliveries can arrive sequentially or concurrently.
- **Decision:** Insert a `{ serviceId, kind, eventId, status: 'processing' }` row into `webhookdeliveries` (with a unique compound index and 7-day TTL) before side effects. Duplicate-key errors return `200 { data: { duplicate: true } }`; successes mark `done`; processing failures delete the marker so retries can succeed.
- **Consequences:** Idempotency works safely across concurrent requests and multiple server instances without Redis, and works uniformly for both deployments (Phase 4) and alerts (Phase 5).

## ADR-009: Alert fingerprint normalization and partial unique index
- **Context:** Real monitoring alerts often vary only in numeric readings (e.g., `512ms` vs `530ms`), request UUIDs, or label key order, which would flood responders with duplicate rows unless collapsed. Parallel bursts can also race during upsert.
- **Decision:** Compute `fingerprint = sha256(serviceId | normalizedTitle | source | sortedLabels)` after masking UUIDs/hex IDs as `<id>` and digit runs as `#`. Enforce a MongoDB **partial unique index** on `(serviceId, fingerprint)` where `status: 'open'`, perform an atomic aggregation-pipeline upsert (keeping `severity`/`severityRank` strictly monotonic), and retry once on `E11000`.
- **Consequences:** Noisy alerts collapse cleanly into one row with an accurate `count`, concurrent bursts never create duplicate open alerts, and resolving an alert frees the key so a future recurrence opens a fresh alert.

## ADR-010: `active` boolean flag with partial unique index for one active incident per service
- **Context:** During an outage, dozens of distinct alerts can arrive in parallel for the same service. Checking "does an open/acknowledged incident exist?" in application code before inserting suffers from a classic check-then-act race.
- **Decision:** Store a boolean `active` field (`true` for `open`/`acknowledged`, `false` for `resolved`) alongside a partial unique index on `(serviceId)` where `active: true`. Alert-driven incident creation catches `E11000`, re-fetches the winning active incident, and attaches the alert instead.
- **Consequences:** Exactly one active incident per service is guaranteed by MongoDB itself across concurrent requests and multiple server instances. Losing race attempts may leave small gaps in `INC-XXXX` counter numbers, which is harmless.

## ADR-011: Conditional atomic state transitions
- **Context:** Two responders (or a UI retry) can call `ack` and `resolve` at the same time on the same incident. Loading the document, validating in JS, and calling `save()` allows both requests to overwrite each other.
- **Decision:** Encode valid transitions in pure `src/lib/incident-state.ts`, and perform every DB transition as a single conditional `findOneAndUpdate` filtered by the allowed current `status` (e.g. `ack` requires `status: 'open'`; `resolve` requires `status in ['open', 'acknowledged']`). Missing documents return `404`; status mismatches return `409 INVALID_TRANSITION`.
- **Consequences:** Transitions are atomic and race-free with zero distributed locks. Double-ack returns `409`, and parallel `ack` + `resolve` always settles cleanly in `resolved` (`active: false`).

## ADR-012: Transparent heuristic for change-to-incident correlation (`corr-v1`)
- **Context:** On-call engineers need a fast, trustworthy shortlist of recent deploys likely linked to an incident, and the assessment requires an explainable algorithm rather than an opaque model or "AI" claim.
- **Decision:** Rank qualifying production deployments (`success` or `rolled_back`) within `CORRELATION_LOOKBACK_MINUTES` (360) and `maxDepth=2` upstream hops using `score = exp(-minutesBefore / tau) * graphScore` (`tau=60`, `graphScore={0: 1.0, 1: 0.6, 2: 0.3}`), returning the top 3 with human-readable reasons and numeric breakdown.
- **Consequences:** Pure, deterministic, zero-latency, and easy to explain line by line. Trade-off: it is a correlation heuristic, not causal root-cause analysis—it cannot detect config/infra changes, database migrations without a deploy event, or slow-burning bugs older than the lookback window.

## ADR-013: Plain `setInterval` + conditional atomic updates for escalation
- **Context:** Unacknowledged incidents must escalate on a schedule without introducing Redis, job queues, or cron libraries (`AGENTS.md` §3), while staying safe if multiple API instances run simultaneously.
- **Decision:** Use a single unref'd `setInterval` (`ESCALATION_TICK_SECONDS`, default 30 s) guarded by an in-process overlap flag (`running`), calling `runEscalationTick(now)`. Each escalation performs a conditional `findOneAndUpdate` requiring `active: true`, `status: 'open'`, and `escalationLevel == currentLevel`.
- **Consequences:** Zero extra infrastructure and trivially testable with injected `now: Date`. Even across multiple replicas running the tick simultaneously, MongoDB ensures each escalation level fires at most once. Trade-off: precision is bounded by the tick interval (up to 30 s) and notifications are simulated log/timeline entries.

## ADR-014: Public status page uses generated titles and strict allow-listing
- **Context:** Internal incident titles and timeline notes frequently contain stack traces, database names, responder names, or private operational details that must never appear on an unauthenticated status page.
- **Decision:** `GET /api/v1/public/status` includes only `isPublic: true` services, replaces internal incident titles with generated strings (`"<Service>: degraded performance"` / `"<Service>: major outage"`), and returns only timeline entries where `public === true` mapped to `{ at, message }`. Cached for 30 s (`Cache-Control: public, max-age=30`).
- **Consequences:** Accidental data leaks are structurally impossible; a dedicated leak test verifies internal titles, IDs, emails, private updates, and non-public services are absent.

## ADR-015: Bounded per-source fetch approximation for unified service timeline
- **Context:** A service timeline merges three separate collections (deployments, alerts, embedded incident timeline entries) without introducing a denormalized event-store collection.
- **Decision:** Fetch up to `limit + 1` newest items from each source constrained by `at <= cursor.at`, flatten and filter exact `(at, refId)` cursor ties, sort newest first, and slice `limit`.
- **Consequences:** Fast, indexed, and simple with deterministic pagination across tied timestamps. Trade-off: if one incident contains more than `limit` embedded timeline entries, older entries from that same incident beyond the fetch window could be clipped when paginating deeply—acceptable for typical service histories.

## ADR-016: Demo Lab deliberately bypasses HMAC, gated by `DEMO_MODE`
- **Context:** Reviewers evaluating the live demo should be able to trigger a full deploy → alert storm → correlation cascade in one click without managing `whsec_` keys in the browser.
- **Decision:** Expose `/api/v1/demo/*` only when `DEMO_MODE=true` (otherwise unmounted → `404`), protect scenarios with `member`/`admin` RBAC and a `20/min/user` rate limit, reuse the real `ingestDeployment`/`ingestAlert`/`resolveIncident` services, and label every response with `{ signed: false, note: "Demo Lab bypasses HMAC; real ingestion is signed" }`.
- **Consequences:** Smooth one-click reviewer experience while keeping real webhook ingestion strictly HMAC-signed. Never enable `DEMO_MODE` on a sensitive production deployment.

## ADR-017: `localStorage` JWT storage trade-off and mitigations
- **Context:** Deployed frontend (Vercel) and API (Render) sit on different origins, where `SameSite` HttpOnly cookies complicate CORS and CSRF handling for a solo project.
- **Decision:** Store the HS256 access token in `localStorage` (wrapped in safe `try/catch` helpers) and send it via `Authorization: Bearer <token>`. Mitigate XSS exposure by avoiding `dangerouslySetInnerHTML`, keeping token lifetime short (`1h`), using Helmet CSP on the API, and loading/validating the user from MongoDB on every request.
- **Consequences:** Simple, reliable cross-origin auth and easy testing. Acknowledged trade-off: an XSS vulnerability could read the token until expiry; documented in `docs/KNOWN_LIMITATIONS.md`.
