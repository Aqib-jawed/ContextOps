# Known Limitations (`docs/KNOWN_LIMITATIONS.md`)

1. **Simulated notifications only:** Escalation steps log structured events and append `escalated` entries to the incident timeline (`Escalated to <role> (simulated notification)`). Real email, SMS, Slack, or PagerDuty paging is intentionally out of scope.
2. **Correlation is a transparent heuristic:** `corr-v1` ranks recent production deployments using exponential time decay and upstream dependency hops (`<= 2`). It does not perform causal root-cause analysis and cannot detect config/infra changes, database migrations without a deploy webhook, or bugs introduced outside `CORRELATION_LOOKBACK_MINUTES`.
3. **Single-tenant architecture:** One organization/workspace per deployment; there is no tenant isolation or per-team scoping.
4. **Polling instead of WebSockets/SSE:** Dashboard and incident detail poll every 10 s, Demo Lab polls every 5 s, and the public status page polls every 30 s.
5. **Simplified webhook payload schema:** Uses ContextOps's strict JSON deployment and alert schemas rather than vendor-specific GitHub/Datadog/Prometheus webhook adapters.
6. **JWT stored in `localStorage`:** Chosen so the Vercel client and Render API work cleanly across origins without `SameSite` cookie/CSRF friction; carries an acknowledged XSS trade-off (mitigated by avoiding raw HTML injection, strict CSP, and 1 h token expiry; see `ADR-004` and `ADR-017`).
7. **No incident reopen:** `resolved` is a terminal incident state; recurring alerts after resolution open a new numbered incident (`INC-XXXX`).
8. **Timeline merge approximation:** `GET /services/:id/timeline` fetches up to `limit + 1` newest items per source before merging and slicing (see `ADR-015`).
9. **Free-tier hosting cold starts:** Render free-tier web services sleep after inactivity; the first request after idle can take 30–60 s until warmed.
10. **Public demo credentials:** Seeded demo credentials are documented for reviewers on `DEMO_MODE=true` deployments and should never be used in a real production environment.
11. **Unfinished local/manual items at handoff:**
    - `docker compose up --build` and `docker compose exec api npm run db:seed:prod` could not be executed in this environment because Docker Desktop was not running (`docker compose config --quiet` passed).
    - `docs/QA.md` manual cases and `docs/CODE0_LOG.md` real entries remain blank for the developer to complete.
    - Production cloud deployment (MongoDB Atlas + Render + Vercel) and CI badge slug replacement (`OWNER/REPO`) happen when you push and deploy.
