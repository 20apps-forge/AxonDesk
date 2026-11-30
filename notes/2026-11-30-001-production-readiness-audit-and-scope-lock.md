# 001 — Production Readiness Forensic Report & Per-Phase Scope Lock

- **Document ID:** `001`
- **Date:** 2026-11-30
- **Baseline Reference:** `project/BASELINE.md` (Freeze `2026-11-30T06:56:00-08:00`) & `notes/2026-11-30-forensic-production-audit.md`
- **Total Bugs Covered:** **22 / 22** (`4 Critical`, `12 High`, `5 Medium`, `1 Low`)
- **Rule:** **ZERO CODE EDITS IN THIS DOCUMENT.** Every bug below is verified from actual source lines on disk and locked to an exact fix phase so unrelated features/UI remain untouched.

---

## 1. Master Bug Index Mapped to Phases & Scope Locks

| Bug ID | Severity | Title | Exact Source Proof | Assigned Phase |
|---|---|---|---|---|
| **BUG-01** | CRITICAL | `npm run start` (`server/index.mjs`) only mounts `/api/auth` & `/api/health`; `/api/users/*`, `/api/admin/*`, `/mcp/*`, `/ws/agent` fail | `package.json:11`, `server/index.mjs:34-82` | **Phase 01** |
| **BUG-02** | CRITICAL | Split incompatible databases (`server/authDb.mjs` `scrypt`/no devices vs. `AxonHubDO` `PBKDF2`/full schema) | `server/authDb.mjs:45-115`, `hub/do-worker/src/index.ts:165, 253-312` | **Phase 01** |
| **BUG-03** | HIGH | `UserSettingsPage` Hub URL override ignored by `auth.js`; `_middleware.ts` blocks cross-origin without `ALLOWED_ORIGINS` | `hub/src/lib/api.js:34-35`, `hub/src/lib/auth.js:33`, `hub/functions/_middleware.ts:22-35` | **Phase 01** |
| **BUG-04** | HIGH | `buildStrictSetupCookie` hardcodes `Secure; SameSite=Strict`, breaking `/setup` cookie over HTTP & iframes | `hub/functions/api/auth/[[route]].ts:29-50, 79-81` | **Phase 01** |
| **BUG-05** | HIGH | `AuthProvider.refreshSession` sets `initialized = true` silently when `/api/auth/setup-status` fails | `hub/src/lib/auth.js:77-83, 99-101` | **Phase 01** |
| **BUG-06** | CRITICAL | `server/authDb.mjs` auto-creates `admin` via `/api/auth/login` when `password === ADMIN_KEY` & bypasses `/setup` | `server/authDb.mjs:328-351, 389-400` | **Phase 01** |
| **BUG-07** | HIGH | `AxonHubDO.handleAdminUpdateUser` lacks self-lockout and last-admin protection | `hub/functions/api/admin/[[route]].ts:29-39`, `hub/do-worker/src/index.ts:1814-1861` | **Phase 01** |
| **BUG-08** | HIGH | Cloudflare Pages Functions lack Origin / `X-Requested-With` CSRF guard despite `SameSite=None` cookies | `hub/functions/_middleware.ts:85-198`, `hub/functions/api/auth/[[route]].ts:206-217` | **Phase 01** |
| **BUG-09** | CRITICAL | Unauthenticated WS upgrade to `/ws/agent?device_id=<id>` kills active device socket before auth (DoS) | `hub/do-worker/src/index.ts:528-545` | **Phase 02** |
| **BUG-10** | HIGH | Identical 15s DO & agent timeout race + permanent `pending:<requestId>` DO KV storage leak | `hub/do-worker/src/index.ts:712-718, 862-912`, `agent/guardrails.py:28, 287-313` | **Phase 02** |
| **BUG-11** | HIGH | Admin `"Force disconnect"` sends `action: "kill"`, exiting `AxonDesk.exe` permanently & breaking `"Resume"` | `hub/do-worker/src/index.ts:1893-1909`, `agent/agent.py:202-204` | **Phase 02** |
| **BUG-12** | HIGH | Admin guardrails (`default_max_ram`, `default_max_cpu`, `default_timeout_sec`) not synced/enforced on agent | `hub/do-worker/src/index.ts:1980-1991`, `agent/guardrails.py:196-203` | **Phase 02** |
| **BUG-13** | MEDIUM | Agent `heartbeat_loop` silent exit, shared `psutil.cpu_percent(interval=None)` skew, unbounded `_transfers` cache | `agent/agent.py:296-301`, `agent/guardrails.py:82-88`, `agent/tools.py:438-449` | **Phase 02** |
| **BUG-14** | HIGH | Command `stdout`/`stderr` lost in `AxonHubDO.command_logs` & never displayed in Production UI | `hub/do-worker/src/index.ts:294-304, 1552, 1640-1658`, `CommandLogs.jsx:25-35, 125-127` | **Phase 03** |
| **BUG-15** | HIGH | Multi-file upload without trailing `/` overwrites file 1; no size cap; stale queue in `FileTransfer.jsx` | `agent/tools.py:431-435`, `hub/src/lib/api.js:137-151`, `FileTransfer.jsx:18-26, 89` | **Phase 03** |
| **BUG-16** | HIGH | `hub/functions/mcp/[deviceId].ts` strips `offset`, `length`, `content`, `mode`, `depth`, `shell` tool args | `hub/functions/mcp/[deviceId].ts:65-121` | **Phase 03** |
| **BUG-17** | MEDIUM | `PublicLayout` / `AdminLayout` hardcode `online={true}`; `PublicHome` misreports offline & ignores telemetry | `hub/src/App.jsx:50, 276, 338`, `hub/src/components/sections/PublicHome.jsx:94` | **Phase 04** |
| **BUG-18** | MEDIUM | `demoWorkspace.js` divergences (fake tool runner, offline->online on unpause, orphaned seed, stats, validation) | `hub/src/lib/demoWorkspace.js:44-59, 335, 384, 448-453, 495` | **Phase 04** |
| **BUG-19** | MEDIUM | Missing Admin User Create/Delete/Role UI in `AdminUsersTable` / DO & broken `admin-key` Workspace profile flow | `AdminUsersTable.jsx:78-104`, `hub/do-worker/src/index.ts:1270, 1814-1870`, `Navbar.jsx:152` | **Phase 04** |
| **BUG-20** | LOW | Detail buttons missing `busy` guard, `FileTransfer`/`CommandLogs` device input flash, `NotFoundPage` hardcoded `/` link | `UserDevicesPage.jsx:155-206`, `FileTransfer.jsx:35-55`, `CommandLogs.jsx:46-66`, `NotFoundPage.jsx:9` | **Phase 04** |
| **BUG-21** | HIGH | PWA icons `/icons/icon-192.png` and `/icons/icon-512.png` referenced in manifest do not exist on disk | `hub/public/manifest.webmanifest:11-24`, `hub/public/icons/.gitkeep` | **Phase 05** |
| **BUG-22** | MEDIUM | Paused/stale sockets counted as `active_agents` + unused legacy `hub/src/auth/*` & `hub/worker/*` on disk | `hub/do-worker/src/index.ts:923-926, 1775-1778`, `hub/src/auth/*`, `hub/worker/*` | **Phase 05** |

---

## 2. Global Permanent Scope Lock (Applies to ALL 5 Phases)

Before touching any file in Phases 01–05, the following invariants are **100% LOCKED**:
1. **UI Design Freeze (`project/UI_DESIGN_SYSTEM.md` & `AGENTS.md` §1):**
   - Font: `"Segoe UI", system-ui, -apple-system, sans-serif` ONLY; weights `400` and `500` ONLY.
   - Zero `box-shadow`, zero glow effects, radius strictly `--radius-sm: 2px` / `--radius-md: 4px`.
   - Zero `subTitle`/`subDescription`/noise paragraphs in `/users/*` or `/admin/*`.
   - Zero inline `style={{}}` or `<style>` tags in `hub/src/pages/*` or `hub/src/components/sections/*`.
   - Both `[data-theme="light"]` and `[data-theme="dark"]` must remain geometrically identical.
2. **3-Tier URL Routing (`hub/src/router/AppRouter.jsx`, `hub/src/lib/routingLogic.ts`):**
   - `/setup`, `/`, `/users/*`, `/admin/*` isolation and reload persistence on exact URLs must NEVER change.
   - No `/admin/*` links may ever appear on `/`.
3. **Dev/Demo vs. Production Bundle Isolation:**
   - `hub/src/lib/demoWorkspace.js` MUST remain strictly guarded behind `import.meta.env.DEV` so `hub/dist/` stays `PROD_BUNDLE_CLEAN`.
4. **Strict Change Discipline:**
   - Each phase may modify **ONLY** the files explicitly listed in that phase's **Scope Lock — Allowed Touch List**.
   - Any file outside the active phase's Allowed Touch List is **FORBIDDEN** to modify during that phase.

---

## 3. Per-Phase Exact Scope Lock Boundaries

### Phase 01 Scope Lock — Backend Runtime, Auth, Cookies, CSRF & RBAC
- **Allowed Files:**
  - `server/index.mjs`, `server/authDb.mjs`, `server/authRoutes.mjs`, `server/authLogic.test.mjs` (+ modular `server/*` workspace/WS/MCP adapter if needed for full Node production parity)
  - `package.json` (ONLY if adding Node WS/MCP runtime dependency required for `npm run start`; keep existing scripts intact)
  - `.env.example`, `hub/wrangler.jsonc` (`ALLOWED_ORIGINS` docs/vars only)
  - `hub/functions/_middleware.ts`, `hub/functions/api/auth/[[route]].ts`, `hub/functions/api/admin/[[route]].ts`
  - `hub/do-worker/src/index.ts` (ONLY `handleAdminUpdateUser`, `getSetupState`/`handleCompleteInitialSetup`, `handleAdminSession`)
  - `hub/src/lib/auth.js`, `hub/src/auth/authLogic.ts`, `hub/src/auth/authLogic.test.ts`
- **Strictly Untouched:** All UI pages (`hub/src/pages/*`), UI components (`hub/src/components/*`), `hub/src/styles/globals.css`, `agent/*`, `hub/functions/mcp/[deviceId].ts`, `hub/public/*`.

### Phase 02 Scope Lock — WebSocket Bridge, DO Dispatch & Desktop Agent Protocol
- **Allowed Files:**
  - `hub/do-worker/src/index.ts` (ONLY WS upgrade auth ordering, `dispatchToAgent`/`pending` timeout margin + cleanup, `handleAdminKillDevice` disconnect action, `auth_ok`/`control` guardrail push, `handleAdminUpdateSettings` broadcast)
  - `agent/agent.py`, `agent/guardrails.py`, `agent/tools.py`, `agent/test_agent.py`
- **Strictly Untouched:** All auth/cookie/CSRF logic (`server/*`, `hub/functions/api/auth/*`, `hub/functions/_middleware.ts`), all React UI files (`hub/src/*`), `hub/public/*`.

### Phase 03 Scope Lock — Command Output (`stdout`/`stderr`), File Transfer Safety & MCP Tool Parity
- **Allowed Files:**
  - `hub/do-worker/src/index.ts` (ONLY `command_logs` migration/column `output`, `writeLog`, `handleUserListLogs`, `handleAdminListLogs`, `handleToolCall`, `handlePushFiles` size validation & path handling)
  - `hub/functions/api/users/[[route]].ts` (`filesSchema` size/count caps), `hub/functions/mcp/[deviceId].ts` (complete tool schemas/args)
  - `agent/tools.py`, `agent/test_agent.py` (`handle_file_chunk` safe multi-file directory handling)
  - `hub/src/lib/api.js`, `hub/src/components/sections/CommandLogs.jsx`, `hub/src/components/sections/FileTransfer.jsx`
  - `server/*` (sync `command_logs.output` & `/api/users/files` cap if Node runtime mirrors DO)
- **Strictly Untouched:** Theme/CSS tokens, 3-tier routing, auth/setup gates, `PublicHome.jsx`, `AdminUsersTable.jsx`, `hub/public/*`.

### Phase 04 Scope Lock — UI Parity, Live Telemetry, Admin User CRUD & Demo Sync
- **Allowed Files:**
  - `hub/src/App.jsx`, `hub/src/components/layout/Navbar.jsx`
  - `hub/src/components/sections/PublicHome.jsx`, `AdminUsersTable.jsx`, `CommandLogs.jsx`, `FileTransfer.jsx`
  - `hub/src/pages/admin/AdminUsersPage.jsx`, `hub/src/pages/users/UserDevicesPage.jsx`, `hub/src/pages/users/UserSettingsPage.jsx`, `hub/src/pages/NotFoundPage.jsx`
  - `hub/src/lib/demoWorkspace.js`, `hub/src/lib/api.js` (CRUD wrappers if needed)
  - `hub/do-worker/src/index.ts` + `hub/functions/api/admin/[[route]].ts` (ONLY `POST /api/admin/users`, `DELETE /api/admin/users/:id` to match `AdminUsersTable` UI)
- **Strictly Untouched:** `agent/*`, `hub/functions/mcp/*`, `hub/functions/ws/*`, `hub/public/manifest.webmanifest`, `globals.css` design tokens.

### Phase 05 Scope Lock — PWA Assets, Active-Agent Accuracy & Legacy Cleanup
- **Allowed Files:**
  - `hub/public/icons/icon-192.png`, `hub/public/icons/icon-512.png`, `hub/public/manifest.webmanifest`
  - `hub/do-worker/src/index.ts` (ONLY `handlePublicStatus` & `handleAdminStats` `isDeviceLiveActive` filtering)
  - Removal/cleanup of dead unused files (`hub/worker/*`, unused `hub/src/auth/{AuthContext.jsx,demoAuth.js,prodAuth.js,mode.js}` ONLY after verifying zero references; keep or relocate `authLogic.ts` + `authLogic.test.ts` cleanly)
  - Final `project/*` & `docs/*` documentation sync
- **Strictly Untouched:** All working UI components, auth/CSRF logic, agent protocol, MCP endpoint behavior.
