# 10 — Seed Data, Demo Lab, OpenAPI & Security Hardening

## What I built
Added idempotent database seeding (`seed.service.ts`, `scripts/seed.ts`), the `DEMO_MODE`-gated Demo Lab API (`/api/v1/demo/*`), OpenAPI 3.0.3 documentation (`server/openapi.yaml`) served via Swagger UI at `/api/v1/docs` and `/api/v1/openapi.json`, HTTP server timeouts (`server.ts`), a `scripts/explain.ts` benchmark recorded in `docs/PERFORMANCE.md`, `docs/SECURITY.md`, and tests covering idempotency, cascades, OpenAPI validity, and log redaction.

## Why this design
- Sharing `ingestDeployment()`, `ingestAlert()`, and `resolveIncident()` between real webhooks and Demo Lab ensures reviewers exercise the exact production dedupe, incident, and correlation logic.
- Unmounting `/api/v1/demo` completely when `DEMO_MODE=false` guarantees zero demo surface exists in non-demo deployments.
- Validating `openapi.yaml` in CI with `@apidevtools/swagger-parser` prevents broken `$ref`s or malformed specs from slipping through.

## How it works
1. `seedDatabase({ reset, config })` idempotently seeds 3 users (`admin`/`member`/`viewer`), 7 services matching `PROJECT.md` §14, 40 deployments over 7 days, and 3 resolved incidents (0 active).
2. Demo scenarios (`bad-deploy`, `alert-storm`, `full-cascade`, `resolve-all`, `reset`) are rate-limited to `20/min/user` and return `{ signed: false, note: 'Demo Lab bypasses HMAC; real ingestion is signed' }`.
3. `createDocsRouter()` parses `server/openapi.yaml`, serves raw JSON at `/api/v1/openapi.json`, and mounts Swagger UI at `/api/v1/docs` with route-scoped CSP headers.
4. `createLogger()` accepts an optional `destination` stream so tests directly prove `Authorization` and `X-ContextOps-Signature` headers are redacted.
5. `scripts/explain.ts` populates 5,000+ alerts/deployments and prints winning index plans for the 4 hottest queries.

## Failure modes handled
- `DEMO_MODE=false` → every `/api/v1/demo/*` request returns `404 NOT_FOUND`.
- Running `db:seed` twice → counts stay identical, existing webhook secrets are never overwritten, 0 active incidents.
- `member` attempting `POST /demo/reset` → `403 FORBIDDEN`.
- `alert-storm` count outside `1..100` → `400 VALIDATION_ERROR`.
- Slowloris/stalled HTTP connections → bounded by `requestTimeout`, `headersTimeout`, and `keepAliveTimeout`.

## 5 questions a reviewer might ask
1. **Does Demo Lab bypass security?** It bypasses HMAC signing deliberately so a browser user can run scenarios without holding webhook secrets; it still requires JWT + RBAC (`member`/`admin`), is rate-limited per user, and is completely disabled when `DEMO_MODE=false`.
2. **Why not return webhook secrets from `POST /demo/reset`?** Secrets are only shown once via CLI/admin creation or rotation, never broadcast over a shared demo reset endpoint.
3. **Why scope the Swagger UI CSP middleware only to `/docs`?** Allowing `'unsafe-inline'` scripts globally would weaken Helmet's protection across the entire API.
4. **How do you verify logs never leak tokens?** `logger.test.ts` captures raw JSON output from Pino into an in-memory `Writable` stream and asserts bearer tokens and HMAC signatures are replaced with `[REDACTED]`.
5. **What indexes back the hottest queries?** See `docs/PERFORMANCE.md` for measured `executionStats` across 5,000 documents.
