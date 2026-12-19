# 05 — Alert Ingestion & Deduplication

## What I built
Added pure severity ranking helpers (`src/lib/severity.ts`), pure alert fingerprinting (`src/lib/fingerprint.ts`), and the `alerts` module (`POST /api/v1/webhooks/:slug/alerts`, `GET /api/v1/alerts`, `GET /api/v1/alerts/:id`, `POST /api/v1/alerts/:id/resolve`) reusing Phase 4's HMAC verification and delivery idempotency, with atomic MongoDB deduplication and full tests.

## Why this design
- A partial unique index on `(serviceId, fingerprint)` where `status: 'open'` guarantees race-safe deduplication for active alerts without blocking future recurrences after an alert is resolved.
- Using an aggregation-pipeline update inside `findOneAndUpdate` keeps `severity` and `severityRank` strictly monotonic even when mixed-severity alerts arrive concurrently.
- Returning `{ duplicate, alert, isNew }` from `ingestAlert()` keeps Phase 5 cleanly decoupled from Phase 6 incident creation.

## How it works
1. `POST /webhooks/:slug/alerts` verifies the raw-body HMAC signature and timestamp window, validates strict Zod payload rules (≤10 labels, `firedAt` ≤ now + 2 min), and runs `runIdempotentWebhook` (`kind: 'alert'`).
2. `fingerprint()` lowercases/trims the title, replaces UUIDs and long hex IDs with `<id>`, masks digit runs with `#`, sorts label pairs, and hashes `serviceId|title|source|labels` with SHA-256.
3. `atomicUpsertAlert()` runs one atomic pipeline `findOneAndUpdate` with `upsert: true`, `$literal` escaping for user strings, `count + 1`, `$max` on `lastSeenAt` and `severityRank`, and conditional `severity` escalation.
4. On a simultaneous first-insert `E11000` race, it retries the upsert once so the second request merges into the winning document.
5. `resolveAlert()` performs a conditional atomic update (`status: 'open'` → `resolved`), returning `409 CONFLICT` if already resolved.

## Failure modes handled
- Replayed `eventId` → caught by `webhookdeliveries` (`200 { duplicate: true }`), never increments alert count.
- 20 parallel identical alerts with distinct `eventId`s → 1× `201`, 19× `200 deduplicated`, single alert with `count: 20`.
- Lower-severity alert arriving after `critical` → `severity` stays `critical` (`severityRank: 4`).
- Alert firing after a previous matching alert was resolved → partial unique index allows a brand-new open alert.
- Viewer attempting `POST /alerts/:id/resolve` → `403 FORBIDDEN`.

## 5 questions a reviewer might ask
1. **Why replace UUIDs before digit runs in `normalizeTitle`?** A UUID contains digits and hex letters; masking UUIDs first yields clean `<id>` tokens instead of fragmented `#-#-#` strings.
2. **Why a *partial* unique index instead of a normal unique index?** A normal unique index would permanently block creating a new alert for the same failure after the previous alert was resolved.
3. **Why not use `$set: { severity }` with `$max: { severityRank }`?** A lower-severity alert would overwrite `severity` to `'low'` even while `$max` kept `severityRank` at `4`.
4. **Why wrap user strings in `{ $literal: ... }` inside the pipeline update?** MongoDB aggregation pipelines interpret strings starting with `$` as field paths; `$literal` treats them strictly as data.
5. **What is the difference between `duplicate: true` and `deduplicated: true`?** `duplicate: true` means the exact same webhook `eventId` was replayed (ignored); `deduplicated: true` means a new `eventId` matched an existing open alert (count incremented).
