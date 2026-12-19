# Security Controls (`docs/SECURITY.md`)

Audit against `AGENTS.md` §8 (non-negotiable security rules).

| Control | Where implemented | Test name | Status |
|---|---|---|---|
| Password hashing with `bcryptjs` (`BCRYPT_ROUNDS` from env) | `server/src/modules/auth/auth.service.ts` | `uses BCRYPT_ROUNDS from configuration when hashing passwords` | Pass |
| Generic login errors + dummy hash timing equalization | `server/src/modules/auth/auth.service.ts` | `returns identical 401 error bodies for unknown email and wrong password` | Pass |
| `passwordHash` `select: false` & stripped from responses | `server/src/modules/users/users.model.ts`, `users.service.ts` | `creates a viewer user, returns user and token, and strips internal fields` | Pass |
| HS256 JWT pinned + per-request DB user lookup | `server/src/lib/jwt.ts`, `server/src/middleware/authenticate.ts` | `applies role demotion immediately on the next request using the old token` | Pass |
| Role hierarchy RBAC (`viewer < member < admin`) | `server/src/lib/roles.ts`, `server/src/middleware/require-role.ts` | `GET /api/v1/users for viewer returns 403` / RBAC matrix tests | Pass |
| Webhook secrets encrypted at rest (AES-256-GCM, random IV, `select: false`) | `server/src/lib/crypto.ts`, `server/src/modules/services/services.model.ts` | `returns webhookSecret once on create/rotate, encrypts at rest, and hides it on reads` | Pass |
| Raw-body HMAC-SHA256 verification with `crypto.timingSafeEqual` | `server/src/lib/hmac.ts`, `server/src/middleware/verify-webhook.ts`, `server/src/app.ts` | `rejects bad signature, tampered body, and missing headers with 401 INVALID_SIGNATURE` | Pass |
| Replay protection via timestamp skew window | `server/src/middleware/verify-webhook.ts` | `rejects stale and far-future timestamps with 401 REPLAY_REJECTED` | Pass |
| Anti-enumeration on webhook slugs | `server/src/middleware/verify-webhook.ts` | `returns identical 401 bodies for unknown slug and bad signature` | Pass |
| Webhook idempotency across retries & concurrent bursts | `server/src/modules/webhooks/webhooks.service.ts` | `creates exactly one deployment for 5 concurrent identical deliveries` | Pass |
| Strict Zod validation (`.strict()`) on all inputs + Mongoose `sanitizeFilter: true` | `server/src/config/db.ts`, `*.schemas.ts` | `rejects invalid registration payload` / `rejects invalid deployment payload` | Pass |
| Helmet, CORS allow-list, 100 kb body limit, `x-powered-by` off | `server/src/middleware/security.ts`, `server/src/app.ts` | `returns 413 PAYLOAD_TOO_LARGE when JSON body exceeds 100kb` | Pass |
| Rate limits (global 300/m, auth 10/15m, webhooks 120/m, demo 20/m/user) | `server/src/middleware/rate-limit.ts` | `enforces auth rate limiting when RATE_LIMIT_ENABLED is true` | Pass |
| Server HTTP timeouts (`requestTimeout`, `headersTimeout`, `keepAliveTimeout`) | `server/src/server.ts` | Verified in `server.ts` boot config | Pass |
| Error handler hides stack traces & internal messages in production | `server/src/middleware/error-handler.ts` | `never leaks stack traces or raw messages in production mode` | Pass |
| Public status endpoint never leaks internal fields | `server/src/modules/public/public.service.ts` | `never leaks internal titles, assignees, emails, private updates, or non-public services on /public/status` | Pass |
| Structured log redaction for auth & signature headers | `server/src/lib/logger.ts` | `never writes authorization or webhook signature headers to captured logs` | Pass |
| Demo Lab gated behind `DEMO_MODE=true` | `server/src/app.ts` | `returns 404 for all demo routes when DEMO_MODE is false` | Pass |
| Swagger UI CSP relaxation scoped only to `/api/v1/docs` | `server/src/modules/docs/docs.routes.ts` | Manual inspection (`helmet.contentSecurityPolicy` on `/docs` only) | Pass |
| Client nginx security headers & CSP (`script-src 'self'`) | `client/nginx.conf` | Manual inspection + Docker build | Pass |

## Dependency & Secret Audit (Phase 14)

- **`npm audit --omit=dev`**: `found 0 vulnerabilities` (no forced upgrades run).
- **Hard-coded secret scan** (`git grep` for AWS/GitHub/API keys, private keys, and 32+ hex `whsec_` tokens): 1 hit, strictly an intentional test mock in `client/src/pages/services-pages.test.tsx:78`. No real secrets in tracked files.
- **`.env` gitignore verification** (`git check-ignore -v server/.env client/.env .env`): all three match `.gitignore:5:.env*`.
- **Docker runtime hygiene**: `server/Dockerfile` runs as non-root `node` user with production dependencies only (`npm ci --omit=dev --workspace=server`).
- **Known accepted trade-offs**: JWT stored in `localStorage` (see `ADR-017`); Demo Lab endpoints bypass HMAC when `DEMO_MODE=true` (see `ADR-016`); nginx CSP allows `'unsafe-inline'` for `style-src` only because `@xyflow/react` positions nodes with inline styles (`script-src` remains `'self'`).
