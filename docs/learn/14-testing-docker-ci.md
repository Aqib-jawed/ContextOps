# 14 — Testing Completeness, Coverage, Docker, CI, QA

## What I built
- v8 coverage reporting (`@vitest/coverage-v8`) in `server/vitest.config.mts` with hard gates: `src/lib/**/*.ts >= 95%` lines/functions/statements and server overall `>= 80%` lines.
- End-to-end signed-webhook cascade test at `server/tests/e2e/cascade.test.ts` exercising real HTTP flows from service creation through signed deploy, 25-alert burst dedupe, correlation ranking, escalation tick, ack stop, public status privacy, resolution, and dashboard MTTR.
- Multi-stage `server/Dockerfile` (non-root `node` user, production deps only, compiled seed script, `openapi.yaml` copied, `/api/v1/health` healthcheck) and `client/Dockerfile` + `client/nginx.conf` (SPA fallback, `/api/` reverse proxy, gzip, security headers + CSP, immutable asset cache).
- Full-stack `docker-compose.yml` (`mongo`, `api`, `web`) with healthchecks, `depends_on` conditions, and root `.env.example`.
- Expanded `.github/workflows/ci.yml` into 4 jobs (`lint-typecheck`, `server-test` with coverage artifact, `client-test-build`, `docker-build`), plus CI badge in `README.md` (marked not run until pushed).
- `docs/QA.md` with 36 manual test cases (Actual/Pass left empty) and updated `docs/SECURITY.md` with `npm audit --omit=dev`, secret grep, and `.env` ignore verification.

## Why this design
- A dedicated `tsconfig.seed.json` compiles `scripts/seed.ts` into `dist-scripts/` so the production container can run `npm run db:seed:prod` without installing `tsx` or dev dependencies.
- Nginx proxies `/api/` to `http://api:4000/api/` so the built SPA uses same-origin `/api/v1` requests and a tight `connect-src 'self'` CSP with no hard-coded hosts.
- Security headers are repeated inside nginx `location` blocks that set `Cache-Control`, because nginx drops inherited server-level `add_header` rules whenever a location defines its own.
- Splitting CI into independent jobs gives faster feedback, uploads coverage artifacts on every run, and validates Dockerfiles without pushing images.

## How it works
1. `cascade.test.ts` signs raw JSON payloads with `signPayload()` and posts to `/api/v1/webhooks/:slug/*`, bypassing Demo Lab entirely to prove real production ingestion.
2. `npm run test:coverage` executes all 22 server test files with v8 instrumentation and fails the run if any threshold drops below target.
3. `server/Dockerfile` uses `deps` → `build` → `prod-deps` → `runtime` stages so build tools and dev dependencies never land in the final image.
4. `docker-compose.yml` waits for `mongo` healthy before starting `api`, and waits for `api` (`/api/v1/ready`) healthy before starting `web`.
5. `docs/QA.md` tracks manual checks that automated tests cannot replace (visual 375px layout, keyboard tab order, live CLI webhook failures).

## Failure modes handled
- `client/Dockerfile` needed `!docs/CODE0_LOG.md` in `.dockerignore` so the `/code0` raw Markdown import succeeds in clean Docker builds.
- `server/Dockerfile` copies `server/openapi.yaml` so `/api/v1/docs` and `/api/v1/openapi.json` do not throw `ENOENT` in production.
- `jwt.test.ts` and `pagination.test.ts` close edge-case gaps (malformed claims, invalid role strings, tampered base64url cursors).
- All `.env` files are gitignored; `npm audit --omit=dev` found 0 vulnerabilities.

## 5 questions a reviewer might ask
1. **Why compile `scripts/seed.ts` separately instead of running `tsx` in Docker?** `tsx` is a devDependency; keeping the runtime image production-only shrinks image size and attack surface while keeping `dist/server.js` layout unchanged.
2. **Why does nginx CSP include `'unsafe-inline'` for `style-src`?** `@xyflow/react` applies inline `style` coordinates to positioned graph nodes; `script-src` remains strictly `'self'`.
3. **Why run `npm test` 3 times in a row?** To surface non-deterministic timing or concurrency flakes (Mongo races, rate limit state, parallel workers) before submission.
4. **Why are `Actual` and `Pass/Fail` blank in `docs/QA.md`?** Manual QA cases must be verified by a human in a real browser/CLI session; leaving them blank keeps the record honest.
5. **Has the CI workflow run yet?** No — it runs on GitHub Actions after the branch is pushed.
