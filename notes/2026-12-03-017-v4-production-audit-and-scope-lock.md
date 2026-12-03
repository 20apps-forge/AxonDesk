# 001 — v4 Forensic Production Audit & Strict Per-Phase Scope Lock

- **Baseline Reference:** Baseline v4 (`2026-12-03`)
- **Audit Source:** `notes/2026-12-03-015-deep-forensic-audit-report.md` (`24` verified bugs)
- **Total Remediation Phases:** `5` (**0 Critical/High security holes may remain unaddressed after Phase 01–02**)
- **Purpose:** Lock exact bug-to-phase ownership, exact file/function edit boundaries (**Allowed Files** vs **Forbidden Out-of-Scope Files**), and strict **UI Design Freeze** invariants so Cycle-3 bug fixes never break existing working modules or styles.

---

## 1. Master 24-Bug Register Mapped to Cycle-3 Phases

| Bug ID | Severity | Verified Summary | Exact Primary Source Locations | Assigned Phase |
|---|---|---|---|---|
| `BUG-01` | **CRITICAL** | OAuth `authorization_code` allows omitting `client_secret` when `code_challenge` is present and omitting `client_id` completely | `hub/do-worker/src/index.ts:4188, 4211-4241`; `server/authDb.mjs:2460, 2483-2508`; `hub/functions/api/oauth/token.ts` | **Phase 01** |
| `BUG-02` | **CRITICAL** | Virtual `"admin-key"` session allowed on `/api/users/*`, creating orphan `"admin-key"` devices and 404/400 workspace failures | `hub/functions/_middleware.ts:189-198`; `server/index.mjs:124-128`; `hub/do-worker/src/index.ts:2151-2153`; `server/authDb.mjs:1192-1193`; `hub/src/components/layout/Navbar.jsx:152` | **Phase 01** |
| `BUG-03` | **HIGH** | CF Pages `_middleware.ts` blocks native HTML `<form method="POST">` on `/api/oauth/authorize` lacking `Origin` & `X-Requested-With` | `hub/functions/_middleware.ts:48, 59-66`; `hub/functions/api/oauth/authorize.ts:175` | **Phase 01** |
| `BUG-04` | **HIGH** | Confidential OAuth clients (`secret_hash` present) allowed to skip PKCE `code_challenge` on `/api/oauth/authorize` | `hub/do-worker/src/index.ts:4038`; `server/authDb.mjs:2329`; `hub/functions/api/oauth/authorize.ts:215, 334`; `server/oauthRoutes.mjs:280, 371` | **Phase 01** |
| `BUG-05` | **HIGH** | Zero brute-force throttling on `/login`, `/admin/login`, `/register`, `/setup`, `/oauth/token` + volatile RAM-only `dcrRateLimit` `Map` | `hub/do-worker/src/index.ts:541, 1843-2024, 3832-3852`; `server/oauthRoutes.mjs:200-222`; `server/authRoutes.mjs:142-252`; `hub/functions/api/auth/[[route]].ts:50-178` | **Phase 01** |
| `BUG-06` | **HIGH** | Reverse proxy `X-Forwarded-Proto` & `X-Forwarded-Host` ignored across cookies, `.well-known/*`, OAuth redirects, and MCP URL builders | `hub/functions/api/auth/[[route]].ts:29-39`; `authorize.ts:47-58, 229`; `server/oauthRoutes.mjs:41-52, 168, 180, 293`; `.well-known/*:2`; `_middleware.ts:249`; `server/index.mjs:147`; `users/[[route]].ts:145, 170, 207, 245`; `server/workspaceRoutes.mjs:256, 274, 298, 326` | **Phase 01** |
| `BUG-07` | **HIGH** | Agent tray local Pause/Resume lags up to 10s and updates `devices.status` without updating `devices.paused` | `agent/agent.py:126-133, 218-221`; `hub/do-worker/src/index.ts:495-532, 1147-1186, 2557`; `server/authDb.mjs:1144-1177` | **Phase 02** |
| `BUG-08` | **HIGH** | Node `wsAgent.mjs` defines `HEARTBEAT_STALE_MS = 30_000` unused; no WS ping or stale-socket reaper | `server/wsAgent.mjs:4, 133-135, 510` | **Phase 02** |
| `BUG-09` | **MEDIUM** | `AxonHubDO` runs unconditional 250ms `ctx.storage.get` polling loop per pending tool/chunk request | `hub/do-worker/src/index.ts:1694-1700` | **Phase 02** |
| `BUG-10` | **MEDIUM** | Python agent executes blocking disk I/O, base64 decode, `taskkill`, and `psutil.wait_procs` synchronously inside asyncio loop | `agent/tools.py:186-393, 443-450, 482-587`; `agent/agent.py:304`; `agent/guardrails.py:143-175` | **Phase 03** |
| `BUG-11` | **MEDIUM** | Agent circuit breaker checks single sample instead of 2s/10s sustained threshold + 30s cooldown, and skips file/dir/chunk/sysinfo | `agent/guardrails.py:80-115, 199-210`; `agent/tools.py:303, 374, 406, 482` | **Phase 03** |
| `BUG-12` | **MEDIUM** | Agent single-task `asyncio.Semaphore` queues unboundedly without `"Agent busy: task in progress"` rejection and excludes non-command tools | `agent/guardrails.py:226, 301`; `agent/tools.py:443-450, 482` | **Phase 03** |
| `BUG-13` | **MEDIUM** | Agent edge-case defects (`IsADirectoryError`, target ambiguity, base64 `validate`, `int()` parse, `OSError`, 8KB binary probe, `pwsh`, premature `"connected"` tray, dead `shutdown` handler, `5 MB`/`10 MB` cap drift) | `agent/tools.py:44, 197-206, 270, 311, 325, 505-544`; `guardrails.py:337-339`; `agent.py:249-251, 353`; `do-worker:161-162`; `users/[[route]].ts:344-345`; `workspaceRoutes.mjs:7-8` | **Phase 03** |
| `BUG-14` | **MEDIUM** | Missing bidirectional `op: "pull"` file download endpoint, agent pull assembly, and SHA-256 verification | `hub/do-worker/src/index.ts:2749-2760`; `server/workspaceRoutes.mjs:448-459`; `hub/functions/api/users/[[route]].ts`; `agent/tools.py:482-587`; `hub/src/components/sections/FileTransfer.jsx`; `hub/src/lib/api.js` | **Phase 02** |
| `BUG-15` | **MEDIUM** | Node `mcpRoutes.mjs` hand-rolled JSON-RPC diverges from MCP Streamable HTTP SDK; `/api/users/tools` lacks tool allowlist + Zod validation | `server/mcpRoutes.mjs:125-379`; `hub/functions/api/users/[[route]].ts:313-341`; `server/workspaceRoutes.mjs:373-388` | **Phase 04** |
| `BUG-16` | **MEDIUM** | Duplicate `/api/auth/users` CRUD in Node; `max_devices` type coercion drift; `updateAdminSettings` falsy-zero/`[1,30]` drift; PKCE `plain` casing drift | `server/authRoutes.mjs:312-388`; `server/authDb.mjs:834-837, 1660-1673, 1722`; `hub/do-worker/src/index.ts:249, 2896, 3272-3283` | **Phase 04** |
| `BUG-17` | **MEDIUM** | Offline `get_system_info` unlogged + uses raw socket count in DO; heartbeat drops `hostname`/`disk_*`/`uptime_sec`/`cpu_count`; hardcoded `"healthy"`; omitted `error_message`; Node/DO secret prefix drift; `FileTransfer.jsx` hint text drift | `hub/do-worker/src/index.ts:343-347, 1159-1185, 2586-2605, 2827, 3233-3252`; `server/authDb.mjs:1157-1176, 1514-1531, 1556, 1685-1691`; `server/workspaceRoutes.mjs:77-96`; `hub/src/components/sections/FileTransfer.jsx:115` | **Phase 04** |
| `BUG-18` | **MEDIUM** | CF `mcpHubServer.ts:264` fetches user devices via DO RPC on every MCP call; Node `index.mjs` reads static files synchronously without `ETag` and lacks graceful `SIGINT`/`SIGTERM` shutdown | `hub/functions/_lib/mcpHubServer.ts:264`; `server/index.mjs:238, 255, 269-279` | **Phase 02** |
| `BUG-19` | **MEDIUM** | Missing Vite dev proxy (`/api`, `/mcp`, `/ws`, `/.well-known`) & unconditional `import.meta.env.DEV` demo lock | `hub/vite.config.js:6-13`; `hub/src/lib/api.js:69-274`; `hub/src/lib/auth.js:78-216` | **Phase 04** |
| `BUG-20` | **LOW** | Stale `origin` memo in `McpClientsManager.jsx`; disabled `Copy URL` on `no_auth`/`query_token`; bare direct device URL in `UserDevicesPage.jsx` | `hub/src/components/sections/McpClientsManager.jsx:74-79, 287-305`; `hub/src/pages/users/UserDevicesPage.jsx:131, 178` | **Phase 05** |
| `BUG-21` | **LOW** | `CommandLogs.jsx` never clears command input on success; `App.jsx` treats `401`/`403`/`404` responses as `hubOnline = true` | `hub/src/components/sections/CommandLogs.jsx:45-85`; `hub/src/App.jsx:79, 390` | **Phase 05** |
| `BUG-22` | **LOW** | `hub/public/sw.js` omits `/favicon.svg` and `/icons/icon-{192,512}.png` from precache and runtime cache | `hub/public/sw.js:2, 49` | **Phase 05** |
| `BUG-23` | **LOW** | `hub/index.html` lacks `<meta name="description">`, `og:title`, and `og:description` | `hub/index.html:1-23` | **Phase 05** |
| `BUG-24` | **LOW** | Unpinned `>=` versions in `agent/requirements.txt`; missing Windows product metadata in `build.bat`; missing local `websockets` verification note | `agent/requirements.txt:1-4`; `agent/build.bat:15-26` | **Phase 03** |

---

## 2. Strict Per-Phase Scope Locks (Allowed vs Forbidden Files)

### Phase 01 — Critical Security, OAuth Hardening & Reverse-Proxy Correctness (`BUG-01`..`BUG-06`)
- **Allowed Code Files:**
  - `hub/functions/_middleware.ts`
  - `hub/functions/api/auth/[[route]].ts`
  - `hub/functions/api/users/[[route]].ts`
  - `hub/functions/api/oauth/authorize.ts`
  - `hub/functions/api/oauth/token.ts`
  - `hub/functions/.well-known/oauth-authorization-server.ts`
  - `hub/functions/.well-known/oauth-protected-resource.ts`
  - `hub/do-worker/src/index.ts`
  - `server/index.mjs`
  - `server/authDb.mjs`
  - `server/authRoutes.mjs`
  - `server/oauthRoutes.mjs`
  - `server/workspaceRoutes.mjs`
  - `hub/src/components/layout/Navbar.jsx` (1 conditional guard hiding Workspace link when `user?.id === "admin-key"`)
  - Unit tests (`server/*.test.mjs`, `hub/src/auth/authLogic.test.ts`)
- **Forbidden Out-of-Scope Files:** `agent/*`, `hub/src/styles/*`, `hub/src/components/ui/*`, `hub/src/components/sections/*`, `hub/src/pages/*`, `hub/public/*`, `hub/index.html`, `hub/vite.config.js`.

### Phase 02 — Transport Reliability, Concurrency & Bidirectional File Engine (`BUG-07`, `BUG-08`, `BUG-09`, `BUG-14`, `BUG-18`)
- **Allowed Code Files:**
  - `hub/do-worker/src/index.ts`
  - `hub/functions/api/users/[[route]].ts`
  - `hub/functions/_lib/mcpHubServer.ts`
  - `server/index.mjs`
  - `server/wsAgent.mjs`
  - `server/authDb.mjs`
  - `server/workspaceRoutes.mjs`
  - `agent/agent.py`
  - `agent/tools.py`
  - `hub/src/lib/api.js`
  - `hub/src/lib/demoWorkspace.js` (dev pull parity only)
  - `hub/src/components/sections/FileTransfer.jsx` (using strictly existing `ui/` components — zero custom CSS/inline styles)
  - Tests (`agent/test_agent.py`, `server/*.test.mjs`, `hub/src/lib/*.test.mjs`)
- **Forbidden Out-of-Scope Files:** `hub/functions/_middleware.ts`, `hub/functions/api/oauth/*`, `server/oauthRoutes.mjs`, `agent/guardrails.py`, `agent/tray.py`, `hub/src/styles/*`, `hub/src/components/ui/*`, `hub/public/*`.

### Phase 03 — Python Desktop Agent Async & Hardware Guardrails (`BUG-10`, `BUG-11`, `BUG-12`, `BUG-13`, `BUG-24`)
- **Allowed Code Files:**
  - `agent/agent.py`
  - `agent/tools.py`
  - `agent/guardrails.py`
  - `agent/tray.py`
  - `agent/requirements.txt`
  - `agent/build.bat`
  - `agent/test_agent.py`
  - Transfer limit alignment only (`MAX_FILE_*`, `MAX_BATCH_*`): `hub/do-worker/src/index.ts`, `hub/functions/api/users/[[route]].ts`, `server/workspaceRoutes.mjs`
- **Forbidden Out-of-Scope Files:** All React files (`hub/src/*`, `hub/public/*`, `hub/index.html`), OAuth routes, MCP server routing, `server/index.mjs`.

### Phase 04 — Node/DO API Parity, MCP Protocol Compliance & Telemetry (`BUG-15`, `BUG-16`, `BUG-17`, `BUG-19`)
- **Allowed Code Files:**
  - `server/mcpRoutes.mjs`
  - `server/authRoutes.mjs`
  - `server/authDb.mjs`
  - `server/workspaceRoutes.mjs`
  - `hub/do-worker/src/index.ts`
  - `hub/functions/api/users/[[route]].ts`
  - `hub/vite.config.js`
  - `hub/src/lib/api.js`
  - `hub/src/lib/auth.js`
  - `hub/src/components/sections/FileTransfer.jsx` (label string only)
  - `hub/src/pages/admin/AdminLogsPage.jsx`
  - `hub/src/components/sections/CommandLogs.jsx`
  - Tests (`server/*.test.mjs`, `hub/src/auth/authLogic.test.ts`, `hub/src/lib/apiHelpers.test.mjs`)
- **Forbidden Out-of-Scope Files:** `agent/*`, `hub/functions/_middleware.ts`, `hub/functions/api/oauth/*`, `hub/src/styles/*`, `hub/src/components/ui/*`, `hub/public/*`, `hub/index.html`.

### Phase 05 — Frontend UX, PWA Caching, SEO & Full Documentation Sync (`BUG-20`..`BUG-23` + Doc Sync)
- **Allowed Code Files:**
  - `hub/src/components/sections/McpClientsManager.jsx`
  - `hub/src/pages/users/UserDevicesPage.jsx`
  - `hub/src/components/sections/CommandLogs.jsx`
  - `hub/src/App.jsx`
  - `hub/public/sw.js`
  - `hub/index.html`
  - `docs/*`, `project/*`, `MEMORY.md`
  - Tests (`hub/src/lib/mcpClients.test.mjs`)
- **Forbidden Out-of-Scope Files:** `hub/do-worker/*`, `hub/functions/*`, `server/*`, `agent/*`, `hub/src/styles/*`, `hub/src/components/ui/*`.

---

## 3. Global UI Design System Non-Regression Lock (Mandatory on Every Phase)

- Font family remains `"Segoe UI", system-ui, -apple-system, sans-serif` ONLY.
- Font weights remain `400` and `500` ONLY (`700+` forbidden).
- Zero `box-shadow`, zero inline `style={{}}`, zero `<style>` tags in any file under `hub/src/pages/` or `hub/src/components/sections/`.
- Radii restricted to `--radius-sm: 2px` / `--radius-md: 4px`; 1px `--border-color` borders only.
- All UI additions (e.g., Phase 02 Download/Pull controls in `FileTransfer.jsx` or Phase 05 Direct Device guidance in `UserDevicesPage.jsx`) MUST compose exclusively existing primitives from `hub/src/components/ui/`.
