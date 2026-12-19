# Manual QA Checklist (`docs/QA.md`)

> Leave **Actual** and **Pass/Fail** empty until you execute each case manually against a running stack (e.g., `docker compose up --build` + `docker compose exec api npm run db:seed:prod`).

| ID | Area | Steps | Expected | Actual | Pass/Fail |
|---|---|---|---|---|---|
| QA-01 | Auth | Register a new user at `/register` with valid name, email, and 10+ char password (letter + digit). | Account created with role `viewer`, redirected to `/app`. | | |
| QA-02 | Auth | Register again with the same email. | Returns `409 CONFLICT` and shows clear inline error message. | | |
| QA-03 | Auth | Submit registration with weak password (e.g., `short1` or `onlylettersonly`). | Client-side validation error blocks submit; API also rejects with `400 VALIDATION_ERROR`. | | |
| QA-04 | Auth | Log in at `/login` with an unknown email, then with a valid email and wrong password. | Both show identical generic `"Invalid credentials"` error (no email enumeration). | | |
| QA-05 | Auth | Open `/app` in an incognito window without signing in. | Redirects to `/login`. | | |
| QA-06 | Auth | Set an expired JWT in `localStorage` and refresh `/app`. | Session clears and user is redirected to `/login`. | | |
| QA-07 | RBAC (viewer) | Sign in as `viewer`, visit `/app/incidents/:number` and `/app/services`. | No `Acknowledge`, `Resolve`, `New service`, or `Rotate secret` buttons shown. | | |
| QA-08 | RBAC (viewer) | Sign in as `viewer`, navigate directly to `/app/users`. | Access denied / blocked by `RequireRole('admin')`. | | |
| QA-09 | RBAC (member) | Sign in as `member`, open an active incident detail page. | `Acknowledge`, `Resolve`, `Assign`, `Recompute suspects`, and `Post update` are visible; admin-only `Rotate secret` / `Users` are hidden. | | |
| QA-10 | RBAC (admin) | Sign in as `admin`, visit `/app/users` and change a viewer to `member`, then back to `viewer`. | Role updates immediately; user's very next API call enforces the new role. | | |
| QA-11 | RBAC (admin) | As the sole `admin`, attempt to demote yourself on `/app/users`. | Fails with `409 CONFLICT` (last-admin protection). | | |
| QA-12 | Services | As `admin`, create a service via `/app/services` → `New service`. | Dialog displays the plaintext `whsec_...` webhook secret **once** with a Copy button and warning. | | |
| QA-13 | Services | Close the creation dialog and reopen the service detail page (`Integration` tab). | Plaintext webhook secret is no longer shown anywhere in UI or network responses. | | |
| QA-14 | Services | As `admin`, edit service dependencies to introduce a cycle (`A -> B -> A`). | Rejected with `409 CYCLE_DETECTED` and clear error message in the UI. | | |
| QA-15 | Services | As `admin`, attempt to delete a service that another service depends on. | Blocked with `409 CONFLICT` listing dependent service(s). | | |
| QA-16 | Services | As `admin`, rotate a service's webhook secret. | Confirmation dialog shown; new `whsec_...` returned once; old secret stops verifying webhooks. | | |
| QA-17 | Webhooks (CLI) | Send a valid signed deploy with `npm run webhook:send -- --kind deployment ...`. | `201 Created`; deploy appears on the service timeline. | | |
| QA-18 | Webhooks (CLI) | Replay the exact same `eventId` twice. | Second call returns `200` with `{ duplicate: true }`; only one deployment stored. | | |
| QA-19 | Webhooks (CLI) | Send a webhook signed with the wrong secret or tampered body. | `401 INVALID_SIGNATURE` (identical body to an unknown slug). | | |
| QA-20 | Webhooks (CLI) | Send a webhook with a timestamp older than `WEBHOOK_TOLERANCE_SECONDS` (e.g., 10 min ago). | `401 REPLAY_REJECTED`. | | |
| QA-21 | Webhooks (CLI) | Send a JSON payload larger than 100 kb to a webhook endpoint. | `413 PAYLOAD_TOO_LARGE`. | | |
| QA-22 | Alert Dedupe | Send 10 alerts to the same service with identical source/labels and titles differing only by millisecond numbers (`512ms`, `525ms`, ...). | Collapses into a single alert row with count badge `x10`. | | |
| QA-23 | Incidents | Trigger a `low` alert on a service with no active incident. | Alert is stored, but **no** incident opens (below `INCIDENT_MIN_SEVERITY=high`). | | |
| QA-24 | Incidents | Trigger two `high` alerts with different fingerprints on the same service rapidly. | Exactly one active incident opens; both alerts attach to it. | | |
| QA-25 | Incidents | Click `Acknowledge` twice (or in two tabs simultaneously) on an open incident. | First succeeds; second receives `409 INVALID_TRANSITION`, refetches, and shows a clear notice. | | |
| QA-26 | Incidents | Resolve an open incident, then verify its attached open alerts. | Incident becomes `resolved` (`active: false`); attached open alerts are automatically resolved. | | |
| QA-27 | Escalation | Shorten a service's escalation policy to `[{ afterMinutes: 1, notifyRole: 'member' }]`, open an incident, and wait ~90s with scheduler enabled. | Incident escalates to level 1 with a simulated escalation timeline entry. | | |
| QA-28 | Escalation | Acknowledge a newly opened incident before step 1 fires and wait past `afterMinutes`. | `nextEscalationAt` is cleared; no escalation entry is added. | | |
| QA-29 | Public Status | Post one `public: false` internal update and one `public: true` update on a public service's incident; open `/status` logged out. | Only the generated title and the `public: true` update appear; no internal title, assignee, email, secret, or non-public service appears. | | |
| QA-30 | Graph | Open `/app/graph`, click `checkout-api`. | Upstream dependencies highlight blue, downstream callers highlight orange, and the impact side panel loads. | | |
| QA-31 | Graph & Keyboard | On `/app/graph`, switch to **Table view** and navigate rows/links using only `Tab` and `Enter`. | Focus ring is clearly visible on every interactive control; links open the service detail page. | | |
| QA-32 | Demo Lab | Sign in as `member`, open `/app/demo`, click `Run Full Cascade`. | HMAC-bypass disclaimer visible; live panel polls incident, shows deduped count 25 and suspect #1 (`payments-api`). | | |
| QA-33 | Accessibility | Open `New service` dialog on `/app/services`, press `Tab` repeatedly, then press `Escape`. | Focus stays trapped inside the dialog; `Escape` closes it cleanly. | | |
| QA-34 | Responsive | Resize browser viewport to `375px` width and inspect `/`, `/status`, `/app`, `/app/incidents`, `/app/graph`. | No horizontal overflow on page shell; sidebar collapses into a drawer on `/app`. | | |
| QA-35 | Routing | Navigate to `/does-not-exist` and `/app/does-not-exist`. | Renders styled `NotFoundPage` with navigation back to a valid route. | | |
| QA-36 | Code0 Page | Open `/code0` logged out and check footer link from `/`. | Renders `docs/CODE0_LOG.md` formatted as Markdown. | | |
