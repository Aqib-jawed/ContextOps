# AGENTS.md: ContextOps

You are the coding agent for **ContextOps**, a production-grade MERN + TypeScript app built by ONE developer (Aqib) for a hiring assessment. He must be able to explain every line in a live review, so **explainability beats cleverness**. `PROJECT.md` is the source of truth for scope, schemas, algorithms and APIs. `docs/PHASE_PROMPTS.md` holds the phase prompts; you will be given one phase at a time.

## 1. Prime directives
1. Work on exactly ONE phase at a time. Do not start the next phase, add unrequested features, or refactor unrelated code.
2. Small, boring, readable code. No premature abstraction, no clever one-liners, no unexplained magic.
3. If a prompt conflicts with `PROJECT.md` or this file, STOP and ask. Do not silently pick one.
4. Never claim you ran something you did not run. Paste real command output in your report.
5. Never fabricate facts about Frigga Cloud or its products. Only use the verified content in `PROJECT.md` section 11.2.
6. Never commit secrets. Never push. Never run destructive commands outside the repo (no `rm -rf`, no `git push --force`, no `git reset --hard` without asking).

## 2. Environment
- OS: Windows. Shell: **PowerShell**. Do NOT use bash-only syntax (`mkdir a b c`, `export VAR=`, `&&` chains, `rm`, `cp`). Use `mkdir a, b, c`, separate commands, or cross-platform npm scripts (`cross-env` if env vars are needed in scripts).
- Node 24, npm 11, npm workspaces (`server`, `client`). MongoDB via Docker Compose for dev; `mongodb-memory-server` for tests.

## 3. Fixed technical decisions (do not change without asking)
- **Server:** Node + Express 5 + TypeScript (strict, CommonJS output) + Mongoose + Zod + JWT (HS256, `jsonwebtoken`) + `bcryptjs` + pino/pino-http + helmet + cors + express-rate-limit. Tests: Vitest + Supertest + mongodb-memory-server.
- **Client:** Vite + React + TypeScript + React Router + TanStack Query + Tailwind CSS + `@xyflow/react`. Tests: Vitest + React Testing Library + jsdom.
- **No** Redis, queues, microservices, GraphQL, ORMs other than Mongoose, UI kits, or state libraries beyond TanStack Query + React context.
- Do NOT add `express-mongo-sanitize` (it can break on Express 5). Use strict Zod schemas and Mongoose `sanitizeFilter: true`.
- Scheduler is a plain `setInterval` with an overlap guard. No cron libraries.

## 4. Dependency policy
Allowed without asking, nothing else: express, mongoose, zod, jsonwebtoken, bcryptjs, helmet, cors, express-rate-limit, pino, pino-http, pino-pretty (dev), dotenv, swagger-ui-express, yaml, typescript, tsx, vitest, @vitest/coverage-v8, supertest, mongodb-memory-server, @apidevtools/swagger-parser (dev), eslint, typescript-eslint, prettier, concurrently, cross-env, @types/*; client: react, react-dom, react-router-dom, @tanstack/react-query, @xyflow/react, tailwindcss, @tailwindcss/vite, react-markdown, clsx, vite, @vitejs/plugin-react, jsdom, @testing-library/react, @testing-library/user-event, @testing-library/jest-dom.
Install with `npm install <pkg>` (let npm resolve versions). Ask before adding anything else, and say why.

## 5. Repo layout
```
/AGENTS.md  /PROJECT.md  /README.md  /docker-compose.yml  /.github/workflows/ci.yml
/docs/   PHASE_PROMPTS.md  DECISIONS.md  SECURITY.md  KNOWN_LIMITATIONS.md  QA.md  CODE0_LOG.md  learn/NN-*.md
/server/ src/{app.ts,server.ts,config/,middleware/,modules/<name>/,lib/,jobs/,data/}  scripts/  tests/  openapi.yaml
/client/ src/{main.tsx,app/,api/,features/,components/,pages/,hooks/,lib/,types/}
```
Server module pattern: `src/modules/<name>/{<name>.routes.ts, <name>.controller.ts, <name>.service.ts, <name>.model.ts, <name>.schemas.ts, <name>.test.ts}`.
Dependency direction: routes -> controllers -> services -> models. **`src/lib/` is pure** (no Express, no Mongoose imports) so it is trivially unit-testable.

## 6. Architecture rules (server)
- `app.ts` exports `createApp()` and never calls `listen`. `server.ts` does boot + graceful shutdown.
- Controllers only: parse/validate (Zod) -> call a service -> shape the response. No business logic, no direct model access.
- Services hold business logic and DB access. Models hold schema + indexes only.
- All config comes from `config/env.ts` (Zod-validated, fail fast). Never read `process.env` elsewhere.
- Express 5 propagates async errors natively; throw `AppError`, never hand-roll try/catch in controllers.
- API base path `/api/v1`. Response success: `{ "data": ..., "meta"?: ... }`. Error: `{ "error": { "code", "message", "details"?, "requestId" } }`.
- Error codes: VALIDATION_ERROR(400), INVALID_JSON(400), UNAUTHENTICATED(401), INVALID_SIGNATURE(401), REPLAY_REJECTED(401), FORBIDDEN(403), NOT_FOUND(404), CONFLICT(409), CYCLE_DETECTED(409), INVALID_TRANSITION(409), PAYLOAD_TOO_LARGE(413), RATE_LIMITED(429), INTERNAL(500).
- Pagination: `?limit` (default 20, max 100) + opaque `cursor`; response `meta: { nextCursor | null }`.
- IDs are strings in API responses (`id`, never `_id`); timestamps are ISO-8601 UTC. Strip `__v`, `passwordHash`, `webhookSecret`.
- Use `.lean()` for reads; avoid N+1 queries (batch with `$in` or aggregation).

## 7. Code style
- TypeScript `strict`, no `any` (use `unknown` + narrowing), no non-null `!` unless justified in a comment.
- Names: files kebab-case, types PascalCase, functions camelCase, constants UPPER_SNAKE.
- Functions < 40 lines where practical; one responsibility each. Comments explain WHY, not WHAT. Every file in `lib/` starts with a 2-3 line header comment explaining its purpose.
- Prettier + ESLint must pass. No `console.log`; use the logger.

## 8. Security rules (non-negotiable)
- Passwords: bcryptjs, never logged or returned. Login errors are generic ("Invalid credentials"); compare against a dummy hash for unknown emails.
- Webhook secrets are stored **encrypted (AES-256-GCM)**, never hashed (HMAC needs the key), `select: false`, shown once at creation/rotation.
- Verify webhook signatures on the RAW body with `crypto.timingSafeEqual`; enforce timestamp tolerance; enforce idempotency.
- Validate ALL input with Zod (`.strict()` objects). Never trust client-supplied roles, IDs of other tenants, or timestamps in the far future.
- helmet, CORS allow-list from env, body size limits, rate limits (stricter on auth + webhooks), `x-powered-by` off.
- Public endpoints must never leak internal fields (assignees, internal titles, secrets, emails). Add a test for it.
- Logs must not contain secrets, tokens, passwords or full webhook bodies.

## 9. Testing rules
- Every feature ships with tests in the same phase. No phase is "done" with failing, skipped or `.only` tests.
- Test pyramid: unit tests for `lib/`, integration tests (Supertest + in-memory Mongo) for modules, one end-to-end cascade test (phase 14), a few client component tests.
- Test names read as behavior: `it('returns 409 CYCLE_DETECTED when dependsOn creates a cycle')`.
- Include negative and concurrency cases wherever the prompt asks. Do not weaken or delete a failing test to make it pass; fix the code or ask.
- Time-dependent code takes `now: Date` as a parameter, so tests never sleep.

## 10. Git rules
- Commit locally at the end of each phase (more often if useful) using Conventional Commits, e.g. `feat(server): add webhook signature verification`. **Never push**; the developer pushes.
- Never commit `.env`, `node_modules`, `dist`, coverage output, or credentials.

## 11. Definition of done (every phase)
1. `npm run lint`, `npm run typecheck`, `npm test` all pass (paste output).
2. Acceptance checklist in the phase prompt is fully ticked with evidence (file paths / test names).
3. `docs/learn/NN-<topic>.md` written (format in section 13).
4. `docs/DECISIONS.md` updated with an ADR for each non-obvious decision (Context / Decision / Consequences, 3-6 lines).
5. `openapi.yaml` updated for any API change (once it exists, from phase 10).
6. Phase report delivered (section 13) and a local commit made.

## 12. Honesty and scope
- If something cannot be done as specified, say so and propose the smallest alternative; do not quietly skip it.
- Mark anything unfinished with a `TODO(phase-N)` comment AND list it in the report.
- Do not invent features, endpoints, env vars or UI that are not in `PROJECT.md` or the prompt.

## 13. Phase protocol
1. **Plan first.** Read `AGENTS.md`, the relevant `PROJECT.md` sections and the phase prompt. Produce a short implementation plan (files to create/change, order, tests, risks). **Wait for the developer's approval** before writing code.
2. **Implement** only what the phase asks. Keep commits small.
3. **Verify** by running lint, typecheck, tests, and any phase-specific commands. Paste real results.
4. **Write `docs/learn/NN-<topic>.md`** (max one page): What I built / Why this design / How it works (5 bullets) / Failure modes handled / 5 questions a reviewer might ask, with short answers.
5. **Report** using exactly this template:
   - Summary (3 lines)
   - Files created/changed
   - Verification (commands + pasted results)
   - Decisions (ADR ids)
   - Deviations from the prompt (or "none")
   - Known gaps / TODOs
   - Prerequisites for the next phase
