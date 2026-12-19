# 01 — Foundation, Tooling & CI

## What I built
A runnable npm workspaces monorepo (`server` + `client`) with ESLint, Prettier, strict TypeScript, Docker Compose for MongoDB 7, a GitHub Actions CI workflow, a hardened Express 5 server shell (`/api/v1/health` and `/api/v1/ready`), Vitest + `mongodb-memory-server` tests, and a minimal Vite + React + Tailwind page checking backend health.

## Why this design
- Separating `createApp()` (`app.ts`) from process boot/shutdown (`server.ts`) lets Supertest run against the real middleware stack without binding a port.
- Keeping `src/lib/` pure (`errors.ts`, `logger.ts`) avoids framework coupling; `pino-http` lives in `src/middleware/request-id.ts`.
- Failing fast on env validation prevents half-configured servers from starting with weak secrets or missing database URIs.

## How it works
1. `server/src/config/env.ts` parses `process.env` with Zod at boot (skipping `dotenv.config()` when `NODE_ENV=test` so local `.env` files never pollute tests).
2. `requestIdMiddleware` validates incoming `X-Request-Id` against `/^[A-Za-z0-9._-]{1,64}$/` or generates a UUID, stores it in `res.locals.requestId`, echoes it as a header, and shares it with `pino-http`.
3. `createSecurityMiddleware` applies `helmet()`, allow-listed `cors()`, and `express.json({ limit: '100kb' })`; `app.disable('x-powered-by')` removes framework fingerprinting.
4. `GET /api/v1/health` checks liveness with no DB dependency; `GET /api/v1/ready` checks `mongoose.connection.readyState === 1` and throws `503` via `AppError` when disconnected.
5. `createErrorHandler` normalizes `AppError`, `ZodError`, malformed JSON, oversized payloads, and unknown errors into `{ error: { code, message, details?, requestId } }`.

## Failure modes handled
- Missing env vars or `JWT_SECRET` shorter than 32 chars → clear startup error before listening.
- Unsafe/huge `X-Request-Id` header → replaced with a fresh UUID (prevents log injection).
- Malformed JSON (`400 INVALID_JSON`) and bodies > 100kb (`413 PAYLOAD_TOO_LARGE`).
- MongoDB disconnected → `/ready` returns `503` with standard error envelope while `/health` stays `200`.
- Uncaught exceptions in production → logged server-side with `requestId`; client gets generic `500 INTERNAL` with no stack trace.

## 5 questions a reviewer might ask
1. **Why separate `/health` and `/ready`?** Liveness (`/health`) tells a platform whether to restart the process; readiness (`/ready`) tells it whether to route traffic when Mongo is up.
2. **Why isn't `pino-http` inside `src/lib/logger.ts`?** `src/lib/` stays pure with zero Express/Mongoose imports so helpers are trivially reusable and unit-testable.
3. **How do you prevent `express-mongo-sanitize` issues on Express 5?** We don't install it; instead we enable Mongoose `sanitizeFilter: true` + `strictQuery: true` and validate all inputs with strict Zod schemas.
4. **Why ignore `.env*` except `.env.example`?** It prevents accidentally committing real secrets while documenting every required variable for contributors.
5. **What happens on `SIGTERM` in production?** The server stops accepting new requests, closes the HTTP server, disconnects Mongoose, and exits `0` (with a 10 s forced-exit safeguard).
