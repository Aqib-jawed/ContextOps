# 08 — Escalation Policies & Scheduler

## What I built
Added `PUT /api/v1/services/:id/escalation-policy` (admin, strictly ascending steps), initialized `nextEscalationAt` on incident creation, added the `{ active: 1, status: 1, nextEscalationAt: 1 }` index, implemented `runEscalationTick(now)` (`src/jobs/escalation.ts`) and the overlap-guarded `setInterval` scheduler (`src/jobs/scheduler.ts`), wired start/stop into `server.ts`, and added full concurrency/validation tests.

## Why this design
- A plain `setInterval` avoids cron libraries and external queues while keeping shutdown deterministic (`clearInterval` + `timer.unref()`).
- Matching `{ active: true, status: 'open', escalationLevel: currentLevel }` atomically makes escalation safe even if multiple API instances run the tick at the exact same instant.
- Passing `now: Date` into `runEscalationTick(now)` lets every test assert exact timestamps without sleeping.

## How it works
1. When an incident opens, `escalationLevel` starts at `0` and `nextEscalationAt` is set to `startedAt + steps[0].afterMinutes` (default `5` min).
2. `PUT /services/:id/escalation-policy` validates 1–5 steps with integer `afterMinutes` (1–1440, strictly ascending) and `notifyRole` (`member` | `admin`).
3. Every tick queries up to 100 due open incidents, batch-fetches policies with one `$in` query, and conditionally bumps `escalationLevel` while appending an `escalated` timeline entry.
4. When no further step exists, `nextEscalationAt` becomes `null` (policy exhausted).
5. `ack` and `resolve` clear `nextEscalationAt: null`, stopping further escalations immediately.

## Failure modes handled
- Overlapping slow ticks inside one process → skipped by the `running` overlap guard flag.
- Two parallel ticks (or two replicas) firing at due time → conditional `escalationLevel` filter ensures exactly one succeeds.
- Policy shortened while an incident is open → tick safely clears `nextEscalationAt` to `null`.
- Uncaught error inside a tick → logged and swallowed so the scheduler stays alive.
- Acknowledged or resolved incidents → never escalated.

## 5 questions a reviewer might ask
1. **Why not use `node-cron` or BullMQ?** For a single periodic DB poll, a 25-line `setInterval` with an overlap guard is simpler, has zero extra dependencies, and avoids running Redis.
2. **How is this safe across multiple horizontal replicas?** Every escalation is a conditional atomic `findOneAndUpdate` matching `escalationLevel == currentLevel`; only one replica can match and advance that level.
3. **Why call `activeTimer.unref()`?** So the interval never keeps the Node process alive if shutdown is in progress or another script imports the scheduler.
4. **Why batch-fetch service policies in `runEscalationTick`?** Up to 100 incidents could be due on one tick; loading policies once with `$in` avoids up to 100 extra DB round trips.
5. **What stops the escalation loop once a responder reacts?** Both `ack` and `resolve` clear `nextEscalationAt` to `null` and change `status` away from `'open'`.
