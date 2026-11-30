# 001 — Production Readiness Forensic Audit & Per-Phase Scope Lock (Baseline v3)

- **Baseline Reference:** `project/BASELINE.md` (v3 — `2026-11-30T09:19:00-08:00`)
- **Primary Evidence File:** `notes/2026-11-30-008-production-forensic-audit-report.md` (24 source-code-verified findings)
- **Rule:** Every single finding below is locked to exactly ONE phase. While executing a phase, **ONLY** files inside that phase's **Allowed Files** list may be modified. All other features, pages, layouts, design tokens, and working modules remain **100% untouched**.

---

## 1. Master Bug Register (`AUDIT-01` .. `AUDIT-24`)

| ID | Severity | Exact Source Location(s) | Verified Defect Summary | Locked Phase |
|---|---|---|---|---|
| `AUDIT-01` | **CRITICAL** | `hub/functions/_middleware.ts:312-315`, `hub/functions/ws/agent.ts:24-26` | `_middleware.ts` runs `new Response(response.body, response)` on `101 Switching Protocols`, crashing all `/ws/agent` upgrades on Cloudflare Pages with HTTP 500 | **Phase 01** |
| `AUDIT-02` | **CRITICAL** | `hub/functions/api/users/[[route]].ts:190-215`, `hub/do-worker/src/index.ts:3277-3330` | Pages Function sends `auth_mode`/`auth_type`/`redirect_uris` (snake_case), DO reads `authMode`/`authType`/`redirectUris` (camelCase) → all authenticated MCP clients silently forced to `no_auth` | **Phase 01** |
| `AUDIT-03` | **CRITICAL** | `agent/agent.py:200-216, 308-359` | Clean WS close (`1000`, `auth_failed`, `disconnect`/`kill`) exits `async for raw in ws:` cleanly without exception → bypasses backoff sleep → 0ms infinite reconnect spin-loop; backoff resets before `auth_ok` | **Phase 01** |
| `AUDIT-04` | **HIGH** | `server/authDb.mjs:2382-2387`, `hub/do-worker/src/index.ts:4026-4031` | OAuth `authorization_code` exchange skips `redirect_uri` check if `redirect_uri` is omitted | **Phase 02** |
| `AUDIT-05` | **HIGH** | `server/authDb.mjs:2495-2507`, `hub/do-worker/src/index.ts:4140-4155` | OAuth `refresh_token` grant skips `client_secret` authentication when omitted | **Phase 02** |
| `AUDIT-06` | **HIGH** | `hub/functions/api/oauth/register.ts:3-21`, `server/oauthRoutes.mjs:157-174`, `server/authDb.mjs:2124-2270`, `hub/do-worker/src/index.ts:3756-3887` | Unauthenticated/unbounded OAuth DCR DB row bloat + open redirect fallback when `redirect_uris` is empty + unvalidated `code_challenge_method` | **Phase 02** |
| `AUDIT-09` | **HIGH** | `hub/functions/api/oauth/authorize.ts:122-145`, `server/oauthRoutes.mjs:103-125`, `server/index.mjs:83-97`, `server/authRoutes.mjs:116-120` | OAuth consent POST form has no CSRF token; Node runs duplicate/inconsistent CSRF origin checks | **Phase 02** |
| `AUDIT-16` | **MEDIUM** | `server/index.mjs:200-246`, `hub/public/sw.js:29-39` | Unmatched `/.well-known/*` returns HTTP 200 HTML `index.html` on Node; `sw.js` does not bypass `/.well-known/` | **Phase 02** |
| `AUDIT-07` | **HIGH** | `server/workspaceRoutes.mjs:569-582`, `server/authDb.mjs:1551-1584` | Node admin Resume (`paused: false`) never sends `control: resume` to live agent and forces `status = 'offline'` | **Phase 03** |
| `AUDIT-08` | **HIGH** | `server/authRoutes.mjs:299-360` | Node exposes duplicate `/api/auth/users` CRUD routes that don't close WS on suspend/delete and don't exist on CF Pages | **Phase 03** |
| `AUDIT-11` | **HIGH** | `hub/do-worker/src/index.ts:1148-1154`, `server/authDb.mjs:1126-1128`, `agent/agent.py:174-175` | Local tray pause (`paused: true` / `agent_state: "paused"`) is ignored on heartbeat; both Hubs overwrite status back to `online` | **Phase 03** |
| `AUDIT-12` | **MEDIUM** | `hub/do-worker/src/index.ts:3033-3036`, `server/authDb.mjs:933-937` | Inverse orphan DB leaks on `adminDeleteUser` (DO misses `oauth_tokens`/`mcp_clients`; Node misses `command_logs`) | **Phase 03** |
| `AUDIT-13` | **MEDIUM** | `hub/do-worker/src/index.ts:2815-2885`, `server/authDb.mjs:896-910` | Suspending a user leaves `oauth_tokens` rows intact in both engines; DO ignores `password` reset | **Phase 03** |
| `AUDIT-14` | **MEDIUM** | `hub/do-worker/src/index.ts:1226-1239`, `server/wsAgent.mjs:140-150` | In-flight tool & file calls stall until 15–33s timeout when agent disconnects mid-call | **Phase 03** |
| `AUDIT-15` | **MEDIUM** | `server/wsAgent.mjs:46-50, 74-84, 361-405` | Node raw WS misses `auth_ok` on pre-auth upgrade, has no unauthenticated socket timeout, and lacks cumulative `_buffer`/`_fragments` size cap | **Phase 03** |
| `AUDIT-17` | **MEDIUM** | `hub/do-worker/src/index.ts:1245-1275, 1356-1373` | Cloudflare DO never prunes expired `sessions` or `oauth_tokens` rows automatically | **Phase 03** |
| `AUDIT-18` | **MEDIUM** | `hub/do-worker/src/index.ts:159, 2128, 2502-2523`, `server/workspaceRoutes.mjs:5`, `server/authDb.mjs:1166`, `hub/functions/api/users/[[route]].ts:278-308` | Divergent `CHUNK_CHAR_SIZE` (`262144` vs `48000`), fallback `max_devices` (`10` vs `100` vs `5`), missing DO `write_file` payload validation, missing `shell` on `/api/users/commands` | **Phase 03** |
| `AUDIT-10` | **HIGH** | `agent/agent.py:132-139`, `agent/tray.py:97, 142-144` | System tray "Quit" invokes `asyncio.get_running_loop()` from tray thread → swallowed `RuntimeError` → WS never closes | **Phase 04** |
| `AUDIT-19` | **MEDIUM** | `agent/tools.py:249-279, 304-325, 472-487` | `handle_file_chunk` skips completeness/empty-ID/size checks; `list_directory` caps per-dir instead of total; `write_file` skips `CircuitBreaker` & payload cap | **Phase 04** |
| `AUDIT-20` | **LOW** | `hub/src/pages/users/UserDevicesPage.jsx:42-44` | Ignores saved `getHubSettings().hubUrl` (hardcodes `window.location.origin`) | **Phase 05** |
| `AUDIT-21` | **LOW** | `hub/src/components/sections/PublicHome.jsx:113, 219` | Stale copy (`6 Built-In MCP Tools` instead of 7; legacy `/mcp/<deviceId>?token=` example) | **Phase 05** |
| `AUDIT-22` | **LOW** | `hub/src/components/layout/Sidebar.jsx:13`, `hub/src/components/layout/layout.css` | Mobile bottom nav slices `.slice(0, 5)`, hiding 6th item `/users/settings` | **Phase 05** |
| `AUDIT-23` | **LOW** | `hub/src/pages/admin/AdminLoginPage.jsx:12`, `hub/src/lib/auth.js` | Defaults to `"Admin Key"` tab even when `adminKeyConfigured === false` | **Phase 05** |
| `AUDIT-24` | **LOW** | `.env.example`, `package.json:12`, `hub/functions/_middleware.ts:151-180` | Missing `MCP_TOKEN_SECRET` in `.env.example`; root `npm test` runs only 2/8 test files & no `lint`; `_middleware.ts` runs redundant DO auth verify on MCP/Admin-Key Bearer routes | **Phase 05** |

---

## 2. Strict Per-Phase Scope Locks

### Phase 01 — Critical Production Showstoppers (`AUDIT-01`, `AUDIT-02`, `AUDIT-03`)
- **Allowed Code Files:**
  - `hub/functions/_middleware.ts` (WebSocket `101` passthrough ONLY)
  - `hub/do-worker/src/index.ts` (`createMcpClient` snake_case + camelCase normalization ONLY)
  - `hub/functions/api/users/[[route]].ts` (verify forwarded payload / tests if needed)
  - `agent/agent.py` (reconnect backoff on clean close + reset backoff on `auth_ok` ONLY)
  - `agent/test_agent.py` (add unit tests for `AUDIT-03`)
- **Strictly Untouched (Out of Scope):** All frontend UI pages/CSS, all OAuth routes, all Node server files, all Admin endpoints, `agent/tools.py`, `agent/tray.py`.

### Phase 02 — OAuth 2.0 Security, RFC Compliance & CSRF Hardening (`AUDIT-04`, `AUDIT-05`, `AUDIT-06`, `AUDIT-09`, `AUDIT-16`)
- **Allowed Code Files:**
  - `server/authDb.mjs` (OAuth DCR bounds/cleanup, `redirect_uri` strictness, `code_challenge_method` validation, `refresh_token` `client_secret` check)
  - `hub/do-worker/src/index.ts` (exact parity fixes for `AUDIT-04`, `AUDIT-05`, `AUDIT-06`)
  - `server/oauthRoutes.mjs` & `hub/functions/api/oauth/authorize.ts` (OAuth consent double-submit CSRF token + `HttpOnly` cookie check)
  - `server/index.mjs` & `server/authRoutes.mjs` (deduplicate CSRF check + `/.well-known/*` 404 JSON fallback)
  - `hub/public/sw.js` (`/.well-known/` bypass)
  - `server/authLogic.test.mjs` (add OAuth security & `/.well-known/*` 404 tests)
- **Strictly Untouched:** All frontend React UI components/pages, Python agent (`agent/*`), device/file/command workspace routes, `wsAgent.mjs`.

### Phase 03 — Backend Engine Parity, DB Integrity & WebSocket Reliability (`AUDIT-07`, `AUDIT-08`, `AUDIT-11`, `AUDIT-12`, `AUDIT-13`, `AUDIT-14`, `AUDIT-15`, `AUDIT-17`, `AUDIT-18`)
- **Allowed Code Files:**
  - `server/workspaceRoutes.mjs` (Admin resume control frame + `CHUNK_CHAR_SIZE` parity)
  - `server/authDb.mjs` (`adminKillDevice` live status, `recordDeviceHeartbeat` local pause, `adminDeleteUser` `command_logs` cleanup, `adminUpdateUser` `oauth_tokens` revoke, fallback `max_devices`)
  - `server/authRoutes.mjs` (remove or delegate duplicate `/api/auth/users` routes to canonical WS-disconnecting behavior)
  - `server/wsAgent.mjs` (fail-fast `pending` on disconnect, pre-auth `auth_ok`, unauthenticated socket timeout, cumulative `_buffer`/`_fragments` cap)
  - `hub/do-worker/src/index.ts` (local pause heartbeat sync, `adminDeleteUser` `oauth_tokens`/`mcp_clients` cleanup, `handleAdminUpdateUser` `oauth_tokens` revoke + optional `password` reset, fail-fast `pending` on `webSocketClose`, `alarm()` expired `sessions`/`oauth_tokens` sweep, `CHUNK_CHAR_SIZE` + fallback `max_devices` + `write_file` payload validation)
  - `hub/functions/api/users/[[route]].ts` (accept optional `shell` on `POST /api/users/commands`)
  - `server/authLogic.test.mjs` (add Phase 03 parity/WS/DB integrity tests)
- **Strictly Untouched:** All frontend React UI pages/sections/CSS, OAuth endpoints, Python agent (`agent/*`).

### Phase 04 — Python Desktop Agent Lifecycle & Tool Guardrails (`AUDIT-10`, `AUDIT-19`)
- **Allowed Code Files:**
  - `agent/agent.py` (store `self._loop` in `run()`, thread-safe `asyncio.run_coroutine_threadsafe` in `request_stop()`)
  - `agent/tools.py` (`handle_file_chunk` empty `transfer_id` check + `len(chunks) == total` check + cumulative transfer byte cap; `list_directory` global total entry cap; `write_file` `CircuitBreaker` check + max payload size cap)
  - `agent/test_agent.py` (add unit tests covering thread-safe quit, missing chunk rejection, empty `transfer_id`, `list_directory` total cap, and `write_file` breaker/size cap)
- **Strictly Untouched:** Entire `hub/` frontend/functions/do-worker and entire `server/` Node backend.

### Phase 05 — UI/UX Polish, Config Docs, Middleware Optimization & Full Test Harness (`AUDIT-20`, `AUDIT-21`, `AUDIT-22`, `AUDIT-23`, `AUDIT-24`)
- **Allowed Code Files:**
  - `hub/src/pages/users/UserDevicesPage.jsx` (`getHubSettings().hubUrl` support)
  - `hub/src/components/sections/PublicHome.jsx` (7 MCP tools + `/mcp/hub` + `/users/mcp-settings` accurate copy)
  - `hub/src/components/layout/Sidebar.jsx` & `hub/src/components/layout/layout.css` (ensure all 6 user tabs remain reachable on mobile cleanly while keeping UI freeze intact)
  - `hub/src/lib/auth.js` & `hub/src/pages/admin/AdminLoginPage.jsx` (expose `adminKeyConfigured`, smart default tab)
  - `.env.example` (document `MCP_TOKEN_SECRET`)
  - `package.json` (complete `npm test` running all JS/TS suites + `typecheck` / `lint` script)
  - `hub/functions/_middleware.ts` (skip redundant DO `/internal/auth/verify` on `/mcp/*` and `X-Admin-Key` requests where session cookie isn't present)
  - `docs/*` & `project/*` (final end-user & project encyclopedia sync)
- **Strictly Untouched:** Core UI design tokens (`globals.css` font/radius/shadow freeze), `agent/*`, OAuth/WS engine logic completed in Phases 01–04.
