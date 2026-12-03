# AxonDesk — Frozen Project Baseline (v4)

- **Baseline Freeze Timestamp:** 2026-12-03 (**Baseline v4** — synced 1-to-1 with 24-bug Deep Source-Code Forensic Audit `notes/2026-12-03-015-deep-forensic-audit-report.md`)
- **Baseline Tag / Milestone:** `3-Tier Scope Lock + Multi-Device Nicknames & Unified /mcp/hub + Universal Multi-Auth MCP Settings (/users/mcp-settings) + OAuth 2.0 PKCE/DCR/Discovery (Pre-Cycle-3 Remediation)`
- **Purpose:** Verified, zero-assumption production baseline matched 1-to-1 against all **24 source-code-verified bugs** (`BUG-01`..`BUG-24`) in `notes/2026-12-03-015-deep-forensic-audit-report.md` before starting **Cycle 3 Remediation (`Phase 01` → `Phase 05`)**.

---

## 1. Verified Build, Test & Runtime Health (Live Measured — 2026-12-03)

| Check | Exact Command | Measured Baseline v4 Result | Forensic Caveat |
|---|---|---|---|
| TypeScript + Node ESM Lint | `npm run lint` | **PASS** (0 errors across `hub/functions`, `hub/do-worker`, and all 7 `server/*.mjs` files) | `vite.config.js` & `hub/src/*` have no ESLint check |
| Full JS/TS Automated Test Suite (7 files) | `npm test` | **PASS** (**33 / 33** subtests: 8 TSX in `routingLogic.test.ts` & `authLogic.test.ts` + 25 Node subtests incl. Phase 01–04 regression suites) | Tests target Node `server/` & pure helpers; CF Pages Functions + `AxonHubDO` runtime HTTP handlers verified via `tsc` |
| Python Desktop Agent Unit Tests | `npm run test:agent` (`python3 -m unittest agent/test_agent.py -v`) | **PASS** (**22 / 22** passing in `2.18s`) | Network tests use mock sockets (`websockets` package missing in local Python env) |
| **Combined Verified Unit & Integration Tests** | `npm test && npm run test:agent` | **55 / 55 PASS (0 failures)** | All 5 Cycle-3 phases (`BUG-01`..`BUG-24`) verified |
| Production Frontend Bundle & Demo Exclusion | `npm run build` | **PASS** (`91 modules transformed`; CSS `21.85 kB`, JS `255.12 kB`) | `demoWorkspace.js` tree-shaken cleanly under `NODE_ENV=production` |
| UI Style Freeze Compliance | `grep -rnE "style=\{\{|<style|box-shadow" hub/src` | **PASS** (`0` inline styles/`<style>` in `pages/` & `sections/`; 1 reset rule `globals.css:127`) | Strict visual invariance locked across Cycle 3 |
| PWA Static Assets | `hub/public/{manifest.webmanifest,sw.js,_redirects,icons/icon-192.png,icons/icon-512.png}` | **PRESENT** (`axondesk-v5` precaches `/favicon.svg` & `/icons/icon-{192,512}.png` — `BUG-22` fixed) | Verified in Phase 05 |

---

## 2. Active Architecture & Exact File Map (Baseline v4)

### 2.1 Frontend React PWA (`hub/src/`)
- **Entry & Router:** `hub/index.html`, `hub/vite.config.js`, `hub/src/main.jsx`, `hub/src/App.jsx`, `hub/src/router/AppRouter.jsx`, `hub/src/lib/routingLogic.ts`
- **Global Design System (UI Freeze Contract):**
  - `hub/src/styles/globals.css` (`[data-theme="light"]`, `[data-theme="dark"]`, `"Segoe UI", system-ui, -apple-system, sans-serif`, weights `400`/`500`, `0` shadows, radius `2px`/`4px`)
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
- `hub/functions/_middleware.ts` (`335 lines`): CORS, CSRF, session/`ADMIN_KEY` extraction, route protection (`/api/users/*`, `/api/admin/*`, `/mcp/*`)
- `hub/functions/_lib/mcpHubServer.ts`: Shared MCP JSON-RPC server (7 Unified Hub tools / 6 Direct Device tools via `@modelcontextprotocol/sdk`)
- `hub/functions/ws/agent.ts`: `/ws/agent` WebSocket upgrade forwarder → `AxonHubDO /ws`
- `hub/functions/mcp/{hub.ts,[deviceId].ts,c/[clientId]/[secretSlug].ts}`: Unified Hub, Direct Device, and No-Auth Secret-URL MCP endpoints
- `hub/functions/api/{auth,users,admin}/[[route]].ts`: 3-tier REST APIs (incl. `POST /api/users/files` & `POST /api/users/files/pull` and allowlisted Zod validation on `POST /api/users/tools`)
- `hub/functions/api/oauth/{authorize.ts,register.ts,token.ts}` & `hub/functions/.well-known/{oauth-authorization-server.ts,oauth-protected-resource.ts}`: OAuth 2.0 PKCE, DCR & Discovery
- `hub/do-worker/src/index.ts` (`AxonHubDO`): Embedded SQLite + WebSocket Hibernation API

### 2.3 Standalone Node Production Server (`server/`)
- `server/index.mjs`, `server/authDb.mjs`, `server/authRoutes.mjs`, `server/workspaceRoutes.mjs`, `server/mcpRoutes.mjs` (official `@modelcontextprotocol/sdk` Streamable HTTP), `server/oauthRoutes.mjs`, `server/wsAgent.mjs`

### 2.4 Python Desktop Agent (`agent/`)
- `agent/agent.py`, `agent/tools.py`, `agent/guardrails.py`, `agent/tray.py`, `agent/build.bat`, `agent/requirements.txt`, `agent/config.example.json`, `agent/test_agent.py`

---

## 3. SQLite Database Schema (8 Tables — Cycle 3 Phase 01–04)

1. `users`: `id PK, name, email UNIQUE, password_hash, role, status, max_devices, mcp_token_hash, mcp_token_enc, created_at` (`active`, `updated_at` also present in Node `authDb.mjs`)
2. `sessions`: `token_hash PK, user_id, role, expires_at, created_at`
3. `devices`: `id PK, user_id, name, nickname, hostname, token_hash, status, os_info, cpu_percent, cpu_count, ram_percent, ram_used_mb, ram_total_mb, disk_total_gb, disk_free_gb, uptime_sec, last_seen, paused, created_at`
4. `command_logs`: `id PK AUTOINCREMENT, user_id, device_id, device_nickname, tool_name, summary, status, duration_ms, error_message, output, created_at`
5. `system_settings`: `key PK, value`
6. `mcp_clients`: `id PK, user_id, name, auth_mode, auth_type, secret_hash, secret_prefix, oauth_client_id, redirect_uris, status, last_used_at, created_at`
7. `oauth_tokens`: `code_or_token_hash PK, kind, client_id, user_id, code_challenge, code_challenge_method, redirect_uri, expires_at, created_at`
8. `rate_limits` (**added Phase 01**): `key PK, count, reset_at` (+ `idx_rate_limits_reset_at`, pruned opportunistically and in DO `alarm()`)

---

## 4. Reconciled Forensic Audit Baseline (24 Verified Bugs → 5 Scope-Locked Cycle-3 Phases)

Matched 1-to-1 against `notes/2026-12-03-015-deep-forensic-audit-report.md`:

| Phase | Scope-Locked Bugs | Severity Breakdown | Cycle 3 Status |
|---|---|---|---|
| **Phase 01** | `BUG-01`, `BUG-02`, `BUG-03`, `BUG-04`, `BUG-05`, `BUG-06` | **2 Critical, 4 High** | **Complete (`2026-12-03`)** |
| **Phase 02** | `BUG-07`, `BUG-08`, `BUG-09`, `BUG-14`, `BUG-18` | **2 High, 3 Medium** | **Complete (`2026-12-03`)** |
| **Phase 03** | `BUG-10`, `BUG-11`, `BUG-12`, `BUG-13`, `BUG-24` | **4 Medium, 1 Low** | **Complete (`2026-12-03`)** |
| **Phase 04** | `BUG-15`, `BUG-16`, `BUG-17`, `BUG-19` | **4 Medium** | **Complete (`2026-12-03`)** |
| **Phase 05** | `BUG-20`, `BUG-21`, `BUG-22`, `BUG-23` + Doc Sync | **4 Low** | **Complete (`2026-12-03` — All 5/5 Phases Done)** |

**Tracking Documents (Cycle 3 — Baseline v4 Hardening):**
- Deep Forensic Audit Report: `notes/2026-12-03-015-deep-forensic-audit-report.md`
- Baseline Freeze v4 Snapshot: `notes/2026-12-03-016-baseline-freeze-v4.md`
- `001` Audit & Scope Lock: `notes/2026-12-03-017-v4-production-audit-and-scope-lock.md`
- `002` Phase Roadmap & Patch Plan: `notes/2026-12-03-018-v4-phase-roadmap-and-patch-plan.md`
- `003` Phase Progress Log: `notes/2026-12-03-019-v4-phase-progress-log.md`
- `004` Error Handling Matrix: `notes/2026-12-03-020-v4-error-handling-matrix.md`
- Actual Feature Status Ledger: `notes/2026-12-03-021-v4-actual-feature-status.md`

---

## 5. Frozen Continuation Rules

1. **Strict Phase Scope Lock:** Only modify files listed in the active Phase's Scope Lock (`notes/2026-12-03-017-v4-production-audit-and-scope-lock.md`). Zero out-of-scope edits or unrequested UI refactors.
2. **UI Design Freeze:** Keep `"Segoe UI", system-ui, -apple-system, sans-serif`, weights `400`/`500`, `0` shadows, radius `<= 4px`, zero noise text, and zero inline `style={{}}` or `<style>` in `pages/` or `sections/`.
3. **Re-Audit & Sync After Every Phase:** After implementing a phase, verify only Scope-Locked files were modified, run `npm run lint && npm test && npm run test:agent && npm run build`, and update `notes/2026-12-03-019-v4-phase-progress-log.md`, `notes/2026-12-03-021-v4-actual-feature-status.md`, `project/BASELINE.md`, `project/MANIFEST.md`, and affected `docs/`/`project/` files in the same step.
4. **Sequential Phase Execution Gate:** Implement one phase at a time starting from **Phase 01**, strictly upon explicit user instruction.
