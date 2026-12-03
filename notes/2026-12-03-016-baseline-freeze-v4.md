# Baseline Freeze v4 Snapshot (`2026-12-03`)

- **Frozen At:** 2026-12-03
- **Baseline Identifier:** `AxonDesk Baseline v4 (Pre-Cycle-3 Remediation)`
- **Source Forensic Audit:** `notes/2026-12-03-015-deep-forensic-audit-report.md`
- **Canonical Project Baseline:** `project/BASELINE.md`
- **Purpose:** Lock an exact, verifiable snapshot of the current codebase, build/test metrics, SQLite schemas, and documentation deltas prior to executing Cycle-3 remediation (`Phase 01` → `Phase 05`).

---

## 1. Live Measured Test, Lint & Build Health

| Verification Gate | Command | Output Summary | Caveats Recorded |
|---|---|---|---|
| TypeScript & ESM Syntax Lint | `npm run lint` | **PASS** (exit 0) | Checks `hub/functions` + `hub/do-worker` (`tsc --noEmit`) + 7 `server/*.mjs` (`node --check`); excludes `hub/src/*` & `hub/vite.config.js` |
| JS/TS Automated Test Suite | `npm test` | **PASS** (**30 / 30** passing) | 8 TSX tests (`authLogic.test.ts`, `routingLogic.test.ts`) + 22 Node subtests (`server/authLogic.test.mjs`, `apiHelpers.test.mjs`, `demoWorkspace.test.mjs`, `deviceNickname.test.mjs`, `mcpClients.test.mjs`); CF Edge & DO runtime HTTP routes not unit-tested |
| Python Agent Unit Tests | `npm run test:agent` | **PASS** (**18 / 18** in `1.978s`) | Network tests use mocks (`websockets` not installed in container Python env) |
| Production Frontend Bundle | `npm run build` | **PASS** (`91 modules`, `1.28s`) | `dist/index.html 0.89 kB`, CSS `21.85 kB`, JS `247.41 kB`; `demoWorkspace.js` excluded cleanly |
| UI Design Freeze Scan | `grep -rnE 'style=\{\{|<style|box-shadow' hub/src` | **PASS** (1 reset match) | `hub/src/styles/globals.css:127` (`box-shadow: none !important;`); zero inline styles in `pages/` & `sections/` |

---

## 2. Exact Baseline Codebase Inventory

| Layer | Root Paths | Verified Line Counts / Key Modules |
|---|---|---|
| **Frontend PWA** | `hub/src/`, `hub/public/`, `hub/index.html`, `hub/vite.config.js` | `15` UI primitives (`components/ui/*`), `8` layout files, `9` sections, `17` pages, `api.js`, `auth.js`, `demoWorkspace.js` (DEV only), `sw.js` (`axondesk-v4`), `_redirects` |
| **Cloudflare Edge** | `hub/functions/` | `_middleware.ts` (`335`), `_lib/mcpHubServer.ts`, `api/{auth,users,admin}/[[route]].ts`, `api/oauth/{authorize,register,token}.ts`, `.well-known/*`, `mcp/{hub,[deviceId],c/[clientId]/[secretSlug]}.ts`, `ws/agent.ts` |
| **Durable Object** | `hub/do-worker/src/index.ts` | **`4,369` lines** (`AxonHubDO` class with DO embedded SQLite + WS Hibernation API) |
| **Node Standalone Hub** | `server/` | `index.mjs`, `authDb.mjs` (**`2,684` lines**), `authRoutes.mjs`, `workspaceRoutes.mjs`, `mcpRoutes.mjs`, `oauthRoutes.mjs`, `wsAgent.mjs` (`519` lines) |
| **Python Desktop Agent** | `agent/` | `agent.py` (`434`), `tools.py`, `guardrails.py`, `tray.py`, `requirements.txt`, `build.bat`, `test_agent.py` (`18` tests) |

---

## 3. SQLite Schema Snapshot (7 Active Tables)

Verified directly in `hub/do-worker/src/index.ts:549-644` and `server/authDb.mjs`:

1. `users` (`id`, `name`, `email`, `password_hash`, `role`, `status`, `max_devices`, `mcp_token_hash`, `mcp_token_enc`, `created_at` + Node `active`, `updated_at`)
2. `sessions` (`token_hash`, `user_id`, `role`, `expires_at`, `created_at`)
3. `devices` (`id`, `user_id`, `name`, `nickname`, `token_hash`, `status`, `os_info`, `cpu_percent`, `ram_percent`, `ram_used_mb`, `ram_total_mb`, `last_seen`, `paused`, `created_at`)
4. `command_logs` (`id`, `user_id`, `device_id`, `device_nickname`, `tool_name`, `summary`, `status`, `duration_ms`, `error_message`, `output`, `created_at`)
5. `system_settings` (`key`, `value`)
6. `mcp_clients` (`id`, `user_id`, `name`, `auth_mode`, `auth_type`, `secret_hash`, `secret_prefix`, `oauth_client_id`, `redirect_uris`, `status`, `last_used_at`, `created_at`)
7. `oauth_tokens` (`code_or_token_hash`, `kind`, `client_id`, `user_id`, `code_challenge`, `code_challenge_method`, `redirect_uri`, `expires_at`, `created_at`)

---

## 4. Baseline v4 Reconciliation vs Prior Claims

Baseline v4 corrects four documentation inaccuracies uncovered by the forensic audit (`notes/2026-12-03-015-deep-forensic-audit-report.md` §3):
1. `project/BASELINE.md` previously claimed Cycle-2 Phases `01`–`05` were `ALL 5/5 COMPLETE`, whereas **24 verified production bugs** (`BUG-01`..`BUG-24`) remain open in source code.
2. Previous line counts (`4,188` and `2,590`) were stale vs actual `4,369` (`do-worker`) and `2,684` (`authDb.mjs`).
3. `MEMORY.md` still cited deleted `hub/worker/` and stale `13/13` agent tests instead of `hub/functions/` + `hub/do-worker/` + `server/` + `18/18` tests.
4. `project/ARCHITECTURE.md` still documented `read_file.max_lines`, `oauth_tokens.consumed`, `op: "pull"` + SHA-256, and `10s/30s` circuit-breaker recovery that do not match current implementation (`read_file.length`, row-delete `oauth_tokens`, push-only file chunks, single-sample circuit breaker).

---

## 5. Frozen Cycle-3 Tracking Index

- **Master Audit:** `notes/2026-12-03-015-deep-forensic-audit-report.md`
- **Freeze Snapshot (this file):** `notes/2026-12-03-016-baseline-freeze-v4.md`
- **001 Scope Lock & Forensic Register:** `notes/2026-12-03-017-v4-production-audit-and-scope-lock.md`
- **002 Phase Roadmap & Exact Code Patches:** `notes/2026-12-03-018-v4-phase-roadmap-and-patch-plan.md`
- **003 Phase Progress Ledger:** `notes/2026-12-03-019-v4-phase-progress-log.md`
- **004 Error Handling Matrix:** `notes/2026-12-03-020-v4-error-handling-matrix.md`
- **Actual Feature Status Matrix:** `notes/2026-12-03-021-v4-actual-feature-status.md`
