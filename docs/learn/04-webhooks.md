# 04 — Webhook Security & Deployment Ingestion

## What I built
Added pure HMAC-SHA256 signing/verification (`src/lib/hmac.ts`), `verifyWebhook` middleware with replay protection and anti-enumeration responses, a TTL-backed `webhookdeliveries` idempotency layer, the `deployments` module (`POST /api/v1/webhooks/:slug/deployments`, `GET /api/v1/deployments`, `GET /api/v1/deployments/:id`), webhook rate limiting (120/min/IP), a `webhook:send` CLI script, and comprehensive unit + concurrency tests.

## Why this design
- Webhooks mount `express.raw()` **before** the global `express.json()` parser so HMAC runs on the exact wire bytes instead of a re-serialized object.
- Checking timestamp skew before slug lookup and returning the exact same `401 INVALID_SIGNATURE` body for unknown slugs, missing headers, and bad signatures prevents service slug enumeration.
- Using a unique index on `webhookdeliveries` makes idempotency atomic across concurrent deliveries without needing Redis.

## How it works
1. Caller signs `${timestamp}.${rawBody}` with HMAC-SHA256 using the service's `whsec_<hex>` secret and sends `X-ContextOps-Timestamp` + `X-ContextOps-Signature: v1=<hex>`.
2. `createVerifyWebhook` rejects missing/malformed headers (`401 INVALID_SIGNATURE`), checks clock skew against `WEBHOOK_TOLERANCE_SECONDS` (`401 REPLAY_REJECTED`), decrypts the service secret via `getServiceSecret()`, and compares digests with `crypto.timingSafeEqual`.
3. `deploymentWebhookController` parses the verified raw bytes (`400 INVALID_JSON` on bad JSON) and validates fields with strict Zod rules (including rejecting `deployedAt` > 2 min in the future).
4. `runIdempotentWebhook` inserts a `processing` record into `webhookdeliveries`; duplicate `E11000` returns `200 { data: { duplicate: true, deploymentId? } }`, success marks `done`, and errors delete the marker so retries succeed.
5. `listDeployments` supports `serviceId`, `env`, `status`, `from`, `to`, and compound `{ deployedAt, id }` cursor pagination so ties on `deployedAt` never skip or duplicate rows.

## Failure modes handled
- Tampered body, wrong secret, missing headers, malformed/multi-signature header → `401 INVALID_SIGNATURE`.
- Stale or far-future timestamp (> ±300 s) → `401 REPLAY_REJECTED`.
- 5 concurrent deliveries with the same `eventId` → 1× `201`, 4× `200 duplicate`, exactly 1 DB record.
- Temporary failure during DB write → delivery record is deleted so the sender's retry succeeds with `201`.
- Malformed JSON (`400 INVALID_JSON`) and payloads > 100 kb (`413 PAYLOAD_TOO_LARGE`).

## 5 questions a reviewer might ask
1. **Why not verify HMAC on `JSON.stringify(req.body)`?** Whitespace, number formatting, and key ordering can differ from what the sender signed, causing false signature failures.
2. **Why check `expectedBuf.length === providedBuf.length` before `timingSafeEqual`?** `crypto.timingSafeEqual` throws a `RangeError` if the two buffers differ in byte length.
3. **What happens if a request fails after the idempotency row is inserted?** The `catch` block deletes the `processing` marker in `webhookdeliveries` so a retry is not falsely discarded as a duplicate.
4. **Why include both `deployedAt` and `_id` in the pagination cursor?** Two deployments can land in the same millisecond; `_id` breaks ties deterministically so pages never skip or repeat records.
5. **Why is there a 7-day TTL index on `webhookdeliveries`?** MongoDB automatically cleans up old dedupe markers so the collection stays bounded without a background cron job.
