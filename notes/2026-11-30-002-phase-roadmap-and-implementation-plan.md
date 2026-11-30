# 002 — A-Z Phase Roadmap & Exact Implementation Plan

- **Document ID:** `002`
- **Date:** 2026-11-30
- **Goal:** Step-by-step, zero-ambiguity blueprint to resolve all **22 verified bugs** (`BUG-01` → `BUG-22`) across **5 sequential phases**, keeping each phase scope-locked, reversible, and independently testable.

---

## Overview of 5 Phases

| Phase | Focus Area | Bugs Fixed | Primary Target Layers |
|---|---|---|---|
| **Phase 01** | Backend Runtime Unification, Auth, Cookies, CSRF & RBAC Hardening | `BUG-01` .. `BUG-08` (8 bugs) | `server/*`, `hub/functions/_middleware.ts`, `auth/[[route]].ts`, `admin/[[route]].ts`, `AxonHubDO`, `hub/src/lib/auth.js` |
| **Phase 02** | WebSocket Security, Timeout/KV Leak & Agent Control/Guardrail Protocol | `BUG-09` .. `BUG-13` (5 bugs) | `AxonHubDO` WS/dispatch/kill/settings, `agent/{agent.py,guardrails.py,tools.py,test_agent.py}` |
| **Phase 03** | Command `stdout`/`stderr` Visibility, Safe Multi-File Upload & MCP Schema Parity | `BUG-14` .. `BUG-16` (3 bugs) | `AxonHubDO`, `users/[[route]].ts`, `mcp/[deviceId].ts`, `agent/tools.py`, `api.js`, `CommandLogs.jsx`, `FileTransfer.jsx` |
| **Phase 04** | UI Parity, Live Status/Telemetry, Admin User CRUD & Demo Workspace Alignment | `BUG-17` .. `BUG-20` (4 bugs) | `App.jsx`, `PublicHome.jsx`, `AdminUsersTable.jsx`, `AdminUsersPage.jsx`, `UserDevicesPage.jsx`, `UserSettingsPage.jsx`, `NotFoundPage.jsx`, `demoWorkspace.js` |
| **Phase 05** | PWA Icons, Accurate Active-Agent Counts & Legacy Dead-Code Cleanup | `BUG-21` .. `BUG-22` (2 bugs) | `hub/public/icons/*`, `AxonHubDO` stats, `hub/worker/*`, `hub/src/auth/*`, `project/` + `docs/` sync |

---

## Phase 01 — Backend Runtime Unification, Auth, Cookies, CSRF & RBAC Hardening

### Scope Lock
- **In Scope:** `BUG-01`, `BUG-02`, `BUG-03`, `BUG-04`, `BUG-05`, `BUG-06`, `BUG-07`, `BUG-08`.
- **Forbidden:** Do NOT touch `agent/*`, `hub/src/pages/*`, `hub/src/components/*`, `hub/functions/mcp/*`, `hub/public/*`.

### Exact Code Patch Blueprints

1. **`BUG-01` + `BUG-02` (Unified Production Node Runtime in `server/`):**
   - **Current Proof:** `server/index.mjs:34-44` mounts only `/api/auth` and `/api/health`; `server/authDb.mjs:45-115` has only `users`, `sessions`, `system_settings` and uses `scrypt` while `AxonHubDO` (`hub/do-worker/src/index.ts:165, 253-312`) uses `PBKDF2` and owns `devices` + `command_logs`.
   - **Exact Patch:**
     - Option chosen per `AGENTS.md` architecture:
       1. Extend `server/authDb.mjs` (or add `server/hubStore.mjs` sharing the same SQLite DB `storage/axondesk-auth.db`) to add `devices` and `command_logs` tables + `status` / `max_devices` synchronization, supporting both `scrypt:` and `pbkdf2$` password verification on `verifyPassword` while standardizing hashing.
       2. Mount `/api/users/*` (`server/userRoutes.mjs`), `/api/admin/*` (`server/adminRoutes.mjs`), `/mcp/:deviceId` (`server/mcpRoutes.mjs` using already-installed `@modelcontextprotocol/sdk` or shared handler), and WebSocket `/ws/agent` upgrade handler (`server/wsAgent.mjs`) inside `server/index.mjs` BEFORE the `app.get("*")` SPA fallback (`server/index.mjs:40`).
       3. Return JSON `404` for unmatched `/api/*`, `/mcp/*`, `/ws/*` instead of serving `index.html` (`server/index.mjs:42`).
     - **Result:** `npm run build && npm run start` works 100% feature-complete standalone on Node.js just like Cloudflare Pages + `AxonHubDO`.

2. **`BUG-03` (`authFetch` Hub URL override + CORS config):**
   - **Current Proof:** `hub/src/lib/auth.js:33` fetches hardcoded `` `/api/auth${path}` ``, ignoring `getHubSettings().hubUrl` used in `hub/src/lib/api.js:34-35`. `hub/functions/_middleware.ts:22-35` rejects cross-origin when `ALLOWED_ORIGINS` is unset.
   - **Exact Patch:**
     - `hub/src/lib/auth.js:1,33`: import `getHubSettings` from `./api.js` (or `buildApiUrl` + `normalizeHubBaseUrl` from `./apiHelpers.js`) and compute `const url = buildApiUrl(getHubSettings().hubUrl, `/api/auth${path}`);`.
     - `.env.example` & `hub/wrangler.jsonc`: document `ALLOWED_ORIGINS` variable for cross-origin Hub deployments, and verify preflight headers pass `X-Requested-With, Authorization, Content-Type`.

3. **`BUG-04` (`buildStrictSetupCookie` HTTP & Iframe breakage):**
   - **Current Proof:** `hub/functions/api/auth/[[route]].ts:41-50, 79-81` calls `buildStrictSetupCookie(issued)` with hardcoded `Secure; SameSite=Strict`.
   - **Exact Patch:**
     - `hub/functions/api/auth/[[route]].ts:80`: replace `buildStrictSetupCookie(issued)` with `buildSessionCookie(issued, c.req.url)` (and remove unused `buildStrictSetupCookie`), matching `login` / `register` / `admin/login` (`SameSite=None; Secure; Partitioned` on HTTPS, `SameSite=Lax` on HTTP) so `/setup` persists on reload in both local HTTP and HTTPS iframes.

4. **`BUG-05` (`AuthProvider.refreshSession` masking setup-status failures):**
   - **Current Proof:** `hub/src/lib/auth.js:77-83, 99-101` sets `setInitialized(true)` silently whenever `/api/auth/setup-status` returns non-ok or throws.
   - **Exact Patch:**
     - Add `authError` state in `AuthProvider` (`hub/src/lib/auth.js:58-61`), expose `{ authError }` in `AuthContext` (`line 199`), and when `!setupRes || setupRes.ok !== true` or `catch (err)`: preserve `setInitialized(null)` (fail-closed, do NOT mark initialized = `true`) and store `setupRes?.message || "Unable to verify Hub initialization status."` so `App.jsx` / `TierRouter` renders an explicit error notice with retry instead of bypassing `/setup`.

5. **`BUG-06` (`server/authDb.mjs` ADMIN_KEY backdoor on `/api/auth/login` & `/setup` bypass):**
   - **Current Proof:** `server/authDb.mjs:328-351` auto-inserts a new `'admin'` row on `/api/auth/login` if `password === ADMIN_KEY`; `server/authDb.mjs:389-400` inserts `id = 'admin-key'` into `users`, causing `countAllAdmins() > 0` (`getSetupStatus().initialized = true`) even before `/setup` ran.
   - **Exact Patch:**
     - `server/authDb.mjs:328-361`: remove `matchesEnvAdminKey` fallback from `login()` completely. Regular `/api/auth/login` must strictly verify an existing user's `scrypt`/`pbkdf2` password hash and never auto-create users or accept `ADMIN_KEY`.
     - `server/authDb.mjs:380-409`: align `loginAdmin({ adminKey })` with `AxonHubDO.handleAdminSession` (`index.ts:1210-1231`) — require `getSetupStatus().initialized === true` (return `403` `"Initial admin setup must be completed first."` if not initialized), OR issue a session for virtual/break-glass `"admin-key"` without silently flipping `setup_completed` before setup.

6. **`BUG-07` (`AxonHubDO.handleAdminUpdateUser` missing self-lockout & last-admin guards):**
   - **Current Proof:** `hub/functions/api/admin/[[route]].ts:29-39` forwards `{ status, max_devices, role }` without `actorUserId`; `hub/do-worker/src/index.ts:1814-1861` updates target unconditionally.
   - **Exact Patch:**
     - `hub/functions/api/admin/[[route]].ts:29-39`: attach `actorId: c.env.eventContext?.data?.sessionUser?.id || (c.env.eventContext?.data?.adminKeyValid ? "admin-key" : "")` to the DO `PATCH` payload.
     - `hub/do-worker/src/index.ts:1814-1861`: validate using shared `guardAdminMutation` rules (`hub/src/auth/authLogic.ts:88-113`):
       - Reject suspending self (`targetId === actorId && body.status === "suspended"` -> `400`).
       - Reject demoting self (`targetId === actorId && body.role === "user"` -> `400`).
       - Reject suspending or demoting the last remaining active admin (`activeAdmins <= 1` when `target.role === "admin"` & `target.status === "active"` -> `400`).

7. **`BUG-08` (CSRF protection on Cloudflare Pages Functions):**
   - **Current Proof:** `hub/functions/_middleware.ts:85-198` performs zero `Origin` / `X-Requested-With` validation on state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`).
   - **Exact Patch:**
     - In `hub/functions/_middleware.ts`, add `verifyCsrfRequest(request, env)` for `/api/*` mutations (`method !== "GET" && method !== "HEAD" && method !== "OPTIONS"`):
       - Allow if valid `Authorization: Bearer <token>` or `X-Admin-Key` header is present (non-cookie machine calls).
       - Otherwise require:
         1. If `Origin` header is present, `getCorsOrigin(request, env)` must return non-null (same-origin or explicit `ALLOWED_ORIGINS` allowlist).
         2. At least one of `Origin` or `X-Requested-With` must be present (blocks raw cross-site `form` / `text/plain` simple POSTs).
         3. Return `403 { ok: false, message: "Cross-origin state mutation blocked." }` on failure.

### Phase 01 Verification
- Run `npm --prefix hub run typecheck`, `npm test`, add unit tests in `server/authLogic.test.mjs` & `hub/src/auth/authLogic.test.ts` verifying:
  - `/api/auth/login` rejects `ADMIN_KEY` as password (`401`) and never auto-creates admins.
  - `loginAdmin({ adminKey })` cannot bypass `/setup`.
  - CSRF blocks cross-origin/simple POST without `X-Requested-With` or valid `Origin`.
  - Self-suspension / last-admin demotion blocked with `400`.
  - `npm run build` (`hub/dist/` clean) + smoke test `npm run start` (`POST /api/auth/setup`, `/api/users/devices`, `/api/admin/stats`, `404` on unknown `/api/foo`).

---

## Phase 02 — WebSocket Bridge, Timeout/KV Leak & Agent Control/Guardrail Protocol

### Scope Lock
- **In Scope:** `BUG-09`, `BUG-10`, `BUG-11`, `BUG-12`, `BUG-13`.
- **Forbidden:** Do NOT touch auth/cookies/CSRF (`server/auth*`, `hub/functions/_middleware.ts`, `hub/functions/api/auth/*`), UI pages (`hub/src/pages/*`), `hub/src/components/*`.

### Exact Code Patch Blueprints

1. **`BUG-09` (Unauthenticated WS Upgrade DoS):**
   - **Current Proof:** `hub/do-worker/src/index.ts:528-545` closes `this.getDeviceSockets(deviceId)` unconditionally BEFORE auth when `?token=` is absent.
   - **Exact Patch:**
     - `hub/do-worker/src/index.ts:539-545`: move the superseding socket close loop inside `if (authenticated) { ... }` at upgrade (`line 555`), AND inside `type === "auth"` (`line 602`) after `verifyDeviceCredentials` succeeds (`for (const existing of this.getDeviceSockets(deviceId)) { if (existing !== ws) existing.close(1000, "Superseded by new connection"); }`). Also add a brief unauthenticated frame requirement (reject non-auth frames at `line 633`, already present).

2. **`BUG-10` (15s Timeout Race & `pending:<requestId>` KV Leak):**
   - **Current Proof:** `hub/do-worker/src/index.ts:712-718, 862-912` uses exact `15s` (`timeoutMs`) matching `agent/guardrails.py:28` (`15s` + `2s` cleanup), and stores `pending:${requestId}` in DO KV after timeout with zero TTL/cleanup.
   - **Exact Patch:**
     - `hub/do-worker/src/index.ts:874, 1616-1632`: give DO wait timer a `+3000ms` transport/kill buffer over `timeout_sec * 1000` (e.g., agent executes with `timeout_sec: 15`, DO waits `18_000ms`), and track `timedOutRequests` (`Set<string>` or short-lived marker cleaned on alarm/TTL) or drop `this.ctx.storage.put('pending:...')` unless `this.pending.has(requestId)` / clean stale `pending:*` keys older than 60s via `alarm()` / periodic sweep so late `tool_response` frames never leak KV rows permanently.
     - `hub/do-worker/src/index.ts:1626-1630`: explicitly pass resolved `timeout_sec` inside `args` to agent if omitted (`timeout_sec: effectiveTimeoutSec`) so agent and Hub agree on exact command deadline.

3. **`BUG-11` (Admin `"Force disconnect"` Permanently Killing `AxonDesk.exe`):**
   - **Current Proof:** `hub/do-worker/src/index.ts:1896-1897` sends `{ type: "control", action: "kill" }` + `ws.close(4002)`; `agent/agent.py:202-204` calls `self.request_stop()` (`self.stopping = True`), exiting the process permanently so `"Resume"` never restores it.
   - **Exact Patch:**
     - `hub/do-worker/src/index.ts:1893-1902`: send `{ type: "control", action: "pause", reason: "Force disconnected by administrator" }` (or `action: "disconnect_pause"`) before closing WS with `4002`.
     - `agent/agent.py:185-205`:
       - Distinguish `action == "pause"` / `"disconnect"` (set `self.set_paused(True)` and close WS cleanly to enter reconnect/backoff without killing the app; reserve `self.request_stop()` for explicit `"shutdown"` / `"terminate"` or local tray Quit).
       - In `auth_ok` (`hub/do-worker/src/index.ts:629` + `agent/agent.py:185-188`), DO sends `{ type: "auth_ok", device_id, paused: row?.paused === 1, guardrails: { max_ram_percent, max_cpu_percent, default_timeout_sec } }`; agent syncs `self.set_paused(bool(msg.get("paused", False)))` on connect/reconnect! That way clicking `"Resume"` in `AdminFleetTable` allows the reconnecting agent to resume immediately without restarting `AxonDesk.exe`.

4. **`BUG-12` (Admin RAM/CPU Guardrails Synced to Agent):**
   - **Current Proof:** `hub/do-worker/src/index.ts:1980-2007` saves `default_max_ram`, `default_max_cpu`, `default_timeout_sec` only in `system_settings`; `agent/guardrails.py:196-203` reads only local `config.json`.
   - **Exact Patch:**
     - `hub/do-worker/src/index.ts:629`: include `guardrails` from `this.readSettings()` in `auth_ok`, and on `handleAdminUpdateSettings` (`line 2001`) broadcast `{ type: "control", action: "update_guardrails", guardrails }` to all connected device sockets.
     - `agent/guardrails.py`: add `update_limits(max_ram_percent=..., max_cpu_percent=..., default_timeout_sec=...)` on `HardwareGuardrails`.
     - `agent/agent.py:185-205`: apply `guardrails` from `auth_ok` and `control.action == "update_guardrails"` (bounded/validated).

5. **`BUG-13` (Heartbeat Crash Visibility, `psutil.cpu_percent` Skew & `_transfers` Cleanup):**
   - **Current Proof:** `agent/agent.py:296-301` (`hb_task` unhandled exception); `agent/guardrails.py:85` (`psutil.cpu_percent(interval=None)` shared clock); `agent/tools.py:438-445` (aborted transfers stay in `_transfers`).
   - **Exact Patch:**
     - `agent/agent.py:296-301`: wrap `heartbeat_loop` in `try/except Exception` logging failure and closing `ws` to trigger immediate reconnect; await `hb_task` cancellation cleanly in `finally`.
     - `agent/guardrails.py:80-95`: maintain a short-TTL cached CPU sample (e.g., 1.0s minimum interval or dedicated `CircuitBreaker` check with `interval=0.2` via `asyncio.to_thread` / cached sample) so heartbeat and pre-exec check don't read microsecond `0.0%` or transient `100%` spikes.
     - `agent/tools.py:438-450`: add timestamp (`updated_at`) per `transfer_id` in `self._transfers` and evict incomplete transfers older than 120s (and cap max buffered transfers).

### Phase 02 Verification
- `npm --prefix hub run typecheck` + `python3 -m unittest agent/test_agent.py -v` (add tests for: reconnect-safe `pause`/`disconnect` vs `shutdown`, `auth_ok` paused + guardrail sync, `update_guardrails`, `_transfers` TTL eviction, cached CPU window).

---

## Phase 03 — Command Output (`stdout`/`stderr`), Safe Multi-File Upload & MCP Schema Parity

### Scope Lock
- **In Scope:** `BUG-14`, `BUG-15`, `BUG-16`.
- **Forbidden:** Do NOT touch auth/cookies/CSRF, WebSocket upgrade/kill-switch, `PublicHome.jsx`, `AdminUsersTable.jsx`, `globals.css` tokens, or `hub/public/*`.

### Exact Code Patch Blueprints

1. **`BUG-14` (Persist & Render Command `stdout` / `stderr` in Production):**
   - **Current Proof:** `hub/do-worker/src/index.ts:294-304` (`command_logs` has no `output` column), `1552` & `1960` (`output: r.error_message || r.summary || ""`), `1640-1658` (`writeLog` drops `res.result`); `hub/src/components/sections/CommandLogs.jsx:25-35, 125-127` never displays immediate command `stdout`/`stderr` after `Run`.
   - **Exact Patch:**
     - `hub/do-worker/src/index.ts:294-306`: add `output TEXT` column (`CREATE TABLE IF NOT EXISTS ...` + safe `ALTER TABLE command_logs ADD COLUMN output TEXT` migration guarded with `PRAGMA table_info(command_logs)` for existing deployed DO instances!).
     - `hub/do-worker/src/index.ts:839-860, 1640-1648`: update `writeLog` to accept `output: string | null = null` (capped at 32 KB); extract formatted `stdout` / `stderr` / `result` string in `handleToolCall` and persist into `output`. Update `handleUserListLogs` (`line 1552`) and `handleAdminListLogs` (`line 1960`) to return `output: r.output || r.error_message || ""` (NOT `r.summary`).
     - Mirror `output` column & storage in `server/` Node runtime (`Phase 01` workspace store).
     - `hub/src/components/sections/CommandLogs.jsx`: capture last run result in local state (`lastResult`) and render a compact `<Card title="Last output" padding="sm"><pre className="mono-pre">...</pre></Card>` (using existing `.mono-pre` & `<Card>` UI primitives — zero inline styles!) showing `stdout`/`stderr`/`exit_code` immediately after execution, while keeping modal detail working on row click.

2. **`BUG-15` (Multi-File Upload Overwrite & Size Cap):**
   - **Current Proof:** `agent/tools.py:431-435` treats `raw_dest` without trailing `/` as exact filename for file 1, then overwrites it with file 2; `hub/src/lib/api.js:137-151` & `hub/functions/api/users/[[route]].ts:182-194` & `FileTransfer.jsx` have no file size cap; `FileTransfer.jsx:18-26, 89` keeps stale `files` and uses `id: f.name`.
   - **Exact Patch:**
     - `hub/do-worker/src/index.ts:1721`: when `files.length > 1` (or pass `multi_file: files.length > 1`), forward `multi_file` flag; AND in `agent/tools.py:431-435`: if `msg.get("multi_file")` is true and `raw_dest` is non-empty and not equal to `name`, treat `dest` as a target **directory** (`dest = resolve_safe_path(str(dest / name), self.allowed_directories)`), preventing file-1 overwrite even when user omits trailing `/`. Also reject if `dest.exists() and dest.is_file()` when `multi_file` is true (`FileTransferFailed: Target path is an existing file; specify a directory for multi-file upload.`).
     - Enforce max per-file size (`5 MB` raw / `~7 MB` base64) and max batch size (`10 MB`) consistently in:
       - `hub/src/components/sections/FileTransfer.jsx` (pre-flight check before `onSend` with exact toast error; clear `setFiles([])` on success `result?.ok !== false`; use unique row key `${f.name}-${f.size}-${idx}`).
       - `hub/functions/api/users/[[route]].ts:182-194` (`filesSchema` max file base64 length & max 20 files per batch -> `400`).
       - `hub/do-worker/src/index.ts:1661-1703` (same backend enforcement -> `413` / `400`).

3. **`BUG-16` (MCP Tool Schema Parity in `hub/functions/mcp/[deviceId].ts`):**
   - **Current Proof:** `hub/functions/mcp/[deviceId].ts:65-121` omits `shell`, `offset`, `length`, `content`, `mode`, `depth`.
   - **Exact Patch:**
     - `execute_command`: add `shell: z.enum(["auto", "powershell"]).optional()` and forward `shell`.
     - `read_file`: add `offset: z.number().int().min(0).optional()`, `length: z.number().int().min(1).max(500).optional()` and forward both.
     - `write_file`: allow `content: z.string().optional()`, `content_base64: z.string().optional()`, `mode: z.enum(["rewrite", "append"]).optional()` with `.refine(...)` or explicit check requiring `content` or `content_base64`, and forward all 3.
     - `list_directory`: add `depth: z.number().int().min(1).max(5).optional()` and forward `depth`.

### Phase 03 Verification
- `npm --prefix hub run typecheck`, `python3 -m unittest agent/test_agent.py -v` (add multi-file upload non-overwrite test + oversized chunk/tool test), `npm --prefix hub run build`.

---

## Phase 04 — UI Parity, Live Telemetry, Admin User CRUD & Demo Sync

### Scope Lock
- **In Scope:** `BUG-17`, `BUG-18`, `BUG-19`, `BUG-20`.
- **Forbidden:** Do NOT touch `agent/*`, `hub/functions/mcp/*`, `hub/functions/ws/*`, `globals.css` tokens, or `hub/public/*`.

### Exact Code Patch Blueprints

1. **`BUG-17` (Real Hub Online Status & Live Public Telemetry):**
   - **Current Proof:** `hub/src/App.jsx:50, 276, 338` hardcodes `<AdminLayout online>` and `<PublicLayout online>`, and `UserWorkspace` ignores HTTP 5xx (`res.status >= 500`); `hub/src/components/sections/PublicHome.jsx:94` sets `const serviceOnline = status?.service !== "offline"`, showing `"WSS Active"` when `status === null` or `503`.
   - **Exact Patch:**
     - `hub/src/App.jsx`:
       - Compute `hubOnline` in `UserWorkspace` as `res.ok` or `(res.status > 0 && res.status < 500)` (marks offline on `status === 0` or `>= 500`).
       - Track `adminHubOnline` in `AdminPanel` from `refreshAll()` responses and pass `<AdminLayout online={adminHubOnline}>`.
       - Track `publicOnline` in `HomePage` / `PublicLayout` from `api.getPublicStatus()` (`Boolean(status?.ok && status?.service === "online")`).
     - `hub/src/components/sections/PublicHome.jsx:93-150`:
       - Fix `const serviceOnline = Boolean(status?.ok && status?.service === "online");`
       - Show live `status?.active_agents ?? 0` / `status?.total_devices ?? 0` in the showcase badge/header without adding noise text.
       - Respect `status?.registration_enabled === false` on the `"Create Free Account"` button (disable or label `"Registration Closed"` cleanly).

2. **`BUG-18` (Align `demoWorkspace.js` with Production Behavior):**
   - **Current Proof:** `hub/src/lib/demoWorkspace.js:44-59, 335, 384, 448-453, 495`.
   - **Exact Patch:**
     - `userInvokeTool` (`line 448`): return structured responses per tool (`get_system_info`, `list_directory`, `read_file`, `write_file`, `delete_path`, `execute_command`) instead of forwarding to `userRunCommand`.
     - `userTogglePause` (`line 384`): track `wasOnline` (or `d.last_seen !== null && d.id === "pc-office-01"`) so offline devices stay `"offline"` when resumed instead of flipping `"online"`.
     - `completeInitialSetup` (`line 158`): re-assign or seed `pc-build-02` cleanly or use consistent ownership so no orphaned demo device breaks ownership assumptions.
     - `adminGetStats` (`line 495`): count `d.status === "online" && !d.paused`.
     - `userRegisterDevice` (`line 335`) & `registerUser` (`line 236`): enforce `^[a-zA-Z0-9._-]{2,64}$` device ID regex and `password.length <= 128` matching `AxonHubDO`.

3. **`BUG-19` (Admin User CRUD & `admin-key` Workspace Profile Guard):**
   - **Current Proof:** `AdminUsersTable.jsx` only supports Quota + Suspend/Activate; `AxonHubDO` lacks Create User / Delete User endpoints while `server/authDb.mjs` already has them; `Navbar.jsx:152` links `admin-key` into `/users/settings` where `Profile & security` always errors `400`.
   - **Exact Patch:**
     - `hub/do-worker/src/index.ts` & `hub/functions/api/admin/[[route]].ts`: add `POST /api/admin/users` (create user/admin with name, email, password, role, max_devices) and `DELETE /api/admin/users/:id` (with self-delete & last-admin guards + session/device cleanup). Also allow `PATCH /api/admin/users/:id` role toggle from UI.
     - `hub/src/lib/api.js`, `hub/src/pages/admin/AdminUsersPage.jsx`, `hub/src/components/sections/AdminUsersTable.jsx`: add compact `Create user` modal, `Role` toggle action, and `Delete` button (disabled on self) using existing `Modal`, `Form`, `Input`, `Select`, `Button`.
     - `hub/src/pages/users/UserSettingsPage.jsx`: if `user?.id === "admin-key"`, display an informational `<Card>` (`"Signed in with break-glass ADMIN_KEY; profile updates require a database user account."`) instead of an always-failing password form.

4. **`BUG-20` (Device Detail Double-Submit Guard, Empty Selector UX & Tier-Aware 404 Link):**
   - **Current Proof:** `UserDevicesPage.jsx:155-206`, `FileTransfer.jsx:35-55`, `CommandLogs.jsx:46-66`, `NotFoundPage.jsx:9`.
   - **Exact Patch:**
     - `UserDevicesPage.jsx`: disable/load `Pause/Resume` and `Remove` buttons via `busy` state during async requests.
     - `FileTransfer.jsx` & `CommandLogs.jsx`: accept `loading` prop; when `loading` is true show `"Loading devices..."` select/caption, and when `devices.length === 0` show a clear link/prompt to `/users/devices` instead of confusing raw text box flash.
     - `NotFoundPage.jsx`: use `classifyRouteTier(pathname)` so `/users/*` links back to `/users/dashboard`, `/admin/*` links back to `/admin/dashboard`, and public links back to `/`.

### Phase 04 Verification
- `npm --prefix hub run typecheck`, `npm test`, `npm --prefix hub run build`, plus live Playwright headless Chromium verification across `/setup`, `/`, `/users/*`, `/admin/*` in both Light & Dark themes and mobile `390x844` viewport.

---

## Phase 05 — PWA Icons, Accurate Active-Agent Counts & Legacy Dead-Code Cleanup

### Scope Lock
- **In Scope:** `BUG-21`, `BUG-22`, plus final `project/*` & `docs/*` documentation sync.
- **Forbidden:** Do NOT alter any auth, protocol, or UI feature behavior validated in Phases 01–04.

### Exact Code Patch Blueprints

1. **`BUG-21` (Generate Real `icon-192.png` and `icon-512.png`):**
   - **Current Proof:** `hub/public/manifest.webmanifest:11-24` points to `/icons/icon-192.png` & `/icons/icon-512.png`; `hub/public/icons/` contains only `.gitkeep`.
   - **Exact Patch:**
     - Create crisp valid PNG assets `hub/public/icons/icon-192.png` (`192x192`) and `hub/public/icons/icon-512.png` (`512x512`) matching AxonDesk's `favicon.svg` minimal geometric design and accent colors. Verify HTTP 200 and non-zero valid PNG headers in `hub/dist/icons/`.

2. **`BUG-22` (Accurate `active_agents` Telemetry & Clean Dead Code):**
   - **Current Proof:** `hub/do-worker/src/index.ts:923-926, 1775-1778` counts paused or stale sockets in `active_agents`; unused `hub/src/auth/{AuthContext.jsx,demoAuth.js,prodAuth.js,mode.js}` and `hub/worker/{index.ts,hub-do.ts,mcp-tools.ts}` remain on disk.
   - **Exact Patch:**
     - `hub/do-worker/src/index.ts`: extract shared helper `isDeviceLiveOnline(row: DeviceRow): boolean` checking `row.paused !== 1 && this.getDeviceSockets(row.id).length > 0 && (!row.last_seen || Date.now() - Date.parse(row.last_seen) <= HEARTBEAT_STALE_MS)` and use it identically in `handlePublicStatus`, `handleAdminStats`, and `toPublicDevice`.
     - Move `authLogic.ts` & `authLogic.test.ts` cleanly if removing `hub/src/auth/` (or delete ONLY the 4 verified-unused files `AuthContext.jsx`, `demoAuth.js`, `prodAuth.js`, `mode.js` and `hub/worker/*` after `grep` confirms 0 imports, updating `package.json` test paths if moved).
     - Sync `project/BASELINE.md`, `project/ARCHITECTURE.md`, `project/MISSION_AND_FEATURES.md`, `docs/*`, and `notes/2026-11-30-003-phase-progress-log.md`.

### Phase 05 Verification
- Full verification gate: `npm --prefix hub run typecheck`, all unit tests (`npm test`, `routingLogic.test.ts`, `apiHelpers.test.mjs`, `python3 -m unittest agent/test_agent.py -v`), `npm --prefix hub run build`, `PROD_BUNDLE_CLEAN` check, PWA icon 200 verification, and final Playwright visual & console check.
