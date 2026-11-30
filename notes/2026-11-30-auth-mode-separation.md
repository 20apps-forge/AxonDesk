# 2026-11-30 — Scope-Locked Dev/Demo vs Production Auth Separation

## Changes
- `server/authDb.mjs`: Added `system_settings` SQLite table (`setup_completed`, `registration_enabled`), `getSetupStatus()`, `getPublicStatus()`, `completeInitialSetup()` (atomic `BEGIN IMMEDIATE` + scrypt password hashing), `loginAdmin()` (`ADMIN_KEY` or email/password with `admin` role enforcement), `updateProfile()`, and pre-setup `registerUser()` guard.
- `server/authRoutes.mjs`: Added `GET /setup-status`, `POST /setup`, `GET /public-status`, `POST /admin/login`, `POST /profile`, and HTTPS-accurate cookie flags (`SameSite=None; Secure; Partitioned` on HTTPS, `SameSite=Lax` on plain HTTP).
- `server/authLogic.test.mjs`: Added end-to-end SQLite + Hono integration test covering `/setup-status`, `/setup` lock (`403`), `/admin/login`, `/profile`, and pre-setup `/register` rejection.
- `hub/src/lib/auth.js`: Unified mode detection via `resolveAuthMode(import.meta.env)`, guarded `setup-status` errors against false `/setup` redirects, and hardened `authFetch` network error handling while keeping `demoWorkspace.js` strictly inside `import.meta.env.DEV`.
- `hub/src/pages/admin/AdminLoginPage.jsx` & `hub/src/components/layout/Navbar.jsx`: Scoped Dev demo shortcut to `axondesk-demo-admin` key and guarded the `"Demo"` badge with `import.meta.env.DEV` for full Vite dead-code elimination.

## Verification
- `npm --prefix hub run typecheck`: PASS
- `npx --yes tsx --test hub/src/lib/routingLogic.test.ts hub/src/auth/authLogic.test.ts`: PASS (8/8)
- `node --test server/authLogic.test.mjs hub/src/lib/apiHelpers.test.mjs`: PASS (8/8)
- `npm run build`: PASS (`PROD_BUNDLE_CLEAN` — zero demo strings/UI in `hub/dist/`)
- Browser E2E verified in both Production (`node server/index.mjs` + SQLite DB) and Dev (`vite` demo mode).
