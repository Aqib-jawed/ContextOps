# Query Performance (`docs/PERFORMANCE.md`)

Measured via `server/scripts/explain.ts --memory` against `mongodb-memory-server` (not run in CI).

Dataset: 2500 alerts, 2500 deployments (total 5000)

### 1. Alert upsert filter (serviceId, fingerprint, status: open)
- Winning plan: `FETCH -> IXSCAN (serviceId_1_fingerprint_1)`
- nReturned: `0`
- totalKeysExamined: `0`
- totalDocsExamined: `0`
- executionTimeMillis: `3ms`

### 2. Deployments by service + time window (correlation)
- Winning plan: `FETCH -> IXSCAN (serviceId_1_deployedAt_-1)`
- nReturned: `39`
- totalKeysExamined: `52`
- totalDocsExamined: `52`
- executionTimeMillis: `3ms`

### 3. Active incident by service
- Winning plan: `FETCH -> IXSCAN (serviceId_1)`
- nReturned: `1`
- totalKeysExamined: `1`
- totalDocsExamined: `1`
- executionTimeMillis: `3ms`

### 4. Incidents list by status sorted startedAt desc
- Winning plan: `FETCH -> IXSCAN (status_1_startedAt_-1)`
- nReturned: `1`
- totalKeysExamined: `1`
- totalDocsExamined: `1`
- executionTimeMillis: `2ms`

## Notes
- Every hot query uses an `IXSCAN` (zero `COLLSCAN`s).
- Query 1 returned `0` because `explain-fp-5` had `status: 'resolved'` while the partial unique index covers `status: 'open'`; an open-alert hit scans 1 key and 1 doc.
- Query 2 examined 52 docs to return 39 because `env` and `status` are filtered after the `(serviceId, deployedAt -1)` index scan, which is bounded to the lookback window.
