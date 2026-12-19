# 11 — Client Foundation

## What I built
Built the React + TypeScript client shell: typed fetch client (`src/api/client.ts`) with normalized `ApiError` and 401 redirect hook, TanStack Query setup (`query-client.ts`, `keys.ts`), `AuthProvider` + `RequireAuth` / `RequireRole`, responsive `PublicLayout` and `AppLayout` (mobile drawer < 768px), accessible UI primitives (`Button`, `Input`, `Select`, `Badge`, `Card`, `Table`, `Dialog` with focus trap, `Toast` with `aria-live`, `Spinner`, `Skeleton`, `EmptyState`, `ErrorState`, `ErrorBoundary`), `LoginPage`, `RegisterPage`, placeholder `DashboardPage`, and 4 Vitest + RTL test suites.

## Why this design
- A single `apiRequest()` wrapper keeps token injection, error envelope normalization, and 401 session expiry consistent across every page.
- Registering an `onUnauthorized` callback inside `AuthProvider` lets the API client trigger React Router navigation cleanly without touching `window.location`.
- Hand-written UI primitives keep the bundle small, explainable, and free of heavy UI kit dependencies (`AGENTS.md` §3).

## How it works
1. `AuthProvider` reads any saved token from `localStorage` and calls `GET /api/v1/auth/me` (`skipAuthRedirect: true`) while `RequireAuth` shows a loading spinner.
2. `createQueryClient()` retries transient failures once and never retries `4xx` responses.
3. `LoginPage` and `RegisterPage` validate fields locally mirroring server Zod rules, and map server `error.details` back to individual inputs.
4. `Dialog` stores previous focus, traps `Tab`/`Shift+Tab` inside focusable elements, closes on `Escape`, and restores focus on unmount.
5. `AppLayout` hides `Users` from non-admins and collapses the sidebar into an accessible slide-over drawer below `768px`.

## Failure modes handled
- Invalid credentials on login (`401`) → displays inline alert without triggering an infinite redirect loop.
- Expired/revoked token on any console request (`401`) → clears session and redirects cleanly to `/login`.
- Restricted browser `localStorage` → wrapped in `try/catch`.
- Uncaught React render error → caught by root `ErrorBoundary` with reload action.
- Lower-role user hitting `/app/users` directly → blocked by `RequireRole('admin')`.

## 5 questions a reviewer might ask
1. **Why not retry `4xx` errors in TanStack Query?** `4xx` errors (400/401/403/404/409) are deterministic client/auth failures; retrying them wastes requests and delays feedback.
2. **How does `LoginPage` avoid redirecting on its own `401`?** It passes `{ skipAuthRedirect: true }` to `apiPost('/auth/login', ...)`.
3. **Why build a manual focus trap in `Dialog`?** Keyboard users must stay inside an open modal and return to the trigger button on `Escape`, matching `aria-modal="true"` semantics.
4. **Why store the JWT in `localStorage` instead of a cookie?** Vercel + Render run cross-origin; `localStorage` avoids `SameSite`/CSRF complexity while staying mitigated by short expiry (`1h`) and zero raw HTML injection (`ADR-017`).
5. **How are validation errors mapped to specific inputs?** `ApiError.getFieldErrors()` turns the backend's `details: [{ path, message }]` array into a field-keyed map passed to each `<Input error={...} />`.
