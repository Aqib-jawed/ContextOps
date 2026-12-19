# 03 — Service Catalog & Dependency Graph

## What I built
Added pure AES-256-GCM crypto helpers (`src/lib/crypto.ts`), pure graph algorithms (`src/lib/graph.ts`), the `services` module (`POST/GET/PATCH/DELETE /api/v1/services`, `POST /api/v1/services/:id/rotate-secret`, `GET /api/v1/graph`), and full unit + integration tests.

## Why this design
- Webhook secrets are **encrypted** (AES-256-GCM), not hashed, because HMAC verification needs the original secret. `select: false` plus an explicit public mapper ensures plaintext is only returned once at creation/rotation.
- `dependsOn` edges mean "`from` depends on `to`", so BFS over `dependsOn` yields upstream dependencies (for correlation in Phase 7) and reversing edges yields downstream dependents (for impact in Phase 9).
- All graph logic lives in `src/lib/graph.ts` using `Map`-based adjacency with no Express or Mongoose imports.

## How it works
1. `encryptSecret` generates a random 12-byte IV per call, encrypts with AES-256-GCM using the 32-byte `SECRETS_ENCRYPTION_KEY`, and stores `{ ciphertext, iv, tag }` in base64.
2. `assertValidDependencies` rejects self-dependency, checks every ID exists via `$in`, loads the full graph, and runs 3-color DFS (`detectCycle`) before saving (`409 CYCLE_DETECTED`).
3. `listServices` escapes regex metacharacters in `?q`, supports `?tier` and opaque cursor pagination, and wraps server-built Mongo operators in `trusted(...)` for `sanitizeFilter: true`.
4. `deleteService` queries `{ dependsOn: existing._id }` and returns `409 CONFLICT` listing dependent services so dangling edges are never left behind.
5. `getGraph` returns `{ nodes: [{ id, slug, name, tier, isPublic }], edges: [{ from, to }] }`, while `getServiceSecret()` stays internal to the service layer for webhook verification.

## Failure modes handled
- Invalid or wrong-length `SECRETS_ENCRYPTION_KEY` → server fails fast at startup.
- Tampered ciphertext/tag or wrong decryption key → GCM auth tag verification throws.
- Self-dependency, 2-node cycles, and multi-hop cycles → `409 CYCLE_DETECTED` with cycle path in `details`.
- Mutating `slug` via `PATCH` → rejected with `400 VALIDATION_ERROR` (`slug is immutable`).
- Regex metacharacters in `?q=.*+?()` → escaped and treated as literal text (no ReDoS or wildcard match).

## 5 questions a reviewer might ask
1. **Why encrypt webhook secrets instead of hashing them like passwords?** Password login checks equality against a one-way hash; webhook verification computes `HMAC-SHA256(secret, body)`, which requires the plaintext secret.
2. **Why a new random 12-byte IV on every encryption?** Reusing an IV with the same key in AES-GCM breaks confidentiality and authenticity catastrophically.
3. **How does `detectCycle` catch cycles even in disconnected graphs?** It iterates over every node in the adjacency map and starts a 3-color DFS (`unvisited`/`visiting`/`visited`) from each unvisited node.
4. **Why escape `?q` before passing it to `$regex`?** Unescaped user input like `(a+)+$` or `.*` can throw regex syntax errors, match unintended services, or trigger catastrophic backtracking.
5. **What happens if someone tries to delete a service another service depends on?** `DELETE` rejects with `409 CONFLICT` and lists the blocking dependents in `error.details.dependents`.
