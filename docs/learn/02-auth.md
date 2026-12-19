# 02 — Auth, Users & RBAC

## What I built
Added the `users` and `auth` server modules (`POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `GET /api/v1/users`, `PATCH /api/v1/users/:id/role`), HS256 JWT helpers, role-hierarchy middleware (`viewer < member < admin`), `express-rate-limit` middleware, an idempotent `scripts/create-admin.ts` CLI, and full integration tests.

## Why this design
- Every protected request loads the user from MongoDB by `sub` so role demotions and deleted accounts are enforced immediately rather than waiting for token expiry.
- Password hashing uses `bcryptjs` with `BCRYPT_ROUNDS` from env (`12` in dev/prod, `4` in tests), enforcing bcrypt's 72-byte limit explicitly so multi-byte passwords are never silently truncated.
- Rate limiters are created inside `createApp()` and disabled via `RATE_LIMIT_ENABLED=false`, keeping tests fast and isolated while letting a dedicated test prove `429 RATE_LIMITED`.

## How it works
1. `registerUser` validates input with strict Zod schemas, always hardcodes `role: 'viewer'`, hashes the password, maps Mongo `E11000` to `409 CONFLICT`, and returns `{ user, token }`.
2. `loginUser` fetches the user with `.select('+passwordHash')`; unknown emails compare against a cached cost-matched dummy hash and return the exact same `401 "Invalid credentials"` as wrong passwords.
3. `createAuthenticate` extracts `Bearer <token>`, verifies `HS256` signature and `exp`, loads the user with `.lean()`, and attaches the sanitized user to `req.user`.
4. `requireRole(minRole)` compares `ROLE_RANK[req.user.role] >= ROLE_RANK[minRole]` and throws `403 FORBIDDEN` when insufficient.
5. `updateUserRole` blocks removing the admin role when `countDocuments({ role: 'admin' }) <= 1` (`409 CONFLICT`).

## Failure modes handled
- Duplicate email with different casing/whitespace → normalized and rejected with `409 CONFLICT`.
- Client passing `{ role: 'admin' }` on register → rejected by Zod `.strict()` (`400 VALIDATION_ERROR`).
- Account enumeration via login error messages or timing → identical 401 message + dummy bcrypt compare.
- Tampered, missing, expired, or deleted-user JWT → `401 UNAUTHENTICATED`.
- Brute-force auth requests → `429 RATE_LIMITED` (10 req / 15 min / IP) using the standard error envelope.

## 5 questions a reviewer might ask
1. **Why cap passwords at 72 UTF-8 bytes?** Bcrypt ignores bytes beyond 72; rejecting longer passwords avoids giving users a false sense of extra entropy.
2. **Why load the user from MongoDB on every request instead of trusting the JWT role?** A stale JWT would keep granting admin access until expiry after demotion or deletion; an `_id` lookup is cheap and eliminates that window.
3. **Why compare against a dummy hash for unknown emails?** Without it, unknown emails skip bcrypt completely and return much faster, leaking whether an email exists.
4. **Why is `passwordHash` `select: false` AND stripped in `toPublicUser`?** Defense in depth: normal queries never pull it from Mongo, and API mappers explicitly whitelist public fields with `id` (never `_id` or `__v`).
5. **What is the trade-off of `localStorage` JWT storage?** It is vulnerable to XSS compared to `HttpOnly` cookies, so we avoid unsafe HTML rendering and keep token lifetime short (`1h`), while avoiding cross-origin cookie friction between Vercel and Render.
