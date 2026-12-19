# ContextOps

[![CI](https://github.com/OWNER/REPO/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/REPO/actions/workflows/ci.yml)

> Replace `OWNER/REPO` with your GitHub repository slug. **CI status:** workflow updated locally in Phase 14; it has **not run yet** until pushed to GitHub.

Connected engineering context console that links deployments, alerts, and incidents around each service.

> **Status:** Work in progress (Phase 1 foundation complete).

## Quick start

Prerequisites: Node 24, npm 11, Docker (for local MongoDB).

```powershell
# 1. Install dependencies
npm install

# 2. Create local env files
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env

# 3. Start local MongoDB
docker compose up -d mongo

# 4. Run server (:4000) and client (:5173)
npm run dev
```

Open `http://localhost:5173` — the page calls `GET /api/v1/health` through Vite's proxy and displays `ok`.

## Verification commands

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```
