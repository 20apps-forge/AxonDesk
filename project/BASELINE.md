# AxonDesk — Frozen Project Baseline (v3)

- **Baseline Freeze Timestamp:** 2026-11-30T09:19:00-08:00 (**Baseline v3** — synced with 24-issue Full Source-Code Forensic Audit `notes/2026-11-30-008-production-forensic-audit-report.md`)
- **Baseline Tag / Milestone:** `3-Tier Scope Lock + Cycle 1 (Phases 01–05 Complete) + Multi-Device Nicknames & Unified /mcp/hub + Universal Multi-Auth MCP Settings (/users/mcp-settings) + OAuth 2.0 PKCE/DCR/Discovery`
- **Purpose:** Verified, zero-assumption production baseline matched 1-to-1 against the 24 verified findings in `notes/2026-11-30-008-production-forensic-audit-report.md` before starting Cycle 2 remediation (`Phase 01` → `Phase 05`).

---

## 1. Verified Build, Test & Runtime Health (Live Measured — 2026-11-30T09:19)

| Check | Exact Command | Measured Post-Phase-05 Result |
|---|---|---|
| TypeScript + Node Syntax Lint | `npm run lint` | **PASS** (0 errors across `hub/functions`, `hub/do-worker`, and all 7 `server/*.mjs` files) |
| Full JS/TS Automated Test Suite (7 files) | `npm test` | **PASS** (**30 / 30** passing: 8 TSX + 22 Node) |
| Python Desktop Agent Unit Tests | `npm run test:agent` (`python3 -m unittest agent/test_agent.py -v`) | **PASS** (**18 / 18** passing in 1.985s) |
| **Combined Verified Unit & Integration Tests** | All 8 test files (`npm test && npm run test:agent`) | **48 / 48 PASS (0 failures)** |
| Production Frontend Bundle & Demo Exclusion | `npm run build` | **PASS** (`hub/dist/` built in 1.30s; 0 demo symbols in bundle) |
| UI Freeze Compliance | `grep -rnE "style=\{\{|<style" hub/src/pages hub/src/components/sections` | **PASS** (0 inline styles / `<style>` in pages & sections) |
| PWA Static Assets | `hub/public/{manifest.webmanifest,sw.js,_redirects,icons/icon-192.png,icons/icon-512.png}` | **PASS** (`axondesk-v4` with `/.well-known/` bypass & real PNG icons) |

---

## 2. Active Architecture & Exact File Map (Baseline v3)

### 2.1 Frontend React PWA (`hub/src/`)
- **Entry & Router:** `hub/index.html`, `hub/src/main.jsx`, `hub/src/App.jsx`, `hub/src/router/AppRouter.jsx`, `hub/src/lib/routingLogic.ts`
- **Global Design System (UI Freeze Contract):**
  - `hub/src/styles/globals.css` (`[data-theme="light"]`, `[data-theme="dark"]`, Segoe UI stack, weights `400`/`500`, `0` shadows, radius `2px`/`4px`)
  - `hub/src/components/ui/`: `Badge.jsx`, `Button.jsx`, `Card.jsx`, `Dropzone.jsx`, `Form.jsx`, `Icon.jsx`, `Input.jsx`, `Modal.jsx`, `Section.jsx`, `Select.jsx`, `Table.jsx`, `Text.jsx`, `Toast.jsx`, `ui.css`, `index.js`
  - `hub/src/components/layout/`: `PublicLayout.jsx`, `UserLayout.jsx`, `AdminLayout.jsx`, `MainLayout.jsx`, `Navbar.jsx`, `Sidebar.jsx`, `Footer.jsx`, `layout.css`
- **Sections (`hub/src/components/sections/`):**
  - `PublicHome.jsx`, `DeviceList.jsx`, `McpEndpoints.jsx`, `McpClientsManager.jsx`, `FileTransfer.jsx`, `CommandLogs.jsx`, `AdminUsersTable.jsx`, `AdminFleetTable.jsx`, `AdminSettingsForm.jsx`
- **Pages (`hub/src/pages/`):**
  - `public/HomePage.jsx`, `NotFoundPage.jsx`
  - `users/`: `UserLoginPage.jsx`, `UserRegisterPage.jsx`, `UserDashboardPage.jsx`, `UserDevicesPage.jsx`, `UserMcpSettingsPage.jsx`, `UserFilesPage.jsx`, `UserLogsPage.jsx`, `UserSettingsPage.jsx`
  - `admin/`: `AdminSetupPage.jsx`, `AdminLoginPage.jsx`, `AdminDashboardPage.jsx`, `AdminUsersPage.jsx`, `AdminDevicesPage.jsx`, `AdminLogsPage.jsx`, `AdminSettingsPage.jsx`
- **Client Logic (`hub/src/lib/` & `hub/src/auth/`):**
  - `api.js`, `apiHelpers.js`, `auth.js`, `auth/authLogic.ts`, `demoWorkspace.js` (DEV-only), `deviceNickname.js`, `mcpClients.js`, `toast.js`, `cn.js`

### 2.2 Cloudflare Pages Edge Backend (`hub/functions/` + `hub/do-worker/`)
- `hub/functions/_middleware.ts`: CORS, CSRF, session/admin-key extraction, route protection (`/api/users/*`, `/api/admin/*`, `/mcp/*`)
- `hub/functions/_lib/mcpHubServer.ts`: Shared MCP JSON-RPC server (7 Unified Hub tools / 6 Direct Device tools)
- `hub/functions/ws/agent.ts`: `/ws/agent` WebSocket upgrade forwarder → `AxonHubDO /ws`
- `hub/functions/mcp/{hub.ts,[deviceId].ts,c/[clientId]/[secretSlug].ts}`: Unified Hub, Direct Device, and No-Auth Secret-URL MCP endpoints
- `hub/functions/api/{auth,users,admin}/[[route]].ts`: 3-tier REST APIs
- `hub/functions/api/oauth/{authorize.ts,register.ts,token.ts}` & `hub/functions/.well-known/{oauth-authorization-server.ts,oauth-protected-resource.ts}`: OAuth 2.0 PKCE, DCR & Discovery
- `hub/do-worker/src/index.ts` (`AxonHubDO`, 4,188 lines): Embedded SQLite + WebSocket Hibernation API

### 2.3 Standalone Node Production Server (`server/`)
- `server/index.mjs`, `server/authDb.mjs` (2,590 lines), `server/authRoutes.mjs`, `server/workspaceRoutes.mjs`, `server/mcpRoutes.mjs`, `server/oauthRoutes.mjs`, `server/wsAgent.mjs`

### 2.4 Python Desktop Agent (`agent/`)
- `agent/agent.py`, `agent/tools.py`, `agent/guardrails.py`, `agent/tray.py`, `agent/build.bat`, `agent/requirements.txt`, `agent/config.example.json`, `agent/test_agent.py`

---

## 3. SQLite Database Schema (7 Tables — Baseline v3)

1. `users`: `id, name, email UNIQUE, password_hash, role, status, max_devices, mcp_token_hash, mcp_token_enc, created_at` (+ `active`, `updated_at` in Node)
2. `sessions`: `token_hash PK, user_id, role, expires_at, created_at`
3. `devices`: `id PK, user_id, name, nickname, token_hash, status, os_info, cpu_percent, ram_percent, ram_used_mb, ram_total_mb, last_seen, paused, created_at`
4. `command_logs`: `id PK, user_id, device_id, device_nickname, tool_name, summary, status, duration_ms, error_message, output, created_at`
5. `mcp_clients`: `id PK, user_id, name, auth_mode, auth_type, secret_hash, secret_prefix, oauth_client_id, redirect_uris, status, last_used_at, created_at`
6. `oauth_tokens`: `code_or_token_hash PK, kind, client_id, user_id, code_challenge, code_challenge_method, redirect_uri, expires_at, created_at`
7. `system_settings`: `key PK, value`

---

## 4. Reconciled Forensic Audit Baseline (24 Verified Issues → 5 Scope-Locked Phases)

Matched 1-to-1 against `notes/2026-11-30-008-production-forensic-audit-report.md`:

| Phase | Scope-Locked Issues | Severity Breakdown | Status |
|---|---|---|---|
| **Phase 01** | `AUDIT-01`, `AUDIT-02`, `AUDIT-03` | 3 CRITICAL | **Completed (`2026-11-30T09:28`)** |
| **Phase 02** | `AUDIT-04`, `AUDIT-05`, `AUDIT-06`, `AUDIT-09`, `AUDIT-16` | 4 HIGH, 1 MEDIUM | **Completed (`2026-11-30T09:56`)** |
| **Phase 03** | `AUDIT-07`, `AUDIT-08`, `AUDIT-11`, `AUDIT-12`, `AUDIT-13`, `AUDIT-14`, `AUDIT-15`, `AUDIT-17`, `AUDIT-18` | 3 HIGH, 6 MEDIUM | **Completed (`2026-11-30T10:38`)** |
| **Phase 04** | `AUDIT-10`, `AUDIT-19` | 1 HIGH, 1 MEDIUM | **Completed (`2026-11-30T10:44`)** |
| **Phase 05** | `AUDIT-20`, `AUDIT-21`, `AUDIT-22`, `AUDIT-23`, `AUDIT-24` | 5 LOW | **Completed (`2026-11-30T10:49`) — ALL 5/5 COMPLETE** |

**Tracking Documents (Cycle 2 — v3 Production Hardening):**
- Forensic Audit Report: `notes/2026-11-30-008-production-forensic-audit-report.md`
- Baseline Freeze v3 Snapshot: `notes/2026-11-30-009-baseline-freeze-v3.md`
- `001` Audit & Scope Lock: `notes/2026-11-30-010-v3-production-audit-and-scope-lock.md`
- `002` Phase Roadmap & Patch Plan: `notes/2026-11-30-011-v3-phase-roadmap-and-patch-plan.md`
- `003` Phase Progress Log: `notes/2026-11-30-012-v3-phase-progress-log.md`
- `004` Error Handling Matrix: `notes/2026-11-30-013-v3-error-handling-matrix.md`
- Actual Feature Status Ledger: `notes/2026-11-30-014-v3-actual-feature-status.md`

---

## 5. Frozen Continuation Rules

1. **Strict Phase Scope Lock:** Only modify files listed in the active Phase's Scope Lock. Zero out-of-scope edits or unrequested UI refactors.
2. **UI Design Freeze:** Keep `"Segoe UI", system-ui, -apple-system, sans-serif`, weights `400`/`500`, `0` shadows, radius `<= 4px`, zero noise text, and zero inline `style={{}}` or `<style>` in `pages/` or `sections/`.
3. **Re-Audit After Every Phase:** After implementing a phase, re-audit every modified file against its Scope Lock, run targeted tests + typecheck/build, and update `notes/2026-11-30-012-v3-phase-progress-log.md`, `notes/2026-11-30-014-v3-actual-feature-status.md`, and `project/BASELINE.md`.
4. **Approval Gate:** Never start the next phase until the user explicitly pastes/sends the approval command.
