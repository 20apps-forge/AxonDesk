# 2026-11-30 — First-Time Admin Setup Flow & Public Launch Gate

## Plan
1. Update `hub/do-worker/src/index.ts` (`AxonHubDO`):
   - Seed `setup_completed = 'false'` in `system_settings` via `INSERT OR IGNORE`.
   - Implement `handleSetupStatus()` (`GET /internal/auth/setup-status`) checking `system_settings.setup_completed === 'true'` and `SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`.
   - Implement `handleCompleteInitialSetup()` (`POST /internal/auth/setup`) with synchronous SQLite lock (`403` `"Initial admin setup is already completed."`), PBKDF2-SHA256 password hashing, first admin insertion (`role = 'admin'`, `status = 'active'`), `setup_completed = 'true'`, and admin session issuance.
   - Ensure `handleAuthRegister()` rejects registration prior to initial setup and always assigns `role = 'user'`.
2. Update `hub/functions/api/auth/[[route]].ts`:
   - Add `GET /api/auth/setup-status` returning `{ ok: true, initialized: boolean }`.
   - Add `POST /api/auth/setup` setting `HttpOnly; Secure; SameSite=Strict; Path=/` cookie and returning HTTP `201`.
3. Update frontend routing, auth state, and dev store:
   - Update `hub/src/lib/routingLogic.ts` & `routingLogic.test.ts` with `"setup"` tier and `resolveSetupRedirect`.
   - Update `hub/src/lib/demoWorkspace.js` with `getSetupStatus()` and `completeInitialSetup()` (DEV-only).
   - Update `hub/src/lib/auth.js` to bootstrap `setup-status` before routing and expose `initialized` + `completeSetup`.
   - Update `hub/src/router/AppRouter.jsx` with `SetupGuard` pre-route initialization gate.
   - Create `hub/src/pages/admin/AdminSetupPage.jsx` strictly adhering to UI design freeze.
   - Update `hub/src/App.jsx` to mount `SetupGuard`, `/setup` route, and unified `<ToastHost />`.
4. Update `project/ARCHITECTURE.md`, `MEMORY.md`, `project/BASELINE.md`, `project/MANIFEST.md`, `notes/MANIFEST.md`, and verify build, tests, and live Playwright flow.
