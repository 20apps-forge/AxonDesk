# 002 — v4 A-to-Z Step-by-Step Phase Roadmap & Exact Code Patch Plan

- **Baseline Reference:** Baseline v4 (`2026-12-03`)
- **Audit Reference:** `notes/2026-12-03-015-deep-forensic-audit-report.md`
- **Scope Lock Reference:** `notes/2026-12-03-017-v4-production-audit-and-scope-lock.md`
- **Execution Discipline:** Implement **one Phase at a time**, strictly in order (`Phase 01` → `05`). Before modifying any file, verify it belongs to the active Phase's Allowed Files. After finishing each Phase, run `npm run lint && npm test && npm run test:agent && npm run build` and update `003` (`notes/2026-12-03-019-v4-phase-progress-log.md`) + `project/BASELINE.md`.

---

## Phase 01 — Critical Security, OAuth Hardening & Reverse-Proxy Correctness (`BUG-01`..`BUG-06`)

### `BUG-01` — Enforce OAuth `client_id` & Confidential `client_secret` Regardless of PKCE
- **Files:** `hub/do-worker/src/index.ts:4188, 4211-4241`; `server/authDb.mjs:2460, 2483-2508`
- **Current Vulnerable Code (`hub/do-worker/src/index.ts:4188, 4211-4241`):**
```typescript
if (oauthClientId && tok.client_id !== oauthClientId) { ... }
...
const isConfidential = Boolean(client.secret_hash);
if (isConfidential && clientSecret) {
  const secHash = await sha256Hex(clientSecret);
  if (!timingSafeEqualHex(secHash, client.secret_hash)) { ... }
}
if (tok.code_challenge) {
  const pkceOk = await verifyPkce(...);
  ...
} else if (!isConfidential || !clientSecret) { ... }
```
- **Target Patch Blueprint:**
  1. Replace `if (oauthClientId && tok.client_id !== oauthClientId)` with mandatory check:
```typescript
if (!oauthClientId || tok.client_id !== oauthClientId) {
  return Response.json(
    { error: "invalid_grant", error_description: "client_id is required and must match the issued authorization code." },
    { status: 400 }
  );
}
```
  2. Replace conditional `if (isConfidential && clientSecret)` in both `do-worker/src/index.ts` and `server/authDb.mjs` with unconditional confidential authentication:
```typescript
if (isConfidential) {
  if (!clientSecret) {
    return Response.json(
      { error: "invalid_client", error_description: "client_secret is required for confidential OAuth clients." },
      { status: 401 }
    );
  }
  const secHash = await sha256Hex(clientSecret);
  if (!timingSafeEqualHex(secHash, client.secret_hash)) {
    return Response.json(
      { error: "invalid_client", error_description: "Invalid client_secret." },
      { status: 401 }
    );
  }
}
```
  3. Apply identical fix in `server/authDb.mjs:2460, 2483-2508` returning `{ status: 401, error: "invalid_client", ... }` when `isConfidential && !secret`.

### `BUG-02` — Block Virtual `"admin-key"` Session from `/api/users/*`
- **Files:** `hub/functions/_middleware.ts:189-198`; `server/index.mjs:124-128`; `hub/do-worker/src/index.ts:2151-2156`; `server/authDb.mjs:1192-1196`; `hub/src/components/layout/Navbar.jsx:152`
- **Current Vulnerable Code (`hub/functions/_middleware.ts:189-198` & `do-worker:2151-2153`):**
```typescript
if (url.pathname.startsWith("/api/users")) {
  if (!context.data.sessionUser) { ... }
}
// do-worker:2151-2153
const user = this.findUserById(userId);
const maxDevices = user ? user.max_devices : 5;
```
- **Target Patch Blueprint:**
  1. In `_middleware.ts:189` and `server/index.mjs:124`, add right after `!sessionUser` check:
```typescript
if (context.data.sessionUser.id === "admin-key") {
  return Response.json(
    { ok: false, message: "Workspace requires a registered user or admin email account." },
    { status: 403 }
  );
}
```
  2. In `do-worker:2151-2156` (`handleUserRegisterDevice`) and `authDb.mjs:1192-1196` (`registerUserDevice`), reject `!user` instead of falling back to `5`:
```typescript
if (!user) {
  return Response.json({ ok: false, message: "User account not found." }, { status: 404 });
}
const maxDevices = user.max_devices;
```
  3. In `hub/src/components/layout/Navbar.jsx:152`, render the Workspace link only when `user?.id !== "admin-key"`.

### `BUG-03` — Exempt `/api/oauth/authorize` Native Form POST in CF `_middleware.ts`
- **Files:** `hub/functions/_middleware.ts:47-50`
- **Current Vulnerable Code:**
```typescript
if (pathname === "/api/oauth/register" || pathname === "/api/oauth/token") {
  return true;
}
```
- **Target Patch Blueprint:** Mirror `server/index.mjs:93-97`: check `const origin = request.headers.get("Origin");` and if `pathname === "/api/oauth/authorize" && !origin`, return `true` (so native `<form method="POST">` with `axondesk_oauth_csrf` double-submit succeeds while cross-origin `Origin` is still validated).

### `BUG-04` — Mandate PKCE `code_challenge` for ALL OAuth Clients on `/authorize`
- **Files:** `hub/functions/api/oauth/authorize.ts:209-223, 328-342`; `server/oauthRoutes.mjs:274-286, 365-378`; `hub/do-worker/src/index.ts:4038`; `server/authDb.mjs:2329`
- **Target Patch Blueprint:** Remove the `!client.secret_hash &&` exception so `!codeChallenge` ALWAYS returns HTTP `400` (`invalid_request`: `"PKCE code_challenge is required."`) for both public and confidential clients in `authorize.ts`, `oauthRoutes.mjs`, `do-worker`, and `authDb.mjs`.

### `BUG-05` — SQLite-Backed Auth Rate Limiting & Persistent DCR Throttling
- **Files:** `hub/do-worker/src/index.ts` (SQLite schema + `checkRateLimit` helper + login/admin-login/register/setup/token/DCR); `server/authDb.mjs` + `server/authRoutes.mjs` + `server/oauthRoutes.mjs`; `hub/functions/api/auth/[[route]].ts` & `hub/functions/api/oauth/token.ts` (forward client IP headers `CF-Connecting-IP`/`X-Forwarded-For`)
- **Target Patch Blueprint:**
  1. Add `CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)` in both `AxonHubDO` and `authDb.mjs`.
  2. Enforce sliding/fixed window throttles:
     - `auth:ip:<ip>` and `auth:acct:<email_or_admin>`: max `10` failed attempts per `300_000ms` (5 min) → HTTP `429` (`Retry-After` header + `"Too many attempts. Try again in X seconds."`).
     - `oauth_token:<ip>` and `dcr:<ip>`: persistent SQLite counters replacing `new Map()`.
  3. Prune expired `rate_limits` rows in DO alarm (`alarm()`) and periodic Node sweep.

### `BUG-06` — Respect Reverse-Proxy `X-Forwarded-Proto` & `X-Forwarded-Host` Everywhere
- **Files:** `hub/functions/_middleware.ts`, `hub/functions/api/auth/[[route]].ts`, `hub/functions/api/users/[[route]].ts`, `hub/functions/api/oauth/authorize.ts`, `hub/functions/.well-known/oauth-authorization-server.ts`, `hub/functions/.well-known/oauth-protected-resource.ts`, `server/index.mjs`, `server/oauthRoutes.mjs`, `server/workspaceRoutes.mjs`
- **Target Patch Blueprint:**
  1. Add shared helper logic:
     - `isHttpsRequest(reqUrl, headers)` checks `reqUrl.startsWith("https://")` OR `x-forwarded-proto` first comma value `=== "https"`.
     - `resolvePublicOrigin(reqUrl, headers)` constructs `${proto}://${host}` using `x-forwarded-proto` + (`x-forwarded-host` or `host`) when valid, falling back to `new URL(reqUrl).origin`.
  2. Update `buildCsrfCookie` in both `authorize.ts` & `oauthRoutes.mjs` to use `isHttps ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax"` and replace every raw `.startsWith("https://")` and `.origin` call listed in `001`.
- **Phase 01 Verification:** `npm run lint && npm test && npm run build` + add unit tests in `server/` for PKCE confidential secret enforcement, `"admin-key"` workspace deny (`403`), rate limiter `429`, and `X-Forwarded-Proto` cookie/origin resolution.

---

## Phase 02 — Transport Reliability, Concurrency & Bidirectional File Engine (`BUG-07`, `BUG-08`, `BUG-09`, `BUG-14`, `BUG-18`)

### `BUG-07` — Sync Local Agent Tray Pause/Resume Immediately & Persistently
- **Files:** `agent/agent.py:126-133, 216-221`; `hub/do-worker/src/index.ts:495-532, 1147-1186, 2557`; `server/authDb.mjs:1144-1177`
- **Target Patch Blueprint:**
  1. In `agent/agent.py`, schedule immediate heartbeat frame inside `set_paused()` via `asyncio.create_task` / `call_soon_threadsafe` whenever `self._ws` is connected. Track `self._local_paused_override` cleanly vs `auth_ok.paused`.
  2. In `do-worker:1169` & `authDb.mjs:1167`, store distinct `paused = CASE WHEN admin_or_agent_paused THEN 1 ELSE 0 END` or unify a `pause_source` / sync `paused = ?` on heartbeat so `{ status: "paused", paused: true }` is always consistent and Hub immediately rejects incoming tool calls while agent is paused.

### `BUG-08` — Activate Node `wsAgent.mjs` WebSocket Ping/Pong & Stale-Socket Reaper
- **Files:** `server/wsAgent.mjs:4, 80-90, 121-190, 350-519`; `server/index.mjs`
- **Target Patch Blueprint:**
  1. Track `client.lastActivityAt = Date.now()` on connect, heartbeat, pong (`opcode === 0xA`), and text frames. Send `0x9` Ping frames every `10_000ms` via `setInterval` (cleared on broker close).
  2. Reap any socket where `Date.now() - client.lastActivityAt > HEARTBEAT_STALE_MS` (`client.close(4008, "Heartbeat timeout"); removeSocket(client);`), and update `hasLiveSocket(deviceId)` to check `Date.now() - c.lastActivityAt <= HEARTBEAT_STALE_MS`.

### `BUG-09` — Eliminate Unconditional 250ms DO Storage Polling Loop
- **Files:** `hub/do-worker/src/index.ts:1665-1715`
- **Target Patch Blueprint:** Keep `this.pending.set(requestId, resolver)` as zero-latency immediate wakeup when WS handles response in the same DO isolate; only read `this.ctx.storage.get("pending:...")` once after timeout or via staggered fallback (`1000ms` after no immediate wakeup, max 1 check/sec) so hot-path tool calls perform **0** polling storage reads.

### `BUG-14` — Bidirectional File Pull (`op: "pull"`) + End-to-End SHA-256 Verification
- **Files:** `hub/do-worker/src/index.ts`, `hub/functions/api/users/[[route]].ts`, `server/workspaceRoutes.mjs`, `agent/tools.py`, `hub/src/lib/api.js`, `hub/src/lib/demoWorkspace.js`, `hub/src/components/sections/FileTransfer.jsx`
- **Target Patch Blueprint:**
  1. **SHA-256 on `op: "push"`:** Compute `sha256Hex(rawBytes)` in `do-worker` & `workspaceRoutes.mjs`, include `sha256` on final chunk frame (`eof: true`), and verify `hashlib.sha256(assembled).hexdigest() == expected` in `agent/tools.py:handle_file_chunk` before renaming `.tmp` → target (`FileCorruptError: SHA-256 checksum mismatch`).
  2. **New `op: "pull"` Route & Protocol:**
     - Add `POST /api/users/files/pull` (`{ deviceId, remotePath }`) on CF Pages, DO, and Node returning `{ ok, filename, size, sha256, data }` (enforcing 5 MB cap, `resolve_safe_path`, binary-safe base64 transfer).
     - Agent dispatches chunked `file_result` frames (or `file_chunk` pull acks) for `op: "pull"` including per-transfer `sha256`; Hub assembles chunks, verifies SHA-256, logs `"file_pull"` to `command_logs`, and returns base64 + filename to UI.
     - Add compact Download-from-PC row in `FileTransfer.jsx` using existing `Input`, `Button`, `Section`, `Text` UI primitives (no new CSS/inline styles) + `api.userPullFile(...)` triggering browser `Blob` download.

### `BUG-18` — Optimize CF `mcpHubServer.ts` RPC + Node Async Asset Serving & Graceful Shutdown
- **Files:** `hub/functions/_lib/mcpHubServer.ts:264`; `server/index.mjs:230-282`
- **Target Patch Blueprint:**
  1. In `mcpHubServer.ts`, fetch `fetchUserDevices` only when `method === "initialize"` (or lazy-cache/resolve during `list_devices` tool call), avoiding DO RPC overhead on every `tools/call` and `ping`.
  2. In `server/index.mjs`, replace `fs.readFileSync` with `await fsp.readFile`, add weak `ETag` (`If-None-Match` → `304`), and wire `process.once("SIGINT" | "SIGTERM")` to close WS clients (`broker.shutdown()`), close `httpServer`, and checkpoint/close `authDb`.
- **Phase 02 Verification:** `npm run lint && npm test && npm run test:agent && npm run build` + unit tests for WS ping/reap (`wsAgent`), SHA-256 push/pull verification (`tools.py` & Node route), and immediate pause state sync.

---

## Phase 03 — Python Desktop Agent Async & Hardware Guardrails (`BUG-10`, `BUG-11`, `BUG-12`, `BUG-13`, `BUG-24`)

### `BUG-10` — Offload Blocking File I/O & `kill_process_tree` from Asyncio Loop
- **Files:** `agent/tools.py:186-460, 482-587`; `agent/guardrails.py:143-175, 363`; `agent/agent.py:290-310`
- **Target Patch Blueprint:** Make `tools.execute(...)` and `handle_file_chunk_async(...)` wrap synchronous file/directory/chunk handlers in `await asyncio.to_thread(...)`, and convert `kill_process_tree` into non-blocking `await asyncio.to_thread(kill_process_tree_sync, pid)` so `heartbeat_loop` never stalls.

### `BUG-11` — True 2s Sampling, 10s Sustained Circuit Breaker, 30s Recovery & Full Tool Coverage
- **Files:** `agent/guardrails.py:80-115, 199-220`; `agent/tools.py:240-460, 482`
- **Target Patch Blueprint:**
  1. Add background `sample()` updater recording timestamped breaches; enter `DEGRADED` only once CPU or RAM stays above limit continuously for `>= 10.0s`, persist `degraded_until` until `30.0s` of healthy samples pass (`CIRCUIT_COOLDOWN_SEC = 30.0`), and return `"Agent busy: resource threshold exceeded"`. Keep an instant high-water safety override option or configurable window for fast deterministic unit tests.
  2. Call `self.guardrails.breaker.check()` in `list_directory`, `delete_path`, `get_system_info`, and `handle_file_chunk` (matching `read_file`, `write_file`, `execute_command`).

### `BUG-12` — Non-Blocking Single-Task Busy Rejection Across All Agent Tools
- **Files:** `agent/guardrails.py:226, 300-355`; `agent/tools.py:420-485`; `agent/agent.py:280-315`
- **Target Patch Blueprint:** Use a non-blocking `asyncio.Lock` or task counter check (`if self.lock.locked(): return {"ok": False, "message": "Agent busy: task in progress"}`) acquired around every `tool_request` (all 6 tools) and active `file_chunk` assembly instead of queuing unboundedly.

### `BUG-13` & `BUG-24` — Agent Edge Cases, Transfer Limit Alignment & Build Pinning
- **Files:** `agent/tools.py`, `agent/guardrails.py`, `agent/agent.py`, `agent/requirements.txt`, `agent/build.bat`, `hub/do-worker/src/index.ts`, `hub/functions/api/users/[[route]].ts`, `server/workspaceRoutes.mjs`
- **Target Patch Blueprint:**
  1. `tools.py:508`: raise `FileExistsError` instead of `IsADirectoryError` when existing non-dir blocks multi-file dest dir; reject trailing-slash ambiguity cleanly for single-file push (`dest / name` if trailing `/` or `dest.is_dir()`); pass `validate=True` to `base64.b64decode`; add safe `_parse_int` helper returning `"InvalidParameter: ..."` instead of raw `ValueError`; catch `OSError` in `walk_dir`; inspect up to full `READ_PROBE_BYTES` (`65536`) in `_is_binary_bytes`.
  2. `guardrails.py:337-339`: detect `shutil.which("pwsh")` on POSIX when `shell == "powershell"` (falling back to clear error `"PowerShell (pwsh) is not installed on this host."`).
  3. `agent.py:249-251, 353`: wait for `auth_ok` before flipping `tray.set_status("connected")`; remove dead `"shutdown"`/`"terminate"` action branch (or log unsupported control action cleanly).
  4. Align transfer limits cleanly across all layers to exact **5 MB decoded (`5_242_880` bytes)** per file and **10 MB decoded (`10_485_760` bytes)** per batch (`MAX_FILE_BYTES`, `MAX_BATCH_BYTES` in `tools.py`, `do-worker`, `users/[[route]].ts`, `workspaceRoutes.mjs`).
  5. Pin upper bounds in `agent/requirements.txt` (e.g., `websockets>=12.0,<15.0`, `psutil>=5.9,<7.0`, `pystray>=0.19.5,<0.20`, `pillow>=10.0.0,<12.0`) and add Nuitka `--windows-product-name="AxonDesk"` / `--windows-file-version=1.0.0.0` flags in `build.bat`.
- **Phase 03 Verification:** `npm run test:agent` (expand `agent/test_agent.py` to test 10s sustained trigger + 30s recovery, busy rejection `"Agent busy: task in progress"`, `validate=True` base64 error, `FileExistsError`, `auth_ok` tray timing, 5 MB limit) + `npm run lint && npm test`.

---

## Phase 04 — Node/DO API Parity, MCP Protocol Compliance & Telemetry (`BUG-15`, `BUG-16`, `BUG-17`, `BUG-19`)

### `BUG-15` — Node MCP SDK Parity + Validated `/api/users/tools` Proxy
- **Files:** `server/mcpRoutes.mjs`, `hub/functions/api/users/[[route]].ts:313-341`, `server/workspaceRoutes.mjs:373-388`
- **Target Patch Blueprint:**
  1. Refactor `server/mcpRoutes.mjs` to use `@modelcontextprotocol/sdk/server/mcp.js` + `WebStandardStreamableHTTPServerTransport` + `zod` schemas (exact parity with `hub/functions/_lib/mcpHubServer.ts`), returning `202` empty on `notifications/initialized` and standard SSE/JSON-RPC responses.
  2. Replace generic `tool: z.string()` on `POST /api/users/tools` (`users/[[route]].ts` & `workspaceRoutes.mjs`) with an explicit allowlisted `z.discriminatedUnion("tool", ...)` covering only `get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, `delete_path`.

### `BUG-16` — Remove/Guard Legacy `/api/auth/users` + Fix Coercion, Falsy-Zero & PKCE Drift
- **Files:** `server/authRoutes.mjs:312-388`, `server/authDb.mjs:834-837, 1660-1673, 1722`, `hub/do-worker/src/index.ts:249, 2996, 3272-3283`
- **Target Patch Blueprint:** Remove duplicate CRUD `/api/auth/users` routes in `server/authRoutes.mjs` (or delegate cleanly with `X-Admin-Key` check matching `/api/admin/users`); coerce `Number(max_devices)` in `authDb.mjs:834`; fix `updateAdminSettings` in DO & Node to check `Number.isFinite(raw)` instead of `Number(...) || default` and clamp `default_timeout_sec` to `[1, 30]`; reject non-`"S256" | "plain"` exact casing in `do-worker:249`.

### `BUG-17` — Real Telemetry Persistence, Dynamic `system_health`, Offline `get_system_info` Log & Secret Prefixes
- **Files:** `hub/do-worker/src/index.ts`, `server/authDb.mjs`, `server/workspaceRoutes.mjs`, `hub/src/components/sections/FileTransfer.jsx:115`, `hub/src/pages/admin/AdminLogsPage.jsx`, `hub/src/components/sections/CommandLogs.jsx`
- **Target Patch Blueprint:**
  1. Safe `ALTER TABLE devices ADD COLUMN ...` for `hostname TEXT`, `disk_total_gb REAL`, `disk_free_gb REAL`, `uptime_sec REAL`, `cpu_count INTEGER` in both DO & Node, persist them in heartbeat handlers, and expose them on `toPublicDevice`.
  2. Compute `system_health` dynamically (`degraded` if any connected/recent device is in `degraded` or stale; else `healthy`).
  3. Log offline `get_system_info` queries via `writeLog` with `device_id` + `device_nickname`, and use `this.isDeviceLiveOnline(row)` in `do-worker:2586`.
  4. Include `error_message` on `command_logs` serialization in DO & Node (`AdminLogsPage.jsx` / `CommandLogs.jsx` exact detail view); align Node secret prefixes with Worker (`s_`, `axm_b_`, `axm_k_`, `axm_q_`); update `FileTransfer.jsx:115` hint text to `(max 5 MB/file · 10 MB batch · 20 files)`.

### `BUG-19` — Add Vite Dev Proxy & Configurable Live Mode Toggle
- **Files:** `hub/vite.config.js:6-13`; `hub/src/lib/api.js`; `hub/src/lib/auth.js`
- **Target Patch Blueprint:** Add `server.proxy` entries for `/api`, `/mcp`, `/ws`, `/.well-known` targeting `process.env.VITE_DEV_HUB_TARGET || "http://127.0.0.1:8788"` (`ws: true` on `/ws`); gate dev demo mode on `import.meta.env.DEV && import.meta.env.VITE_API_MODE !== "live"`.
- **Phase 04 Verification:** `npm run lint && npm test && npm run test:agent && npm run build` + add Node tests for MCP Streamable HTTP headers/notifications, `/api/users/tools` Zod allowlist rejection, `updateAdminSettings(0, 1)`, and `error_message` field on logs.

---

## Phase 05 — Frontend UX, PWA Caching, SEO & Full Documentation Sync (`BUG-20`..`BUG-23`)

### `BUG-20` — Reactive Origin & Clear Copy/Direct-Device Auth Guidance
- **Files:** `hub/src/components/sections/McpClientsManager.jsx:74-79, 287-305`; `hub/src/pages/users/UserDevicesPage.jsx:131, 178`
- **Target Patch Blueprint:** Resolve `origin` cleanly via render/state refresh (no stale `useMemo(..., [])`); make Copy button on `no_auth`/`query_token` rows either copy the non-secret base route or display a concise guidance toast explaining one-time secret URLs; display `?token=<device_token>` / `Authorization: Bearer <device_token>` example cleanly alongside `/mcp/:deviceId` in `UserDevicesPage.jsx` using existing `Text`/`Card`/`Code` UI components.

### `BUG-21` — Clear Command Input on Success & Accurate `hubOnline` Probe
- **Files:** `hub/src/components/sections/CommandLogs.jsx:54-67`; `hub/src/App.jsx:79, 390`
- **Target Patch Blueprint:** Call `setCommand("")` when `result?.ok` is true; treat only `res.ok` JSON `{ ok: true }` from `/api/auth/public-status` or `res.status === 200` (not `401`/`403`/`404`) as `hubOnline = true`.

### `BUG-22` & `BUG-23` — PWA Service Worker Asset Precaching & HTML Meta/OpenGraph Sync
- **Files:** `hub/public/sw.js:2, 49`; `hub/index.html:1-23`
- **Target Patch Blueprint:** Bump `CACHE_NAME` to `"axondesk-v5"`, add `/favicon.svg`, `/icons/icon-192.png`, `/icons/icon-512.png` to `SHELL_ASSETS` and `/icons/` + `/favicon.svg` to runtime cache match; add `<meta name="description">`, `<meta property="og:title">`, and `<meta property="og:description">` synced with product metadata in `hub/index.html`.

### Documentation Sync (Same Step as Phase 05 Completion)
- Sync `project/ARCHITECTURE.md` (`hub/functions/` + `hub/do-worker/` + `server/`, `read_file.length`, actual `oauth_tokens` schema, bidirectional `op: "pull"` + SHA-256, 2s/10s/30s circuit breaker), `docs/` end-user guides (`FileTransfer` pull usage, Direct Device auth header/query, rate limits), `MEMORY.md`, `project/BASELINE.md`, `project/MANIFEST.md`, and `notes/2026-12-03-019..021`.
- **Phase 05 Verification:** Full suite `npm run lint && npm test && npm run test:agent && npm run build` + `grep -rnE "style=\{\{|<style" hub/src/pages hub/src/components/sections` (0 matches).
