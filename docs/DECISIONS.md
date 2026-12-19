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
