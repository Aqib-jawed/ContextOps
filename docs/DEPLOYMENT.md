# Deployment Guide (`docs/DEPLOYMENT.md`)

This guide separates what is already configured in the repository from the manual steps you must perform to deploy ContextOps to **MongoDB Atlas + Render + Vercel**.

## Already configured in the repo
- [render.yaml](file:///c:/Users/aqib7/Desktop/ContextOps/render.yaml): Render Web Service Blueprint (`npm run build --workspace=server`, `/api/v1/health` check, env var definitions).
- [client/vercel.json](file:///c:/Users/aqib7/Desktop/ContextOps/client/vercel.json): SPA rewrite (`/(.*) -> /index.html`) and security headers.
- [server/scripts/smoke.ts](file:///c:/Users/aqib7/Desktop/ContextOps/server/scripts/smoke.ts): Live deployment verification (`npm run smoke`).

---

## Steps you must perform

### 1. Create a free MongoDB Atlas cluster
1. Sign in to MongoDB Atlas and create an **M0 Free** cluster.
2. Under **Database Access**, create a database user (e.g., `contextops_app`) with read/write privileges on the `contextops` database and save the password.
3. Under **Network Access**, allow access from Render (`0.0.0.0/0` for Render free-tier dynamic outbound IPs).
4. Copy the connection string (`mongodb+srv://<user>:<password>@<cluster>.mongodb.net/contextops?retryWrites=true&w=majority`).

### 2. Generate secrets (PowerShell)
Run these two one-line Node commands locally to generate production secrets:

```powershell
# JWT_SECRET (at least 32 chars; Render can also auto-generate this via render.yaml)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# SECRETS_ENCRYPTION_KEY (exact 32 bytes base64 for AES-256-GCM)
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 3. Deploy the API on Render
1. Push your repository to GitHub.
2. In Render, choose **New → Blueprint** and connect your GitHub repo (`render.yaml` is detected automatically).
3. Set the required `sync: false` environment variables:
   - `MONGODB_URI`: your Atlas connection string
   - `SECRETS_ENCRYPTION_KEY`: the base64 key generated in Step 2
   - `CORS_ORIGINS`: temporarily `http://localhost:5173` (you will update this to your Vercel URL in Step 6)
   - `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (optional, defaults to `admin@contextops.dev` / `DemoPass123!`)
4. Verify all other variables from `render.yaml` (`NODE_ENV=production`, `TRUST_PROXY=1`, `DEMO_MODE=true`, `SCHEDULER_ENABLED=true`, `RATE_LIMIT_ENABLED=true`, `JWT_EXPIRES_IN=1h`, `BCRYPT_ROUNDS=12`, `WEBHOOK_TOLERANCE_SECONDS=300`, `INCIDENT_MIN_SEVERITY=high`, `CORRELATION_LOOKBACK_MINUTES=360`, `CORRELATION_TAU_MINUTES=60`, `ESCALATION_TICK_SECONDS=30`, `LOG_LEVEL=info`).
5. Wait for Render to go live and note the API URL (e.g., `https://contextops-api.onrender.com`).

### 4. Seed the cloud database
Run the seed script once against your Atlas `MONGODB_URI` from your local PowerShell (or Render Shell):

```powershell
$env:MONGODB_URI="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/contextops?retryWrites=true&w=majority"
$env:SECRETS_ENCRYPTION_KEY="<same-base64-key-as-render>"
$env:JWT_SECRET="<any-32-plus-char-secret>"
npm run db:seed
```

### 5. Deploy the client on Vercel
1. In Vercel, import the same GitHub repository.
2. Set **Root Directory** to `client`.
3. Confirm build settings: Build Command `npm run build`, Output Directory `dist` (`client/vercel.json` handles rewrites and headers).
4. Add environment variables:
   - `VITE_API_URL` = `https://contextops-api.onrender.com/api/v1` (no trailing slash)
   - `VITE_DEMO_MODE` = `true`
5. Deploy and note your live Vercel URL (e.g., `https://contextops.vercel.app`).

### 6. Update CORS on Render
1. In Render → **Environment**, set `CORS_ORIGINS` to your exact Vercel origin (e.g., `https://contextops.vercel.app`).
2. Trigger a redeploy / restart so the API loads the updated allow-list.

### 7. Run the smoke test
Run the automated smoke test against the deployed API:

```powershell
npm run smoke -- https://contextops-api.onrender.com
```

### 8. Free-tier cold starts (important before live demos)
Render's free tier spins down after ~15 minutes of inactivity, causing a **30–60 second cold start** on the first request. Before recording your demo video or joining a live review, warm the API by visiting `https://contextops-api.onrender.com/api/v1/health` or running `npm run smoke -- https://contextops-api.onrender.com` 1–2 minutes beforehand.
