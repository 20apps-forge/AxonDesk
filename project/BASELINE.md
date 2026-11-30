# AxonDesk — Frozen Project Baseline & Forensic Audit

- **Baseline Freeze Timestamp:** 2026-11-30T06:56:00-08:00 (Baseline v2 — synced with 22-issue Deep Forensic Production Audit)
- **Baseline Tag / Milestone:** `3-Tier Scope Lock + Cloudflare Pages Functions + Multi-User SQLite DO + Guarded Desktop Agent`
- **Purpose:** Verified, zero-assumption single reference point matched against `notes/2026-11-30-forensic-production-audit.md` and `notes/2026-11-30-001-production-readiness-audit-and-scope-lock.md` before starting Phase 01–05 bug fixes.

---

## 1. Verified Build, Test & Runtime Health (Measured)

| Check | Exact Command | Verified Result (2026-11-30T06:56) |
|---|---|---|
| TypeScript (`hub/functions` + `hub/do-worker`) | `npm --prefix hub run typecheck` | **PASS** (0 errors; `tsc -p tsconfig.json --noEmit && tsc -p do-worker/tsconfig.json --noEmit`) |
| Root `npm test` (`authLogic` + `server`) | `npm test` (`npx --yes tsx --test hub/src/auth/authLogic.test.ts && node --test server/authLogic.test.mjs`) | **PASS** (3/3 + 3/3 = **6 / 6** passing) |
| Routing & API Helper Unit Tests | `npx --yes tsx --test hub/src/lib/routingLogic.test.ts && node --test hub/src/lib/apiHelpers.test.mjs` | **PASS** (5/5 + 5/5 = **10 / 10** passing) |
| Python Agent Unit Tests | `python3 -m unittest agent/test_agent.py -v` | **PASS** (**10 / 10** passing in 1.666s) |
| Production Frontend Build | `npm --prefix hub run build` (`NODE_ENV=production vite build`) | **PASS** (`dist/index.html` 0.89 kB, CSS `21.70 kB`, JS `219.02 kB`, 87 modules) |
| Zero Demo Code in Prod Bundle | `grep` on `hub/dist/` for demo emails/passwords/`demoWorkspace` | **PASS** (`PROD_BUNDLE_CLEAN` — 0 matches; `demoWorkspace.js` fully tree-shaken) |
| Zero Page-Local CSS / Inline Styles | `grep -rnE "style=\{\{|<style" hub/src/pages hub/src/components/sections` | **PASS** (0 matches) |
| Live Browser Verification (Dev Server) | Headless Chromium (`playwright-cli`) on `http://localhost:3000` | **PASS** (`/setup` gate, Case A/B redirects, `/`, `/users/*`, `/admin/*`, reload persistence, Light/Dark, `390x844` mobile, 0 console errors) |
| Root `lint` Script | `npm run lint` | **NOT DEFINED** (no `"lint"` script in root `/package.json` or `/hub/package.json`) |

---

## 2. Active Architecture & Repository Map (Exact Paths)

### 2.1 Active Frontend (`hub/src/`)
- **Entry & Router:**
  - `hub/index.html`, `hub/src/main.jsx` (theme bootstrap + `/sw.js` registration)
  - `hub/src/App.jsx` (`TierRouter`, `UserWorkspace`, `AdminPanel`)
  - `hub/src/router/AppRouter.jsx` + `hub/src/lib/routingLogic.ts` (prefix-aware `public` / `users` / `admin` classifier)
- **Design Tokens & Global Primitives (Frozen UI Contract):**
  - `hub/src/styles/globals.css` (`[data-theme="light"]` and `[data-theme="dark"]` tokens, Segoe UI stack, weights `400`/`500`, `0` shadows, radius `2px`/`4px`)
  - `hub/src/components/ui/`: `Badge.jsx`, `Button.jsx`, `Card.jsx`, `Dropzone.jsx`, `Form.jsx`, `Icon.jsx`, `Input.jsx`, `Modal.jsx`, `Section.jsx`, `Select.jsx`, `Table.jsx`, `Text.jsx`, `Toast.jsx`, `ui.css`, `index.js`
  - `hub/src/components/layout/`: `PublicLayout.jsx`, `UserLayout.jsx`, `AdminLayout.jsx`, `MainLayout.jsx`, `Navbar.jsx`, `Sidebar.jsx`, `Footer.jsx`, `layout.css`
- **Sections (`hub/src/components/sections/`):**
  - `PublicHome.jsx`, `DeviceList.jsx`, `FileTransfer.jsx`, `CommandLogs.jsx`, `McpEndpoints.jsx`
  - `AdminUsersTable.jsx`, `AdminFleetTable.jsx`, `AdminSettingsForm.jsx`
- **Pages (`hub/src/pages/`):**
  - `public/HomePage.jsx`
  - `users/`: `UserLoginPage.jsx`, `UserRegisterPage.jsx`, `UserDashboardPage.jsx`, `UserDevicesPage.jsx`, `UserFilesPage.jsx`, `UserLogsPage.jsx`, `UserSettingsPage.jsx`
  - `admin/`: `AdminSetupPage.jsx`, `AdminLoginPage.jsx`, `AdminDashboardPage.jsx`, `AdminUsersPage.jsx`, `AdminDevicesPage.jsx`, `AdminLogsPage.jsx`, `AdminSettingsPage.jsx`
  - `NotFoundPage.jsx`
- **State, API & Dev/Prod Split (`hub/src/lib/`):**
  - `auth.js`: Role-aware `AuthProvider` & `useAuth`; holds Bearer token strictly in JS memory + `HttpOnly` cookie (`credentials: "include"`).
  - `api.js` + `apiHelpers.js`: Fetch client calling `/api/auth/*`, `/api/users/*`, `/api/admin/*`.
  - `demoWorkspace.js`: **DEV-only** simulation store dynamically loaded ONLY when `import.meta.env.DEV === true`. Guarded with `if (!import.meta.env.DEV) return null;` so Vite/Rollup excludes it completely from `hub/dist/`.
  - `toast.js`, `cn.js`
- **PWA & SPA Routing Assets (`hub/public/`):**
  - `_redirects`: `/api/* 404`, `/mcp/* 404`, `/ws/* 404`, `/* /index.html 200`
  - `sw.js`: Cache `axondesk-v3`; disabled in Vite dev (`main.jsx` clears stale dev SWs/caches); bypasses `/api/`, `/mcp/`, `/ws/`, `/src/`, `/@vite`; caches production `/assets/` and falls back navigation requests offline to `/index.html`
  - `manifest.webmanifest`, `favicon.svg`, `icons/icon-192.png` (192x192 PNG), `icons/icon-512.png` (512x512 PNG)

### 2.2 Active Edge Backend (`hub/functions/` + `hub/do-worker/`)
- `hub/wrangler.jsonc`: Pages config (`name: "axondesk"`, `pages_build_output_dir: "dist"`, `HUB_DO` binding to `AxonHubDO` on `axondesk-hub-do`)
- `hub/do-worker/wrangler.jsonc`: Companion Worker `axondesk-hub-do` with SQLite DO migration `v1` (`new_sqlite_classes: ["AxonHubDO"]`)
- `hub/do-worker/src/index.ts` (`AxonHubDO`, 1,910 lines): WebSocket Hibernation API + embedded SQLite
- `hub/functions/_middleware.ts`: CORS (`ALLOWED_ORIGINS` or same-origin), `HttpOnly` cookie + Bearer extraction, constant-time `ADMIN_KEY` check, `/api/users/*` auth guard, `/api/admin/*` admin/key guard, `/mcp/:deviceId` device-token guard
- `hub/functions/api/auth/[[route]].ts`: Public status, register, user login, admin login (key or email/password), session check, logout, profile update
- `hub/functions/api/users/[[route]].ts`: User-scoped device CRUD, token rotation, pause/resume, command exec, tool invoke, file push, logs
- `hub/functions/api/admin/[[route]].ts`: Admin global stats, user management, fleet monitor + kill-switch, audit logs, guardrail settings
- `hub/functions/mcp/[deviceId].ts`: Streamable HTTP MCP endpoint (`@modelcontextprotocol/sdk`) exposing `get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, `delete_path`
- `hub/functions/ws/agent.ts`: WebSocket upgrade forwarder (`/ws/agent` → `AxonHubDO /ws`)

### 2.3 Standalone Node Production Runtime (`server/`) & Desktop Agent (`agent/`)
- **Standalone Node Server (`server/`):** `server/index.mjs`, `server/authDb.mjs`, `server/authRoutes.mjs`, `server/workspaceRoutes.mjs`, `server/mcpRoutes.mjs`, `server/wsAgent.mjs`, `server/authLogic.test.mjs` (Hono + `node:sqlite` + pure-Node RFC 6455 WS broker; supports `scrypt` & `pbkdf2$` verification, CSRF/CORS, `/api/auth/*`, `/api/users/*`, `/api/admin/*`, `/mcp/:deviceId`, `/ws/agent`).
- **Desktop Agent (`agent/`):** `agent/agent.py`, `agent/guardrails.py`, `agent/tools.py`, `agent/tray.py`, `agent/config.example.json`, `agent/requirements.txt`, `agent/build.bat`, `agent/test_agent.py`.

---

## 3. Scope-Locked Routes & Access Control Matrix

| Tier | Route Path | Auth Requirement | Reload Behavior |
|---|---|---|---|
| **Setup Gate** | `/setup` | Allowed ONLY while `initialized === false` (`SetupGuard` locks `/`, `/users/*`, `/admin/*` to `/setup` until first admin exists) | Redirects to `/admin/dashboard` (if admin) or `/` once initialized |
| **Public** | `/` | None (requires `initialized === true`) | Renders `HomePage` (`PublicHome`) |
| **Users** | `/users/login`, `/users/register` | Unauthenticated (redirects to `/users/dashboard` if signed in) | Preserves exact URL |
| **Users** | `/users`, `/users/dashboard`, `/users/devices`, `/users/devices/:id`, `/users/files`, `/users/logs`, `/users/settings` | Any active signed-in user (`user` or `admin`) | Inline `UserLoginPage` gate on exact URL if unauthenticated; stays on exact URL on refresh |
| **Admin** | `/admin/login` | Unauthenticated / non-admin (redirects to `/admin/dashboard` if `role === "admin"`) | Preserves exact URL |
| **Admin** | `/admin`, `/admin/dashboard`, `/admin/users`, `/admin/devices`, `/admin/logs`, `/admin/settings` | Active session with `role === "admin"` (or `ADMIN_KEY` login) | Inline `AdminLoginPage` gate on exact URL if unauthorized; stays on exact URL on refresh |

---

## 4. Database Schema (`AxonHubDO` SQLite) & Edge API Surface

### 4.1 SQLite Tables (`hub/do-worker/src/index.ts`)
- `users (id, name, email UNIQUE, password_hash [PBKDF2-SHA256 100k], role ['user'|'admin'], status ['active'|'suspended'], max_devices, created_at)`
- `sessions (token_hash PK [SHA-256], user_id, role, expires_at [7d], created_at)`
- `devices (id PK, user_id, name, token_hash [SHA-256], status, os_info, cpu_percent, ram_percent, ram_used_mb, ram_total_mb, last_seen, paused, created_at)`
- `command_logs (id PK AUTOINCREMENT, user_id, device_id, tool_name, summary, status ['ok'|'error'|'timeout'|'rejected'], duration_ms, error_message, output, created_at)`
- `system_settings (key PK, value)` — seeded defaults: `setup_completed="false"`, `registration_enabled="true"`, `default_max_ram="85"`, `default_max_cpu="90"`, `default_timeout_sec="15"`

### 4.2 Pages Functions Endpoints
- **Auth (`/api/auth`):** `GET /setup-status`, `POST /setup` (atomic single-run admin creation; returns `403` once initialized), `GET /public-status`, `GET /status`, `GET /me`, `POST /register` (requires setup completed; always `role='user'`), `POST /login`, `POST /admin/login` (`{ adminKey }` or `{ email, password }`), `POST /logout`, `POST /profile`
- **User Workspace (`/api/users`, strict `user_id` ownership):** `GET /devices`, `POST /devices` (quota enforced), `GET /devices/:id`, `POST /devices/:id/rotate-token`, `POST /devices/:id/pause`, `DELETE /devices/:id`, `GET /logs`, `POST /commands`, `POST /tools`, `POST /files`
- **Admin Panel (`/api/admin`, admin role or `X-Admin-Key`):** `GET /stats`, `GET /users`, `POST /users` (create user/admin), `PATCH /users/:id` (suspend revokes sessions & disconnects devices; role toggle; quota update; self/last-admin guards), `DELETE /users/:id` (atomic cleanup + WS close; self/last-admin guards), `GET /devices`, `POST /devices/:id/kill` (emergency pause + force WS disconnect), `GET /logs`, `GET /settings`, `PUT /settings`
- **MCP & Agent:** `ALL /mcp/:deviceId` (`?token=` or Bearer device token), `GET /ws/agent` (WebSocket upgrade)

---

## 5. Honest Forensic Audit — Known Gaps, Legacy Files & Limitations (Synced with `2026-11-30` Forensic Audit: **22 Issues**)

Full line-by-line code proof lives in `notes/2026-11-30-forensic-production-audit.md` and `notes/2026-11-30-001-production-readiness-audit-and-scope-lock.md`:

1. **Node Production Entry (`server/`) vs. Edge DO (`hub/do-worker/`) [Phase 01 — RESOLVED]:**
   - `BUG-01`/`BUG-02`: `server/index.mjs` now mounts `/api/users/*`, `/api/admin/*`, `/mcp/:deviceId`, and `/ws/agent` via `server/{workspaceRoutes,mcpRoutes,wsAgent}.mjs`, with unified SQLite schema + `scrypt`/`pbkdf2$` password verification in `server/authDb.mjs`.
   - `BUG-06`: Removed `ADMIN_KEY` backdoor user creation from `/api/auth/login` and gated `loginAdmin({ adminKey })` behind setup completion in both Node and `AxonHubDO`.
2. **Pages Functions Auth, Cookies, CSRF & RBAC [Phase 01 — RESOLVED]:**
   - `BUG-03`/`BUG-04`/`BUG-05`/`BUG-07`/`BUG-08`: Wired stored `axondesk.hubUrl` into `authFetch` + documented `ALLOWED_ORIGINS`; switched `/api/auth/setup` to `buildSessionCookie`; `AuthProvider` + `SetupGuard` now fail closed (`initialized = null`, `authError` + `Retry`); added self-lockout/last-admin guards in `AxonHubDO.handleAdminUpdateUser`; enforced CSRF `Origin`/`X-Requested-With` guard in `_middleware.ts` & `server/index.mjs`.
3. **DO WebSocket & Desktop Agent Protocol (`agent/` + `AxonHubDO`) [Phase 02 — RESOLVED]:**
   - `BUG-09`/`BUG-10`/`BUG-11`/`BUG-12`/`BUG-13`: `AxonHubDO` now verifies token/auth before evicting existing device sockets, enforces `getAuthenticatedDeviceSockets` for liveness/dispatch, adds a +3s DO deadline margin + `alarm()` KV sweep for timed-out requests, sends pause+disconnect (without exiting `AxonDesk.exe`) and syncs `paused` + `guardrails` on `auth_ok` & `PUT /api/admin/settings` broadcast; `agent/` stabilizes rapid CPU sampling, evicts stale `_transfers` via TTL, and restarts reconnect on `heartbeat_loop` errors (`12/12` unit tests).
4. **Command Output, File Transfer & MCP Schema Parity [Phase 03 — RESOLVED]:**
   - `BUG-14`/`BUG-15`/`BUG-16`: `command_logs` now stores & returns real `stdout`/`stderr` (`output` column + migration) and `CommandLogs.jsx` renders immediate `Last output` card; multi-file uploads without trailing `/` safely target directories (rejecting existing regular files), enforce 5 MB/file & 10 MB/batch caps across UI/Edge/DO/Node, clear queue after upload, and use unique keys; `/mcp/:deviceId` exposes `shell`, `offset`, `length`, `content`, `mode`, and `depth` with `write_file` payload validation.
5. **UI Parity, Live Status & Demo Sync [Phase 04 — RESOLVED]:**
   - `BUG-17`/`BUG-18`/`BUG-19`/`BUG-20`: Wired real Hub reachability (`online`) across `PublicShell`, `UserWorkspace`, and `AdminPanel`; `PublicHome` shows live `active_agents`/`total_devices` and respects `registration_enabled`; `demoWorkspace.js` aligned with DO structured tools, offline pause preservation, setup ownership, stats, and regex/length caps; added full Admin User Create/Role/Delete CRUD in `AxonHubDO`, Edge routes, and `AdminUsersTable.jsx` plus `admin-key` Settings notice; guarded device detail buttons with `busy`, improved FileTransfer/CommandLogs loading/empty selectors, and made `NotFoundPage` tier-aware.
6. **PWA Icons, Telemetry Counts & Legacy Dead Files [Phase 05 — RESOLVED]:**
   - `BUG-21`/`BUG-22`: Generated valid `hub/public/icons/icon-192.png` (192x192) and `hub/public/icons/icon-512.png` (512x512) served HTTP 200 and bundled into `hub/dist/icons/`; added shared `isDeviceLiveOnline` helper in `AxonHubDO` so paused/stale sockets are excluded from `active_agents`; removed verified unused legacy files `hub/worker/*` and `hub/src/auth/{AuthContext.jsx,demoAuth.js,prodAuth.js,mode.js}` (retaining `authLogic.ts` & `authLogic.test.ts`).
7. **Cloudflare Live Deployment Not Yet Executed:**
   - Local `tsc`, full unit test suite (32/32 passing), `vite build`, and live Chromium verification are complete; `wrangler deploy` (`deploy:do` and `deploy:pages`) requires running against your live Cloudflare account credentials.

---

## 6. Frozen Continuation Protocol (Rules for Next Updates / Fixes)

1. **Read First:** Read `AGENTS.md`, `MEMORY.md`, `project/BASELINE.md` (this file), `project/ARCHITECTURE.md`, and `project/UI_DESIGN_SYSTEM.md` before modifying code.
2. **Keep Scope Tight:** Work only on the requested module/fix; do not rewrite working 3-tier routing, UI primitives, or `AxonHubDO` auth isolation unless specifically requested.
3. **Preserve UI Freeze:** Keep `"Segoe UI", system-ui, -apple-system, sans-serif`, weights `400`/`500`, `0` shadows, radius ≤ `4px`, zero subtitle/noise text, and zero inline `style={{}}` or `<style>` in `pages/` or `sections/`.
4. **Preserve Dev/Prod Isolation:** Keep `demoWorkspace.js` dynamically imported strictly under `if (import.meta.env.DEV)` / `if (!import.meta.env.DEV) return null;` and verify `hub/dist/` contains zero demo strings after every build.
5. **Verify Before Done:** Run `npm --prefix hub run typecheck`, all unit tests (`routingLogic.test.ts`, `authLogic.test.ts`, `server/authLogic.test.mjs`, `apiHelpers.test.mjs`), `npm --prefix hub run build`, and live Playwright check when UI/routes change.
6. **Update Docs in Step:** Log changes in `notes/`, update `project/` (`BASELINE.md`, `MANIFEST.md`), and update `docs/` if user-facing behavior changes.
