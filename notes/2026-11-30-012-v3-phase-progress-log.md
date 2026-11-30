# 003 — Phase Completion Ledger & Scope-Lock Tracker (Baseline v3)

- **Baseline Reference:** `project/BASELINE.md` (v3 — `2026-11-30T09:19:00-08:00`)
- **Roadmap Reference:** `notes/2026-11-30-011-v3-phase-roadmap-and-patch-plan.md`
- **Overall Progress:** **`5 / 5` Phases Completed** | **`0 / 5` Phases Remaining** | **`24 / 24` Audit Issues Resolved (100% Production Ready)**

---

## 1. Master Phase Status Overview

| Phase | Target Issues | Scope-Locked Files | Status | Completed At | Re-Audit & Tests | Out-of-Scope Changes |
|---|---|---|---|---|---|---|
| **Phase 01** — Critical Production Showstoppers | `AUDIT-01`, `AUDIT-02`, `AUDIT-03` | `hub/functions/_middleware.ts`, `hub/do-worker/src/index.ts`, `agent/agent.py`, `agent/test_agent.py` | **COMPLETED** | 2026-11-30T09:28 | PASS (`typecheck` 0 errors, `14/14` agent tests, `compile_applet`) | **NONE** |
| **Phase 02** — OAuth 2.0 Security, RFC & CSRF Hardening | `AUDIT-04`, `AUDIT-05`, `AUDIT-06`, `AUDIT-09`, `AUDIT-16` | `server/authDb.mjs`, `hub/do-worker/src/index.ts`, `hub/functions/api/oauth/register.ts`, `server/oauthRoutes.mjs`, `hub/functions/api/oauth/authorize.ts`, `server/index.mjs`, `server/authRoutes.mjs`, `hub/public/sw.js`, `server/authLogic.test.mjs` | **COMPLETED** | 2026-11-30T09:56 | PASS (`typecheck` 0 errors, `7/7` authLogic tests, `compile_applet`) | **NONE** |
| **Phase 03** — Backend Engine Parity, DB Integrity & WS Reliability | `AUDIT-07`, `AUDIT-08`, `AUDIT-11`, `AUDIT-12`, `AUDIT-13`, `AUDIT-14`, `AUDIT-15`, `AUDIT-17`, `AUDIT-18` | `server/workspaceRoutes.mjs`, `server/authDb.mjs`, `server/authRoutes.mjs`, `server/wsAgent.mjs`, `hub/do-worker/src/index.ts`, `hub/functions/api/users/[[route]].ts`, `server/authLogic.test.mjs` | **COMPLETED** | 2026-11-30T10:38 | PASS (`typecheck` 0 errors, `8/8` authLogic tests, `compile_applet`) | **NONE** |
| **Phase 04** — Python Desktop Agent Lifecycle & Guardrails | `AUDIT-10`, `AUDIT-19` | `agent/agent.py`, `agent/tools.py`, `agent/test_agent.py` | **COMPLETED** | 2026-11-30T10:44 | PASS (`18/18` agent tests, `compile_applet`) | **NONE** |
| **Phase 05** — UI/UX Polish, Config, Perf & Full Regression | `AUDIT-20`, `AUDIT-21`, `AUDIT-22`, `AUDIT-23`, `AUDIT-24` | `hub/src/pages/users/UserDevicesPage.jsx`, `hub/src/components/sections/PublicHome.jsx`, `hub/src/components/layout/{Sidebar.jsx,layout.css}`, `hub/src/lib/auth.js`, `hub/src/pages/admin/AdminLoginPage.jsx`, `.env.example`, `package.json`, `hub/functions/_middleware.ts`, `docs/*`, `project/*` | **COMPLETED** | 2026-11-30T10:49 | PASS (`48/48` tests, `lint` 0 errors, `vite build`, Playwright desktop+mobile+dark PASS, `compile_applet` + `lint_applet`) | **NONE** |

---

## 2. How Scope-Lock Enforcement Works On Every Phase

Before closing ANY phase, the following 5-point mandatory check MUST pass and be logged below:
1. **File Diff Check:** Confirm every modified source file is inside the Phase's **Allowed Code Files** list in `notes/2026-11-30-010-v3-production-audit-and-scope-lock.md`.
2. **Untouched Features Proof:** Explicitly verify & report whether any unrelated UI, route, API, or agent behavior was modified (expected: **NO**).
3. **Code Re-Audit:** Re-read every patched block line-by-line to confirm zero regressions, zero missing edge cases, and zero unhandled errors.
4. **Automated Verification:** Run phase-specific unit tests + `npm --prefix hub run typecheck` (+ `vite build` & browser verification when UI/edge changes).
5. **Docs & Ledger Sync:** Update this file (`012`), Actual Feature Status (`014`), `project/BASELINE.md`, `project/MANIFEST.md` (and `docs/` if user-facing) BEFORE asking for next-phase approval.

---

## 3. Detailed Phase Execution Logs

### Phase 01 Log — **COMPLETED (`2026-11-30T09:28`)**
- **Completed Updates (Strictly Within Scope Lock):**
  1. **`AUDIT-01` (`hub/functions/_middleware.ts:313-318`):** Added `101 Switching Protocols` / `response.webSocket` passthrough before `new Response(response.body, response)` so `/ws/agent` upgrades on Cloudflare Pages succeed without HTTP 500 `RangeError`.
  2. **`AUDIT-02` (`hub/do-worker/src/index.ts:3277-3332`):** Normalized both camelCase (`authMode`, `authType`, `redirectUris`) and snake_case (`auth_mode`, `auth_type`, `redirect_uris`) with empty-string fallback safety so Cloudflare Pages `POST /api/users/mcp-clients` accurately creates `no_auth`, `bearer`, `oauth2`, `api_key`, and `query_token` clients.
  3. **`AUDIT-03` (`agent/agent.py:115, 185, 302-368` + `agent/test_agent.py`):** Moved reconnect `self._backoff` onto `AxonAgent`, reset it strictly on `auth_ok` (not on WS connect), and applied exponential backoff sleep + close-code logging on clean WebSocket closures (`1000`, `4001`, `auth_failed`, `disconnect`/`kill`). Added `test_clean_close_exponential_backoff_and_auth_ok_reset`.
- **Scope-Lock Re-Audit Result:** Checked all 4 modified source files (`_middleware.ts`, `do-worker/src/index.ts`, `agent.py`, `test_agent.py`) + verified `users/[[route]].ts` `PATCH`/`rotate`/`DELETE` contracts. Refined `??` → `||` for empty-string fallback safety. **Zero out-of-scope UI, route, OAuth, or Node server files modified.**
- **Verification Proof:** `npm --prefix hub run typecheck` PASS (0 errors); `python3 -m unittest agent/test_agent.py -v` **14 / 14 PASS**; `compile_applet` PASS.
- **Remaining Phases After Phase 01:** `4` (`Phase 02`, `Phase 03`, `Phase 04`, `Phase 05`)
- **Next Phase Preview (`Phase 02`):** OAuth 2.0 `redirect_uri` & `refresh_token` secret strictness, DCR abuse cap & cleanup, OAuth consent CSRF token, Node CSRF deduplication, `/.well-known/*` 404 JSON + SW bypass.

### Phase 02 Log — **COMPLETED (`2026-11-30T09:56`)**
- **Completed Updates (Strictly Within Scope Lock):**
  1. **`AUDIT-04` (`server/authDb.mjs`, `hub/do-worker/src/index.ts`):** Enforced mandatory exact `redirect_uri` matching on `authorization_code` token exchange whenever `tok.redirect_uri` is recorded (rejecting omitted/mismatched `redirect_uri` with `400 invalid_grant`), and failed closed on empty registered `redirect_uris` during `oauthClientLookup` and `oauthIssueCode`.
  2. **`AUDIT-05` (`server/authDb.mjs`, `hub/do-worker/src/index.ts`):** Enforced mandatory `client_secret` validation on `refresh_token` grant for all confidential OAuth clients (`client.secret_hash` non-empty -> `401 invalid_client`), while supporting public PKCE-only clients (`token_endpoint_auth_method: "none"`, `secret_hash: ""`, blocking `client_credentials` and requiring PKCE `code_challenge`).
  3. **`AUDIT-06` (`server/authDb.mjs`, `server/oauthRoutes.mjs`, `hub/functions/api/oauth/register.ts`, `hub/do-worker/src/index.ts`):** Added per-IP rate limiting (`20` req / `15` min -> `429`), 24h stale unbound DCR pruning, and 100-row unbound DCR cap (`429`) on anonymous `/api/oauth/register`; rejected unsupported `code_challenge_method` (must be `S256` or `plain`) on GET/POST `/authorize` and code issuance.
  4. **`AUDIT-09` (`server/oauthRoutes.mjs`, `hub/functions/api/oauth/authorize.ts`, `server/index.mjs`, `server/authRoutes.mjs`):** Added cryptographic double-submit CSRF cookie (`axondesk_oauth_csrf`, `HttpOnly; SameSite=Lax; Path=/api/oauth/authorize; Max-Age=600`) + hidden `csrf_token` field verified in constant time on `POST /api/oauth/authorize` (`403` on missing/mismatch) and cleared on redirect; deduplicated `/api/auth/*` CSRF middleware via `skipCsrfGuard: true` while forwarding `getAllowedOrigins`.
  5. **`AUDIT-16` (`server/index.mjs`, `hub/public/sw.js`):** Added `app.all("/.well-known/*", 404 JSON)` fallback before the SPA wildcard in `server/index.mjs` and bumped `sw.js` cache to `axondesk-v4` with `url.pathname.startsWith("/.well-known/")` bypass.
- **Scope-Lock Re-Audit Result:** Re-audited every modified OAuth method across Node and DO line-by-line; refined `server/index.mjs` `/api/oauth/authorize` check so cross-origin `Origin` headers are rejected with `403` while cookie-authenticated HTML forms with stripped `Origin` still flow to the cryptographic double-submit CSRF verification; expanded `server/authLogic.test.mjs` with cookie-session form POST CSRF coverage. **Zero out-of-scope UI, CSS, agent, or workspace/WS files modified.**
- **Verification Proof:** `npm --prefix hub run typecheck` PASS (0 errors); `node --test server/authLogic.test.mjs` **7 / 7 PASS** (including full Phase 02 Security test suite); `compile_applet` PASS.
- **Remaining Phases After Phase 02:** `3` (`Phase 03`, `Phase 04`, `Phase 05`)
- **Next Phase Preview (`Phase 03`):** Node ↔ Cloudflare DO backend parity — Admin Resume (`AUDIT-07`), local tray pause sync (`AUDIT-11`), DB cascade cleanup & user delete/suspend/password-reset parity (`AUDIT-08`, `AUDIT-12`, `AUDIT-13`, `AUDIT-17`), fail-fast WS disconnect + hardened Node WS broker + upload/tool validation parity (`AUDIT-14`, `AUDIT-15`, `AUDIT-18`).

### Phase 03 Log — **COMPLETED (`2026-11-30T10:38`)**
- **Completed Updates (Strictly Within Scope Lock):**
  1. **`AUDIT-07` (`server/workspaceRoutes.mjs`, `server/authDb.mjs`):** Node admin resume (`paused: false`) now sends `{ type: "control", action: "resume" }` to live sockets, passes `hasLiveSocket` to `adminKillDevice`, and preserves `status: "online"` when connected.
  2. **`AUDIT-08` (`server/authDb.mjs`, `server/wsAgent.mjs`, `server/authRoutes.mjs`):** Registered automatic `setOnDevicesRevoked` hook from `createAgentBroker` + optional `closeDeviceSockets` callback in `authRoutes.mjs` so suspending/deleting a user via `/api/auth/users/:id` or `/api/admin/users/:id` immediately closes live device WebSockets with code `4003`.
  3. **`AUDIT-11` (`server/authDb.mjs`, `hub/do-worker/src/index.ts`):** Heartbeat handler in both engines now honors local tray pause (`msg.paused === true || rawState === "paused"`), keeping Hub UI status `"paused"` instead of overwriting it to `"online"`.
  4. **`AUDIT-12` & `AUDIT-13` (`server/authDb.mjs`, `hub/do-worker/src/index.ts`):** Unified full cascade deletion on `adminDeleteUser` (Node now deletes `command_logs`; DO now deletes `oauth_tokens` and `mcp_clients`). Both engines now revoke `oauth_tokens` on user suspension, and DO `handleAdminUpdateUser` now supports optional PBKDF2-SHA256 `password` reset (8–128 chars) + strict `max_devices` validation.
  5. **`AUDIT-14` (`server/wsAgent.mjs`, `hub/do-worker/src/index.ts`):** Added `pendingDevice` tracking so when a device's last live socket disconnects mid-call, all in-flight tool/file requests fail fast immediately with `DeviceDisconnected: Agent disconnected before completing request.` instead of stalling 15–33s.
  6. **`AUDIT-15` (`server/wsAgent.mjs`):** Added immediate `auth_ok` (with guardrails) on pre-auth `?token=` WS upgrades, 10-second unauthenticated socket timeout (`4008`), cumulative 16 MB `_buffer`/`_fragments` cap (`1009`), closed-socket `data` guard, and RFC 6455 interleaved fragment protocol guard (`1002`).
  7. **`AUDIT-17` (`hub/do-worker/src/index.ts`):** Added expired `sessions` pruning on `issueSession` (+ cleanup alarm scheduling) and expired `sessions` + `oauth_tokens` sweep inside `alarm()`.
  8. **`AUDIT-18` (`server/workspaceRoutes.mjs`, `server/authDb.mjs`, `hub/do-worker/src/index.ts`, `hub/functions/api/users/[[route]].ts`):** Unified `CHUNK_CHAR_SIZE = 65_536`, aligned missing-owner fallback `max_devices = 5`, added `write_file` payload validation (`400`) in `AxonHubDO.handleToolCall`, and added optional `shell: "auto" | "powershell"` support to Cloudflare Pages `POST /api/users/commands`.
- **Scope-Lock Re-Audit Result:** Re-audited all 7 modified Phase 03 files + discovered & fixed RFC 6455 interleaved-fragment reset and post-close `data` buffering inside `server/wsAgent.mjs` during live TCP WebSocket testing. **Zero out-of-scope UI, CSS, agent, or OAuth files modified.**
- **Verification Proof:** `npm --prefix hub run typecheck` PASS (0 errors); `node --test server/authLogic.test.mjs` **8 / 8 PASS** (including live TCP WS tests for pre-auth `auth_ok`, local pause, admin resume, fail-fast disconnect, `4008` timeout, `1009` 17 MB cap, `/api/auth/users/:id` WS+OAuth revocation, `command_logs` cascade, and fallback quota); `compile_applet` PASS.
- **Remaining Phases After Phase 03:** `2` (`Phase 04`, `Phase 05`)
- **Next Phase Preview (`Phase 04`):** Python Desktop Agent (`agent/agent.py`, `agent/tools.py`, `agent/test_agent.py`) — thread-safe tray Quit (`AUDIT-10`) + file chunk completeness/empty-ID/10 MB cap, recursive `list_directory` total cap, and `write_file` CircuitBreaker & 5 MB payload cap (`AUDIT-19`).

### Phase 04 Log — **COMPLETED (`2026-11-30T10:44`)**
- **Completed Updates (Strictly Within Scope Lock):**
  1. **`AUDIT-10` (`agent/agent.py`):** Stored running asyncio loop (`self._loop`) and active reconnect sleep task (`self._sleep_task`) in `AxonAgent.run()` (cleaned up in `finally:`), updated `request_stop()` to dispatch `ws.close()` and backoff-sleep cancellation safely onto the asyncio event loop via `loop.call_soon_threadsafe(...)` (with in-loop fallback for direct control-frame tests), and closed the connect-handshake race window (`if self.stopping: break`).
  2. **`AUDIT-19` (`agent/tools.py`):**
     - `write_file`: Added `HardwareGuardrails.breaker.check()` (`CircuitBreakerTriggered`) + strict `MAX_WRITE_BYTES = 5 MB` payload cap on both UTF-8 text and base64 inputs (checked before `mkdir`/disk write).
     - `list_directory`: Added global `MAX_TOTAL_DIR_ENTRIES = 500` recursive walk cap + early return once truncated to eliminate `100^5` response explosions.
     - `handle_file_chunk`: Enforced non-empty trimmed `transfer_id`, valid `total >= 1` & `0 <= seq < total`, consistent `total` per transfer, cumulative `MAX_TRANSFER_BYTES = 10 MB` cap (both base64-char and decoded-byte checks), full `0..total-1` chunk completeness verification on final chunk, safe `seq`/`total` parsing inside `try:`, and guarded `_transfers.pop()` only for non-empty IDs.
  3. **Tests (`agent/test_agent.py`):** Added 4 comprehensive tests (`test_request_stop_from_background_thread_closes_ws_and_exits` covering both active WS & reconnect backoff cancellation, `test_write_file_circuit_breaker_and_payload_size_cap`, `test_list_directory_global_recursive_entry_cap`, and `test_file_chunk_rejects_empty_id_missing_chunks_and_oversized_transfer`).
- **Scope-Lock Re-Audit Result:** Re-audited all 3 modified Phase 04 files (`agent/agent.py`, `agent/tools.py`, `agent/test_agent.py`); caught & fixed two real edge cases during re-audit (connect-handshake `self.stopping` race window in `agent.py` and safe `seq`/`total` parsing inside `try:` in `tools.py`). **Zero out-of-scope `hub/*` UI/Edge/DO or `server/*` files modified.**
- **Verification Proof:** `python3 -m unittest agent/test_agent.py -v` **18 / 18 PASS** (`2.009s`); `compile_applet` PASS.
- **Remaining Phases After Phase 04:** `1` (`Phase 05` — Final Phase)
- **Next Phase Preview (`Phase 05`):** Final polish, config, perf & full regression — custom `hubUrl` in `UserDevicesPage` (`AUDIT-20`), accurate 7-tool `/mcp/hub` landing copy + 6-item mobile bottom nav (`AUDIT-21`), smart `AdminLoginPage` tab + `sessionStorage` `ADMIN_KEY` (`AUDIT-22`), `.env.example` `MCP_TOKEN_SECRET` + single-DO `_middleware.ts` (`AUDIT-23`), root `npm test` (all 8 test suites) + `lint` script (`AUDIT-24`), plus full Playwright UI verification & final docs sync.

### Phase 05 Log — **COMPLETED (`2026-11-30T10:49`) — ALL 5 / 5 PHASES COMPLETE**
- **Completed Updates (Strictly Within Scope Lock):**
  1. **`AUDIT-20` (`hub/src/pages/users/UserDevicesPage.jsx`):** Imported `getHubSettings` from `../../lib/api` and derived `origin` / `wsProto` / `host` from saved custom `hubUrl` with `window.location.origin` fallback, matching `McpClientsManager.jsx`.
  2. **`AUDIT-21` (`hub/src/components/sections/PublicHome.jsx`):** Updated capabilities badge to `"7 Built-In MCP Tools"`, aligned Multi-Device Edge Hub description with nickname-routed `/mcp/hub`, and updated Step 03 Quickstart copy to reference `/mcp/hub` + `/users/mcp-settings`.
  3. **`AUDIT-22` (`hub/src/components/layout/Sidebar.jsx`, `hub/src/components/layout/layout.css`):** Expanded mobile bottom navigation from 5 to 6 items (`items.slice(0, 6)`) with compact flex/min-width (`54px`) + `overflow-x: auto` so all 6 user tabs (`Home`, `Devices`, `MCP`, `Files`, `Logs`, `Settings`) fit cleanly on `390px` screens with zero overflow and full UI Freeze compliance.
  4. **`AUDIT-23` (`hub/src/lib/auth.js`, `hub/src/pages/admin/AdminLoginPage.jsx`):** Exposed `adminKeyConfigured` from `/api/auth/status` in `AuthProvider` and defaulted `AdminLoginPage` to `"account"` tab whenever `adminKeyConfigured === false` (while respecting explicit manual tab switches).
  5. **`AUDIT-24` (`.env.example`, `package.json`, `hub/functions/_middleware.ts`):** Documented `MCP_TOKEN_SECRET` in `.env.example`; upgraded root `package.json` with full `npm test` (all 7 JS/TS test files), `npm run test:agent` (Python suite), `npm run typecheck`, and `npm run lint`; gated `_middleware.ts` `DO /internal/auth/verify` to web-session `/api/*` routes only (eliminating redundant DO round-trips on `/mcp/*`, `/ws/*`, static assets, `/api/oauth/token`, and public status).
- **Scope-Lock Re-Audit & Full Regression Result:**
  - `npm test`: **30 / 30 PASS** (8 TSX + 22 Node tests across all 7 JS/TS test suites)
  - `npm run test:agent`: **18 / 18 PASS** (`1.985s`)
  - **Combined Automated Suite:** **48 / 48 PASS (0 failures)**
  - `npm run lint`: **PASS** (`tsc` 0 errors on `hub/functions` + `hub/do-worker`, `node --check` 0 errors on all 7 `server/*.mjs` files)
  - `npm run build` (`vite build`): **PASS** (`1.30s`), zero inline styles/tags (`UI_FREEZE_ZERO_INLINE_STYLES_OK`), zero demo code in `hub/dist/` (`ZERO_DEMO_IN_PROD_BUNDLE_OK`)
  - **Live Playwright Verification (`chromium`):** Desktop `1440×900` `/` verified `7 Built-In MCP Tools`, `/mcp/hub`, `boxShadow === "none"`, Segoe UI font; `/users/devices` verified custom `axondesk.hubUrl` → `wss://custom-hub.example.com/ws/agent` & `https://custom-hub.example.com/mcp/...`; Mobile `390×844` Light & Dark verified all 6 bottom-nav tabs (`navScrollWidth: 390 === navClientWidth: 390`, zero overflow, identical geometry across themes); `/users/mcp-settings` reload persistence verified; **0 console errors / 0 warnings**.
- **Out-of-Scope Changes:** **NONE**
- **Remaining Phases:** **`0` — Cycle 2 Production Hardening Complete!**
