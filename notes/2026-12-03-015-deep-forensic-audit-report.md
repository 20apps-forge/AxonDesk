# AxonDesk — Deep Forensic Production Audit Report (100% Source-Code Verified)

- **Audit Date:** 2026-12-03
- **Audit Scope:** Full repository (`hub/src/`, `hub/public/`, `hub/functions/`, `hub/do-worker/src/`, `server/`, `agent/`, `project/`, `MEMORY.md`)
- **Verification Standard:** Strictly direct source-code inspection (`file:line` citations and verbatim code excerpts) + live command execution. Zero markdown assumptions; zero speculative claims.
- **Total Verified Bugs / Gaps Found:** **24** (**2 Critical**, **6 High**, **11 Medium**, **5 Low**)

---

## Executive Summary & Live Verification Baseline

All automated checks currently pass on exit code `0`, yet source-level inspection reveals **24 concrete production bugs, protocol divergences, security bypasses, missing backend/engine capabilities, and false completion claims in documentation** (specifically `project/BASELINE.md` marking Cycle-2 hardening as `ALL 5/5 COMPLETE`).

### Live Measured Verification Results (`2026-12-03`)

| Check | Exact Command | Measured Result | Forensic Caveat |
|---|---|---|---|
| TypeScript & Node ESM Lint | `npm run lint` | **PASS** (`tsc` clean across `hub/functions`, `hub/do-worker`, and `node --check` on all 7 `server/*.mjs`) | `vite.config.js` & `hub/src/*` have no ESLint rule check |
| JS/TS Automated Tests | `npm test` | **PASS** (**30 / 30** subtests: 8 TSX in `routingLogic.test.ts` + 22 Node tests) | Tests target Node `server/` & pure helpers; Cloudflare Pages Functions + `AxonHubDO` HTTP handlers are **untested at runtime** |
| Python Agent Unit Tests | `npm run test:agent` (`python3 -m unittest agent/test_agent.py -v`) | **PASS** (**18 / 18** in `1.978s`) | All WebSocket network tests run against **mock sockets** (`websockets` package missing in local Python: `ModuleNotFoundError: No module named 'websockets'`) |
| Production Frontend Bundle | `npm run build` (`NODE_ENV=production vite build`) | **PASS** (`91 modules transformed` in `1.28s`; `dist/index.html 0.89 kB`, CSS `21.85 kB`, JS `247.41 kB`) | Tree-shakes `demoWorkspace.js` out cleanly |
| UI Style Freeze Grep | `grep -rnE 'style=\{\{|<style|box-shadow' hub/src` | **PASS** (1 match only: `hub/src/styles/globals.css:127: box-shadow: none !important;`) | `0` inline `style={{}}` or `<style>` in `pages/` and `sections/` |

---

## 1. Real & Production-Working Features (Source-Code Verified)

These capabilities execute real persistence, cryptography, RPC/WebSocket transport, and OS operations in `npm run build` (`!import.meta.env.DEV`), Cloudflare Pages Functions + `AxonHubDO`, standalone `server/`, and `agent/`:

1. **Atomic First-Admin Setup Lock (`/setup`)**
   - `AxonHubDO` (`hub/do-worker/src/index.ts:1798-1840`) uses `this.ctx.storage.transactionSync(...)` to check `setupCompleted === "true" || current.adminCount > 0`, insert the initial `admin` row, and set `setup_completed = 'true'`. Concurrent setup calls return `403 "Initial admin setup is already completed."`.
   - Node server (`server/authDb.mjs`) enforces an equivalent `BEGIN IMMEDIATE` SQLite transaction.

2. **Multi-User Authentication & Symmetric/Asymmetric Cryptography**
   - **CF Worker (`hub/do-worker/src/index.ts:408-479`):** `PBKDF2-SHA256` (`100_000` iterations) with 16-byte random salt (`hashPassword` / `verifyPassword`), `timingSafeEqualHex`, and `AES-256-GCM` encryption (`encryptMcpToken` / `decryptMcpToken`) for recoverable per-user Unified MCP Hub tokens (`mcp_token_enc`).
   - **Node Server (`server/authDb.mjs`):** `scrypt` + `PBKDF2` password verification, SHA-256 session tokens, and `AES-256-GCM` encryption for `mcp_token_enc`.

3. **3-Tier Role-Scoped Web App & SPA Refresh Persistence**
   - `hub/src/App.jsx` & `hub/src/router/AppRouter.jsx` + `hub/public/_redirects` isolate `/` (Public landing), `/users/*` (User workspace), and `/admin/*` (Admin console).
   - Authenticated `/api/users/*` and `/api/admin/*` routes verify active session cookies (`HttpOnly`) or `Bearer` tokens, plus fail-closed `403` on non-admin roles.

4. **Per-User Multi-Device CRUD & Unique Nickname Routing**
   - Nicknames enforce `/^[a-zA-Z0-9 _-]{2,32}$/` and case-insensitive uniqueness per user (`hub/do-worker/src/index.ts:367-399, 2191-2205`, `server/authDb.mjs:1191-1253`).
   - Devices can be created, renamed (`PATCH /api/users/devices/:id`), paused/resumed, token-rotated (closing active agent WebSockets with code `4003`), and deleted.

5. **Universal Multi-Auth MCP Endpoints & OAuth 2.0 Core Flow**
   - Endpoints implemented on both CF Edge (`hub/functions/mcp/*.ts`, `hub/functions/_lib/mcpHubServer.ts`) and Node (`server/mcpRoutes.mjs`, `server/oauthRoutes.mjs`):
     - `POST /mcp/c/:clientId/:secretSlug` (`No Auth` isolated secret URL)
     - `POST /mcp/hub` supporting `Bearer`, `X-API-Key`, `?token=`, and OAuth 2.0 `access_token`
     - `POST /mcp/:deviceId` (direct per-device endpoint)
     - OAuth 2.0 Discovery (`/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`), Dynamic Client Registration (`POST /api/oauth/register`), escaped consent UI (`GET/POST /api/oauth/authorize`), and `POST /api/oauth/token` (`authorization_code`, `client_credentials`, `refresh_token` rotation).

6. **Real Outbound WSS Agent Connectivity & Chunked File Push**
   - **CF Edge:** Durable Object WebSocket Hibernation API (`hub/do-worker/src/index.ts:983-1296`).
   - **Node Server:** Custom RFC 6455 WebSocket frame encoder/decoder (`server/wsAgent.mjs:9-519`) dispatching JSON `tool_request` and `file_chunk` frames.
   - **Desktop Agent:** Asyncio WebSocket client (`agent/agent.py`), 5 OS tools (`get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, `delete_path` in `agent/tools.py`), chunked `op: "push"` assembly (`agent/tools.py:482-587`), and path whitelisting (`resolve_safe_path`) + root-delete protection (`is_dangerous_root`).

7. **Global UI Design System Compliance**
   - Single CSS design token system in `hub/src/styles/globals.css` & `hub/src/components/ui/` with 0 inline `style={{}}` or `<style>` tags in `pages/` or `sections/`.

---

## 2. Dev / Demo-Only Simulation Features (`import.meta.env.DEV === true`)

When running under Vite dev (`vite` / `npm run dev` on port `3000`), **every single API call and authentication action in the frontend bypasses all real backends (`hub/functions/` and `server/`)** and operates purely on `localStorage` via `hub/src/lib/demoWorkspace.js`:

- **Auth Bypass (`hub/src/lib/auth.js:27-31, 78-90, 135-217`):**
```javascript
if (import.meta.env.DEV) {
  const demo = await loadDemo();
  const setupRes = await demo.getSetupStatus();
  ...
}
```
- **API Bypass (`hub/src/lib/api.js:27-31, 68-274`):** All 25+ methods in `api` check `if (import.meta.env.DEV) return (await loadDemo()).<method>(...);`.
- **Fake Pre-Seeded Credentials & Simulated Data (`hub/src/lib/demoWorkspace.js:24-99, 752-925`):**
  - Fake pre-seeded user `user@axondesk.local` / `UserDemo#2026`, fake admin token `axondesk-demo-admin`, fake devices `pc-office-01` (`online`, fake telemetry `CPU 14.2%`, `RAM 42.5%`) and `pc-build-02` (`offline`).
  - Simulated command output (`[demo stdout] ${command} -> OK` — line 780), hardcoded `list_directory` (`Documents`, `config.json`, `README.txt` — lines 839-843), hardcoded `read_file` (`[demo] contents of ...` — line 853), and **zero-byte fake file upload logging** (`userPushFiles` never decodes or transmits bytes — lines 895-925).
- **UI Indicator (`hub/src/components/layout/Navbar.jsx:86-88`):** Renders `<Badge tone="warning">Demo</Badge>` inside authenticated views when `import.meta.env.DEV && mode === "demo"`.
- **Production Exclusion:** Under `npm run build` (`vite build`), `import.meta.env.DEV` evaluates to `false` and `demoWorkspace.js` is tree-shaken out of `hub/dist/`. However, there is no local Vite proxy (`BUG-19`), making local dev testing against the real Node server impossible without building `hub/dist/` first.

---

## 3. Markdown / Spec / Baseline Claims vs. Actual Source Code Reality

| Markdown File & Location | Documented Claim | Actual Source-Code Reality (Verified) |
|---|---|---|
| `project/BASELINE.md:75-79` | Claims Cycle-2 hardening **Phases 01–05 are `ALL 5/5 COMPLETE`** (all 24 `AUDIT-01`..`AUDIT-24` fixed). | **FALSE.** **24 verified production bugs remain** in the actual codebase (`BUG-01`..`BUG-24` below), including Critical OAuth/session-bridge security flaws. |
| `project/BASELINE.md:47, 50` | Lists `hub/do-worker/src/index.ts` as `4,188 lines` and `server/authDb.mjs` as `2,590 lines`. | **STALE:** Actual line counts are **`4,369` lines** (`hub/do-worker/src/index.ts`) and **`2,684` lines** (`server/authDb.mjs`). |
| `MEMORY.md:10, 28` & `project/ARCHITECTURE.md:13` | Claims Edge Hub resides at **`hub/worker/`**; `MEMORY.md:28` states `test_agent.py` is `13/13` tests passing. | **`hub/worker/` does not exist.** Actual Edge code is `hub/functions/` + `hub/do-worker/src/index.ts`, plus the standalone `server/` engine omitted from `ARCHITECTURE.md` §1. `test_agent.py` actually has **`18/18`** passing tests (using mock sockets). |
| `project/ARCHITECTURE.md:92-104` | Documents `oauth_tokens` schema as `(token_hash, token_type, redirect_uri, code_challenge, code_method, scope, expires_at, consumed, created_at)`. | **MISMATCH:** Both `hub/do-worker/src/index.ts:633-644` and `server/authDb.mjs` create `(code_or_token_hash, kind, client_id, user_id, code_challenge, code_challenge_method, redirect_uri, expires_at, created_at)` and `DELETE` rows instead of toggling `consumed`/`scope`. |
| `project/ARCHITECTURE.md:143-149` | Specifies bidirectional `file_chunk` (`"push" \| "pull"`) + **SHA-256 verification at completion**. | **UNIMPLEMENTED:** Both backends hardcode `op: "push"` (`do-worker:2757`, `workspaceRoutes.mjs:456`); `agent/tools.py:482-587` has **zero `"pull"` handling** and **zero SHA-256 verification**. (`BUG-14`) |
| `project/ARCHITECTURE.md:187` | Documents `read_file` argument as `max_lines?`. | **MISMATCH:** Actual MCP tool schemas (`mcpHubServer.ts:179`, `mcpRoutes.mjs:32`) and `agent/tools.py:198` use `length` (`args.get("length")`). Passing `max_lines` is silently ignored. |
| `project/ARCHITECTURE.md:196` | Specifies 5-layer Circuit Breaker: sample every 2s, trigger only if **sustained 10s**, enter `DEGRADED` with `"Agent busy: resource threshold exceeded"`, **auto-recover after 30s clear**. | **MISMATCH:** `agent/guardrails.py:80-115, 199-210` performs a **single instantaneous check** (0.8s CPU cache) with **zero 10s sustained window, zero 30s recovery hysteresis**, and returns `"CircuitBreakerTriggered: ..."`. (`BUG-11`) |

---

## 4. Master Bug & Missing-Implementation Register (`24` Verified Bugs)

**Severity Distribution:** **2 Critical** · **6 High** · **11 Medium** · **5 Low** (**Total = 24**)

---

### CRITICAL Severity (`2`)

#### `BUG-01` — OAuth `authorization_code` Secret & `client_id` Authentication Bypass
- **Locations:** `hub/do-worker/src/index.ts:4188, 4211-4241`; `server/authDb.mjs:2460, 2483-2508`
- **Verbatim Proof (`hub/do-worker/src/index.ts:4188, 4211-4241`):**
```typescript
if (oauthClientId && tok.client_id !== oauthClientId) {
  return Response.json(
    { error: "invalid_grant", error_description: "client_id mismatch." },
    { status: 400 }
  );
}
...
const isConfidential = Boolean(client.secret_hash);
if (isConfidential && clientSecret) {
  const secHash = await sha256Hex(clientSecret);
  if (!timingSafeEqualHex(secHash, client.secret_hash)) { ... }
}
if (tok.code_challenge) {
  const pkceOk = await verifyPkce(codeVerifier, tok.code_challenge, tok.code_challenge_method || "S256");
  ...
} else if (!isConfidential || !clientSecret) { ... }
```
- **Verbatim Proof (`server/authDb.mjs:2460, 2483-2508`):**
```javascript
if (cid && tok.client_id !== cid) { ... }
...
const isConfidential = Boolean(client.secret_hash);
if (isConfidential && secret && !safeEqualText(sha256Hex(secret), client.secret_hash)) { ... }
if (tok.code_challenge) { ... } else if (!isConfidential || !secret) { ... }
```
- **Impact / Root Cause:**
  1. **Confidential `client_secret` bypass:** If a confidential OAuth client (`client.secret_hash` non-empty) sends `code_challenge`, a caller at `/api/oauth/token` can **omit `client_secret` completely** (`isConfidential && clientSecret` is skipped when `clientSecret` is empty, and the `else if (!isConfidential || !clientSecret)` branch is never entered because `tok.code_challenge` is truthy).
  2. **`client_id` omission bypass:** `if (oauthClientId && ...)` allows omitting `client_id` completely at `/api/oauth/token` and still minting tokens against `tok.client_id`. (Compare with `refresh_token` in `do-worker:4319-4336` which properly requires `client_secret`.)

#### `BUG-02` — Virtual `"admin-key"` Session Accepted on `/api/users/*` Creating Orphan Devices & Broken Endpoints
- **Locations:** `hub/functions/_middleware.ts:189-198`; `server/index.mjs:124-128`; `hub/do-worker/src/index.ts:1449-1452, 2000-2024, 2043-2057, 2084-2090, 2151-2153`; `server/authDb.mjs:1192-1193`; `hub/src/components/layout/Navbar.jsx:152`
- **Verbatim Proof (`hub/do-worker/src/index.ts:2007-2023, 2151-2153`):**
```typescript
const token = await this.issueSession("admin-key", "admin");
const adminUser: PublicUser = {
  id: "admin-key",
  name: "System Administrator",
  email: "admin@system.local",
  ...
};
```
```typescript
// hub/do-worker/src/index.ts:2151-2153 (handleUserRegisterDevice)
const userId = String(body.userId || "").trim();
const user = this.findUserById(userId);
const maxDevices = user ? user.max_devices : 5;
```
- **Impact / Root Cause:**
  - Logging in via `ADMIN_KEY` issues a synthetic session with `user.id = "admin-key"` that has **no row in the `users` table**.
  - Clicking **Workspace** (`Navbar.jsx:152` → `/users/dashboard`) passes `_middleware.ts:189` and `server/index.mjs:124` (`if (!context.data.sessionUser)` / `if (!user)`).
  - `/api/users/mcp-hub` (`do-worker:1450`), `/api/users/mcp-clients` (`do-worker:3360`), and `/api/auth/profile` (`do-worker:2085`) fail with `404`/`400` (`"User account not found."` / `"Profile updates require a user account."`), while `POST /api/users/devices` **succeeds and inserts orphan rows with `user_id = "admin-key"`** (`do-worker:2153` falls back to `maxDevices = 5`; `authDb.mjs:1193` falls back to `5`), which never bind to any real user account.

---

### HIGH Severity (`6`)

#### `BUG-03` — CF Pages `_middleware.ts` Blocks OAuth Consent HTML Form Submission (`/api/oauth/authorize`)
- **Locations:** `hub/functions/_middleware.ts:42-68, 128`; `hub/functions/api/oauth/authorize.ts:175`; compare with `server/index.mjs:93-97`
- **Verbatim Proof (`hub/functions/_middleware.ts:48, 59-66`):**
```typescript
if (pathname === "/api/oauth/register" || pathname === "/api/oauth/token") {
  return true;
}
...
const origin = request.headers.get("Origin");
if (origin && !getCorsOrigin(request, env)) {
  return false;
}
const customHeader = request.headers.get("X-Requested-With");
if (!origin && !customHeader) {
  return false;
}
```
- **Impact / Root Cause:** The consent screen (`authorize.ts:175`) submits a standard HTML `<form method="POST" action="/api/oauth/authorize">` carrying its own double-submit `axondesk_oauth_csrf` cookie + hidden field. Browsers cannot attach `X-Requested-With` on native `<form>` POSTs, and privacy browsers/proxies may omit `Origin` on form submissions — causing `_middleware.ts:64` to reject with `403 "Cross-origin state mutation blocked."`. (`server/index.mjs:93-97` explicitly fixed this exception, but `_middleware.ts` missed it.)

#### `BUG-04` — Confidential OAuth Clients Allowed to Skip PKCE on `/api/oauth/authorize`
- **Locations:** `hub/do-worker/src/index.ts:4038-4047`; `server/authDb.mjs:2329-2336`; `hub/functions/api/oauth/authorize.ts:215, 334`; `server/oauthRoutes.mjs:280, 371`
- **Verbatim Proof (`hub/do-worker/src/index.ts:4038` & `server/authDb.mjs:2329`):**
```typescript
if (!client.secret_hash && !codeChallenge) {
  return Response.json(
    { ok: false, error: "invalid_request", message: "PKCE code_challenge is required for public OAuth clients." },
    { status: 400 }
  );
}
```
- **Impact / Root Cause:** Because `authorize.ts:215`, `oauthRoutes.mjs:280`, `do-worker:4038`, and `authDb.mjs:2329` only check `codeChallenge` when `!client.secret_hash`, confidential OAuth clients (`secret_hash` present) can omit `code_challenge` on `/authorize` — violating OAuth 2.1 / MCP OAuth mandatory PKCE protection against authorization-code interception.

#### `BUG-05` — Zero Brute-Force Rate Limiting on Auth Endpoints + Volatile In-Memory DCR Limiter
- **Locations:** `hub/do-worker/src/index.ts:541, 1843-2024, 3832-3852`; `server/oauthRoutes.mjs:200-222`; `server/authRoutes.mjs:142-252`; `hub/functions/api/auth/[[route]].ts:50-178`
- **Verbatim Proof (`hub/do-worker/src/index.ts:541, 3832-3842` & `server/oauthRoutes.mjs:200-211`):**
```typescript
private dcrRateLimit = new Map<string, number[]>();
```
```javascript
const dcrRateLimit = new Map();
```
- **Impact / Root Cause:**
  1. `POST /api/auth/login`, `POST /api/auth/admin/login` (including `ADMIN_KEY`), `POST /api/auth/register`, `POST /api/auth/setup`, and `POST /api/oauth/token` have **zero rate limiting or account/IP lockout**, exposing online password and `ADMIN_KEY` guessing.
  2. `dcrRateLimit` for `/api/oauth/register` lives only in RAM (`Map`), so Durable Object hibernation eviction or Node process restart immediately resets all quotas.

#### `BUG-06` — Reverse Proxy `X-Forwarded-Proto` / `Host` Ignored Across Cookies, OAuth Discovery & Endpoint Builders
- **Locations:**
  - `hub/functions/api/auth/[[route]].ts:29-39` (`requestUrl.startsWith("https://")`)
  - `hub/functions/api/oauth/authorize.ts:47-58, 229` (`requestUrl.startsWith("https://")`, `SameSite=Lax`, `url.origin`)
  - `server/oauthRoutes.mjs:41-52, 168, 180, 293` (`reqUrl.startsWith("https://")`, `SameSite=Lax`, `new URL(c.req.url).origin`)
  - `hub/functions/.well-known/oauth-authorization-server.ts:2` & `oauth-protected-resource.ts:2`
  - `hub/functions/_middleware.ts:249`; `server/index.mjs:147`
  - `hub/functions/api/users/[[route]].ts:145, 170, 207, 245`; `server/workspaceRoutes.mjs:256, 274, 298, 326`
- **Verbatim Proof (`hub/functions/api/auth/[[route]].ts:29-30` & `hub/functions/api/oauth/authorize.ts:47-48`):**
```typescript
function buildSessionCookie(token: string, requestUrl: string, maxAgeSec = 604800): string {
  const isHttps = requestUrl.startsWith("https://");
```
```typescript
function buildCsrfCookie(token: string, requestUrl: string, maxAgeSec: number): string {
  const isHttps = requestUrl.startsWith("https://");
  const attrs = [
    ...
    "SameSite=Lax",
```
- **Impact / Root Cause:** Behind TLS-terminating reverse proxies (Nginx, Caddy, Cloudflare Tunnel, Docker ingress) where upstream traffic reaches Node via `http://`, `requestUrl.startsWith("https://")` evaluates to `false` (ignoring `X-Forwarded-Proto: https`) and `new URL(req.url).origin` emits `http://<internal-host>` in `/.well-known/*` metadata, `WWW-Authenticate` headers, `/users/login?next=...` redirects, and copied MCP URLs. Furthermore, CF Pages `auth/[[route]].ts` also omits `X-Forwarded-Proto`, and both `authorize.ts` & `oauthRoutes.mjs` hardcode `SameSite=Lax` without `Partitioned`.

#### `BUG-07` — Agent Tray Local Pause/Resume Desyncs Hub `devices.paused` State & Lags Up to 10 Seconds
- **Locations:** `agent/agent.py:126-133, 358`; `hub/do-worker/src/index.ts:495-532, 1147-1186, 2557-2584`; `server/authDb.mjs:1144-1177`
- **Verbatim Proof (`hub/do-worker/src/index.ts:1150-1185, 500-530`):**
```typescript
const agentPaused = msg.paused === true || rawState === "paused";
const normalizedState = row?.paused === 1 || agentPaused ? "paused" : ...;
this.ctx.storage.sql.exec(
  `UPDATE devices SET status = ?, cpu_percent = ..., ... WHERE id = ?`,
  normalizedState, ...
);
// Note: `paused` column is NEVER updated in heartbeat!
```
```typescript
// toPublicDevice (hub/do-worker/src/index.ts:500-530)
let effectiveStatus = row.status; // "paused" from heartbeat
if (row.paused === 1) { effectiveStatus = "paused"; }
...
paused: row.paused === 1, // false!
```
- **Impact / Root Cause:**
  1. When an operator clicks **Pause Agent** in the system tray (`agent/tray.py:135-137` → `agent.toggle_pause()`), `agent.py:126-133` updates `self.paused` locally and **waits up to `10s`** (`HEARTBEAT_INTERVAL_SEC`) to report it instead of sending an immediate heartbeat/state frame.
  2. When the heartbeat arrives, both `do-worker:1169` and `authDb.mjs:1167` update `devices.status = 'paused'` **without updating `devices.paused`**. This yields an inconsistent API object `{ status: "paused", paused: false }` (`do-worker:521,530`), causes Hub logs/checks (`if (row.paused === 1)` in `do-worker:2557`, `workspaceRoutes.mjs:53`) to ignore the local pause, and resets `agent.paused = false` on reconnect via `auth_ok` (`agent.py:218-219`).

#### `BUG-08` — Node `wsAgent.mjs` Defines `HEARTBEAT_STALE_MS` Unused: Half-Open Dead Agent Sockets Never Reaped
- **Locations:** `server/wsAgent.mjs:4, 133-135, 510`
- **Verbatim Proof (`server/wsAgent.mjs:4, 133-135`):**
```javascript
const HEARTBEAT_STALE_MS = 30_000;
...
function hasLiveSocket(deviceId) {
  return getSockets(deviceId).some((c) => c.authenticated && !c.closed);
}
```
- **Impact / Root Cause:** `HEARTBEAT_STALE_MS = 30_000` is declared (`line 4`) and exported (`line 510`), yet **`wsAgent.mjs` never sends WebSocket `ping` frames and runs no reaper timer** on `client.lastActivityAt`. Half-open TCP drops (sleep/VPN/Wi-Fi loss) leave `c.closed === false`, causing `hasLiveSocket(id)` to return `true` while `authDb` marks the device `offline` after 30s (`HEARTBEAT_STALE_MS`), triggering 15s–30s timeouts on every tool call.

---

### MEDIUM Severity (`11`)

#### `BUG-09` — `AxonHubDO` Polls `ctx.storage` Every 250ms Per Tool/Chunk Request
- **Location:** `hub/do-worker/src/index.ts:1694-1700`
- **Verbatim Proof:**
```typescript
const poll = setInterval(async () => {
  const stored = await this.ctx.storage.get<PendingResult>(`pending:${requestId}`);
  if (stored) {
    await this.ctx.storage.delete(`pending:${requestId}`);
    finish(stored);
  }
}, 250);
```
- **Impact / Root Cause:** Every pending `tool_request` and every chunk of a file upload spawns a 250ms polling loop hitting Durable Object storage (up to 60–120 storage reads per request) even when the WebSocket hasn't hibernated.

#### `BUG-10` — Blocking Synchronous I/O & Process Killing Inside Agent Asyncio Event Loop
- **Locations:** `agent/tools.py:186-393, 482-587`; `agent/guardrails.py:143-175, 363`
- **Verbatim Proof (`agent/tools.py:443-450` & `agent/agent.py:304`):**
```python
if tool == "read_file":
    out = self.read_file(args)
elif tool == "write_file":
    out = self.write_file(args)
elif tool == "list_directory":
    out = self.list_directory(args)
elif tool == "delete_path":
    out = self.delete_path(args)
```
```python
ack = self.tools.handle_file_chunk(msg)
```
- **Impact / Root Cause:** Large directory walks (`list_directory` up to 500 items), base64 decoding + 10 MB file writes (`handle_file_chunk`), `read_file`/`delete_path`, and blocking `subprocess.run(["taskkill", ...])` + `psutil.wait_procs(..., timeout=2)` inside `kill_process_tree` run synchronously on the `asyncio` event loop thread, stalling the 10s heartbeat loop and WebSocket pings.

#### `BUG-11` — Agent Circuit Breaker Lacks Sustained 10s Window, 30s Recovery, and Coverage Over Non-Command Tools
- **Locations:** `agent/guardrails.py:80-115, 199-210`; `agent/tools.py:303, 374, 406, 482`
- **Verbatim Proof (`agent/guardrails.py:199-210`):**
```python
def check(self) -> tuple[bool, str, dict]:
    sample = sample_system_resources()
    ram = float(sample["ram_percent"])
    cpu = float(sample["cpu_percent"])
    if ram > self.max_ram_percent or cpu > self.max_cpu_percent:
        msg = (
            f"CircuitBreakerTriggered: System RAM at {ram:.1f}% ..."
        )
        return False, msg, sample
    return True, "", sample
```
- **Impact / Root Cause:** Fails to implement `project/ARCHITECTURE.md:196` (2s sampling, 10s sustained threshold, `"Agent busy: resource threshold exceeded"` / 30s auto-recovery hysteresis). In addition, `list_directory`, `delete_path`, `get_system_info`, and `handle_file_chunk` in `agent/tools.py` **never call `self.guardrails.breaker.check()`** at all.

#### `BUG-12` — Agent Single-Task Semaphore Queues Unboundedly & Excludes File/Directory/Chunk Operations
- **Locations:** `agent/guardrails.py:226, 301`; `agent/tools.py:443-450, 482`
- **Verbatim Proof (`agent/guardrails.py:226, 301`):**
```python
self.semaphore = asyncio.Semaphore(MAX_CONCURRENT_TASKS)
...
async with self.semaphore:
```
- **Impact / Root Cause:** `async with self.semaphore:` never rejects busy bursts with `"Agent busy: task in progress"` (contract option in `ARCHITECTURE.md:198`), allowing unbounded queued tasks that silently time out on the Hub after 15–30s. Only `execute_command` acquires the semaphore; concurrent `read_file`, `write_file`, `list_directory`, `delete_path`, and `file_chunk` bypass concurrency control completely.

#### `BUG-13` — Agent File/Shell Edge-Case Defects & Multi-Layer Size Limit Drift
- **Locations:** `agent/tools.py:197-203, 206, 270, 311, 325, 505-516, 544`; `agent/guardrails.py:338-339`; `agent/agent.py:249-251, 353`; `agent/tray.py:137`; `hub/do-worker/src/index.ts:161-162`; `hub/functions/api/users/[[route]].ts:344-345`; `server/workspaceRoutes.mjs:7-8`
- **Verbatim Proof (`agent/tools.py:505-516`, `270`, `544`, `agent/guardrails.py:337-339`):**
```python
if multi_file:
    if raw_dest and raw_dest != name:
        if dest.exists() and not dest.is_dir():
            raise IsADirectoryError(...)
```
```python
raw_bytes = base64.b64decode(raw_b64) # no validate=True
```
```python
else:
    kwargs["start_new_session"] = True
    proc = await asyncio.create_subprocess_shell(command, **kwargs) # ignores shell="powershell"
```
- **Enumerated Edge-Case Bugs:**
  1. `tools.py:508`: Raises `IsADirectoryError` when the target IS an existing regular file (wrong exception class).
  2. `tools.py:514-515`: Single-file upload without trailing `/` onto a non-existent directory path writes a regular file at that directory path instead of inside it (ambiguous contract).
  3. `tools.py:270, 544`: `base64.b64decode(..., validate=False)` silently strips invalid characters instead of failing corrupt uploads.
  4. `tools.py:197, 200, 311`: Unguarded `int(args.get(...))` raises raw `ValueError`/`TypeError` on malformed inputs; `325` catches `PermissionError` only in `walk_dir`, letting `OSError` crash the whole directory listing; `206` reads only 8 KB for binary detection (`_is_binary_bytes`), missing binary bytes further into a file.
  5. `guardrails.py:337-339`: On Linux/macOS (including test/CI), `shell="powershell"` is silently ignored (`pwsh` never invoked).
  6. `agent.py:353` & `tray.py:137`: Tray flips to `"connected"` immediately after sending `auth` *before* Hub sends `auth_ok`, masking auth failures or paused states.
  7. `agent.py:249-251`: Handles `control.action` `"shutdown"`/`"terminate"` which neither `AxonHubDO` nor `server/workspaceRoutes.mjs` ever emit.
  8. **Transfer size drift:** `AxonHubDO` checks `5 MB` per file / `10 MB` batch decoded (`Math.floor(len * 3 / 4)`), Pages & Node check `7_000_000` / `14_000_000` base64 chars (`~5.25 MB` / `~10.5 MB`), while `agent/tools.py:44` allows **`10 MB` per file**.

#### `BUG-14` — Missing Bidirectional File Pull (`op: "pull"`) & End-to-End SHA-256 Checksum Verification
- **Locations:** `hub/do-worker/src/index.ts:2749-2760`; `server/workspaceRoutes.mjs:448-459`; `agent/tools.py:482-587`; `hub/src/components/sections/FileTransfer.jsx`
- **Verbatim Proof (`hub/do-worker/src/index.ts:2757` & `server/workspaceRoutes.mjs:456`):**
```typescript
op: "push",
data: chunkData,
```
- **Impact / Root Cause:** Both backend hubs hardcode `op: "push"`. There is **no `/api/users/files/pull` (or download) endpoint**, no `pull` branch in `agent/tools.py:handle_file_chunk`, no download UI in `FileTransfer.jsx`, and **no SHA-256 digest** computed or verified on `file_chunk` frames anywhere in `server/`, `do-worker/`, or `agent/`.

#### `BUG-15` — Node `mcpRoutes.mjs` Protocol Divergence & Unvalidated `/api/users/tools` Proxy
- **Locations:** `server/mcpRoutes.mjs:125-379`; `hub/functions/api/users/[[route]].ts:313-341`; `server/workspaceRoutes.mjs:373-388`
- **Verbatim Proof (`server/mcpRoutes.mjs:125-172`):**
```javascript
if (c.req.method === "GET") {
  return c.json({ ok: true, protocol: "mcp-streamable-http", ... });
}
...
protocolVersion: "2024-11-05",
...
if (method === "notifications/initialized" || method === "ping") {
  return c.json({ jsonrpc: "2.0", id, result: {} });
}
```
- **Impact / Root Cause:**
  1. Node `mcpRoutes.mjs` hand-rolls JSON-RPC instead of using `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport` as used on CF Edge): it hardcodes `protocolVersion: "2024-11-05"`, returns JSON HTTP `200` on `notifications/initialized` (JSON-RPC notifications require `202 Accepted` with empty body), fails MCP Streamable HTTP `GET` SSE negotiation, and performs **zero Zod schema validation** on `tools/call` arguments.
  2. `POST /api/users/tools` on both CF Pages (`users/[[route]].ts:313-340`) and Node (`workspaceRoutes.mjs:373-388`) accepts any arbitrary `tool` string and untyped `args` without allowlist or per-tool Zod validation (`get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, `delete_path`).

#### `BUG-16` — Duplicate Legacy Node `/api/auth/users` CRUD & Node/DO Validation/PKCE Drift
- **Locations:** `server/authRoutes.mjs:312-388`; `server/authDb.mjs:834-837, 1660-1673, 1722`; `hub/do-worker/src/index.ts:249, 2896, 3272-3283`
- **Verbatim Proof (`server/authRoutes.mjs:312-319`, `server/authDb.mjs:834-837, 1670-1673, 1722`):**
```javascript
router.get("/users", (c) => {
  ...
  if (actor.role !== "admin") {
    return c.json({ ok: false, message: "Admin privileges required." }, 403);
  }
```
```javascript
const quota = typeof max_devices === "number" && Number.isFinite(max_devices) ? ... : 5;
...
const n = Math.min(Math.max(Number(body.default_timeout_sec) || 15, 5), 30);
...
if (method === "plain") { ... } // vs do-worker:249 `.toUpperCase() === "PLAIN"`
```
- **Impact / Root Cause:**
  1. `server/authRoutes.mjs:312-388` exposes a duplicate admin CRUD (`/api/auth/users`) that lacks `X-Admin-Key` support, creating a parallel path absent from Cloudflare Functions.
  2. `adminCreateUser` in `authDb.mjs:834-837` checks `typeof max_devices === "number"`, silently defaulting string `"10"` to `5`, unlike `do-worker:2996` (`Number(body.max_devices)`).
  3. `updateAdminSettings` (`do-worker:3272-3283` & `authDb.mjs:1660-1673`) uses `Number(...) || default` (so numeric `0` becomes `85`/`90`/`15` instead of clamping to `50`/`5`) and clamps `default_timeout_sec` to `[5, 30]` instead of `[1, 30]` allowed elsewhere (`commands` & `guardrails.py:234`).
  4. `verifyPkce` accepts lowercase `plain` in `do-worker:249` while `authorize.ts:215`, `oauthRoutes.mjs:280`, and `authDb.mjs:1722` enforce exact `"S256" | "plain"`.

#### `BUG-17` — Telemetry Drops, Incomplete Offline `get_system_info`, Hardcoded Health, & Log/Prefix Drift
- **Locations:** `hub/do-worker/src/index.ts:343-346, 1159-1185, 2586-2605, 2827, 3233-3252`; `server/authDb.mjs:1157-1176, 1514-1531, 1556, 1685-1691`; `server/workspaceRoutes.mjs:77-96`; `hub/src/pages/admin/AdminLogsPage.jsx:76`; `hub/src/components/sections/FileTransfer.jsx:115`
- **Verbatim Proof (`hub/do-worker/src/index.ts:343-347, 2586-2604, 2827` & `server/authDb.mjs:1685-1691`):**
```typescript
// do-worker/src/index.ts:343-347 vs server/authDb.mjs:1685-1691
if (authMode === "no_auth" || authType === "none") return `s_${randomHex(20)}`;
if (authType === "bearer") return `axm_b_${randomHex(24)}`;
...
// server/authDb.mjs:1686-1690
if (authMode === "no_auth") return `axn_${crypto.randomBytes(24).toString("hex")}`;
if (authType === "bearer") return `axb_${crypto.randomBytes(24).toString("hex")}`;
```
```typescript
if (tool === "get_system_info" && this.getAuthenticatedDeviceSockets(deviceId).length === 0) {
  return Response.json({ ok: row.last_seen !== null, ... });
}
...
system_health: "healthy",
```
- **Enumerated Mismatches:**
  1. Offline `get_system_info` (`do-worker:2586-2605`, `workspaceRoutes.mjs:77-96`) skips `writeLog` (never shows in command history), omits `device_id`/`device_nickname`, and DO checks raw `getAuthenticatedDeviceSockets` instead of `isDeviceLiveOnline` (missing stale-heartbeat fallback).
  2. Heartbeat handlers (`do-worker:1169`, `authDb.mjs:1167`) persist only `cpu_percent`, `ram_*`, `last_seen`, discarding `hostname`, `disk_total_gb`, `disk_free_gb`, `uptime_sec`, and `cpu_count` reported by `agent`.
  3. `system_health: "healthy"` is hardcoded in `do-worker:2827` and `authDb.mjs:1556` regardless of degraded/stale agents.
  4. `handleAdminListLogs` / `listUserLogs` return `{ message, output }` but omit `error_message` referenced by `AdminLogsPage.jsx:76` (`detail.output || detail.message`) and `CommandLogs.jsx:210`.
  5. Secret prefixes diverge between Worker (`s_`, `axm_b_`, `axm_k_`, `axm_q_`) and Node (`axn_`, `axb_`, `axk_`, `axq_`), and `FileTransfer.jsx:115` hardcodes `(max 5 MB/file)` while omitting the `10 MB` batch / `20`-file limit in its label.

#### `BUG-18` — Redundant Durable Object RPC on Every MCP Call & Sync Asset I/O + Missing Shutdown Hook in Node
- **Locations:** `hub/functions/_lib/mcpHubServer.ts:264`; `server/index.mjs:238, 255, 269-279`
- **Verbatim Proof (`hub/functions/_lib/mcpHubServer.ts:264` & `server/index.mjs:238, 255, 275-279`):**
```typescript
const devices = await fetchUserDevices(env, userId); // runs on EVERY POST /mcp/hub (including tools/call)
```
```javascript
const body = fs.readFileSync(candidate); // blocking sync read per static file, no ETag/304
...
const httpServer = serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, ...);
broker.attachToServer(httpServer); // no SIGINT/SIGTERM close handler
```
- **Impact / Root Cause:**
  1. On Cloudflare Edge, `handleUnifiedHubMcpRequest` fetches the user's device list before handling *every* JSON-RPC frame (even `tools/list`, `tools/call`, and `ping`, when only `initialize` uses `instructions`).
  2. `server/index.mjs` blocks the Node event loop with `fs.readFileSync` on every static asset and SPA HTML load, omits `ETag` / `If-None-Match` (`304`), and registers no `SIGINT`/`SIGTERM` handler to cleanly close active agent sockets and SQLite WAL checkpoints.

#### `BUG-19` — Missing Vite Dev Proxy (`/api`, `/mcp`, `/ws`, `/.well-known`) & Unconfigurable Dev Mode Lock
- **Locations:** `hub/vite.config.js:6-13`; `hub/src/lib/api.js:69-274`; `hub/src/lib/auth.js:78-216`
- **Verbatim Proof (`hub/vite.config.js:6-13`):**
```javascript
server: {
  host: "0.0.0.0",
  port: 3000,
  allowedHosts: true,
  headers: {
    "Cache-Control": "no-store",
  },
},
```
- **Impact / Root Cause:** Vite dev server has zero proxy rules forwarding `/api`, `/mcp`, `/ws`, or `/.well-known` to `server/index.mjs` (or `wrangler pages dev`), and `api.js`/`auth.js` check `import.meta.env.DEV` unconditionally without an explicit mode opt-out (e.g., `VITE_API_MODE=live`), preventing live integration testing during `npm run dev`.

---

### LOW Severity (`5`)

#### `BUG-20` — Stale `origin` Memo & Unhelpful `Copy URL` / Direct Device Auth UX in UI
- **Locations:** `hub/src/components/sections/McpClientsManager.jsx:74-79, 287-305`; `hub/src/pages/users/UserDevicesPage.jsx:131, 178`
- **Verbatim Proof (`McpClientsManager.jsx:74-79, 287-302`):**
```javascript
const origin = useMemo(() => {
  const { hubUrl } = getHubSettings();
  if (hubUrl) return hubUrl.replace(/\/+$/, "");
  ...
}, []); // empty deps: never refreshes when hubUrl changes in Settings!
```
```javascript
const copyableUrl =
  row.auth_mode === "no_auth" || row.auth_type === "query_token" ? "" : unifiedEndpoint;
```
- **Impact / Root Cause:** Changing Hub URL in `/users/settings` leaves `origin` stale in `McpClientsManager.jsx` until full page reload; clicking **Copy URL** on `no_auth` / `query_token` rows refuses to copy anything and tells the user to rotate the secret; `UserDevicesPage.jsx:131, 178` displays bare `/mcp/:deviceId` without showing `?token=<device_token>` or `Authorization: Bearer` guidance.

#### `BUG-21` — Command Input Not Cleared After Execution & False `Hub Online` Status on HTTP `4xx`
- **Locations:** `hub/src/components/sections/CommandLogs.jsx:45-85`; `hub/src/App.jsx:79, 390`
- **Verbatim Proof (`hub/src/App.jsx:79, 390` & `CommandLogs.jsx:54-60`):**
```javascript
setHubOnline(res.status > 0 && res.status < 500);
```
```javascript
const result = await onCommand?.({ deviceId: targetDevice, command: targetCommand });
// never calls setCommand("") on ok
```
- **Impact / Root Cause:** Submitting a command in `CommandLogs.jsx` leaves the text in the input field (making repeated Enter presses re-run the same command); `App.jsx:79, 390` marks the Hub as `"Hub Online"` even when receiving `401`/`403`/`404` HTML/JSON errors.

#### `BUG-22` — Service Worker Precache & Runtime Cache Omit Favicon and PWA Icons
- **Locations:** `hub/public/sw.js:2, 49`
- **Verbatim Proof (`hub/public/sw.js:2, 49`):**
```javascript
const SHELL_ASSETS = ["/", "/index.html", "/manifest.webmanifest"];
...
if (url.origin === self.location.origin && url.pathname.startsWith("/assets/")) {
```
- **Impact / Root Cause:** `/favicon.svg`, `/icons/icon-192.png`, and `/icons/icon-512.png` are omitted from `SHELL_ASSETS` and excluded by `url.pathname.startsWith("/assets/")`, breaking offline PWA icon availability.

#### `BUG-23` — Missing HTML `<meta name="description">`, `og:title`, and `og:description`
- **Location:** `hub/index.html:1-23`
- **Verbatim Proof:** Lines 4–16 include `viewport`, `theme-color`, `mobile-web-app-capable`, `apple-mobile-web-app-*`, `manifest`, `icon`, and `<title>AxonDesk</title>`, with zero description or OpenGraph metadata tags.

#### `BUG-24` — Unpinned Agent Dependencies, Basic Nuitka Flags, & Missing Local `websockets` Package
- **Locations:** `agent/requirements.txt:1-4`; `agent/build.bat:15-26`; local env check (`python3 -c "import websockets"`)
- **Verbatim Proof (`agent/requirements.txt:1-4`):**
```text
websockets>=12.0
psutil>=5.9
pystray>=0.19.5
pillow>=10.0.0
```
- **Impact / Root Cause:** Open-ended `>=` version ranges risk breaking builds (`websockets` major bumps v13/v14 changed asyncio APIs); `build.bat` omits Windows app icon/product metadata flags; `websockets` is missing in the current environment (`ModuleNotFoundError: No module named 'websockets'`), so `agent/agent.py` cannot execute live WSS handshakes locally without installing dependencies.

---

## 5. Recommended 5 Fix Phases (High-Level Grouping Only)

To remediate all **24 verified findings** cleanly without cross-layer regressions, fixes should be grouped into **5 sequential phases**:

1. **Phase 1 — Critical Security & Auth Isolation (`BUG-01`, `BUG-02`, `BUG-03`, `BUG-04`, `BUG-05`, `BUG-06`)**
   - Lock down OAuth `authorization_code` (`client_secret` + `client_id` enforcement + mandatory PKCE for all clients), isolate `"admin-key"` from `/api/users/*`, exempt `/api/oauth/authorize` from custom-header CSRF check on CF Edge, enforce reverse-proxy `X-Forwarded-Proto` / `Host` detection, and add auth rate limiting + SQLite-backed DCR throttling.
2. **Phase 2 — Transport, Concurrency & Bidirectional File Engine (`BUG-07`, `BUG-08`, `BUG-09`, `BUG-14`, `BUG-18`)**
   - Unify agent tray vs Hub `paused` synchronization + immediate state frame, add Node WS heartbeat ping/pong & dead-socket reaper, replace 250ms DO storage polling with in-memory wakeup/alarm optimization, implement bidirectional `file_chunk` (`op: "pull"`) + SHA-256 checksum verification, optimize CF MCP RPC calls, and add async static serving + graceful shutdown to `server/index.mjs`.
3. **Phase 3 — Python Desktop Agent Async & Hardware Guardrails (`BUG-10`, `BUG-11`, `BUG-12`, `BUG-13`, `BUG-24`)**
   - Offload blocking disk/subprocess/process-tree operations from the asyncio event loop (`asyncio.to_thread` + async process waiting), implement true 2s/10s sustained circuit-breaker + 30s auto-recovery across all tools, enforce busy-rejection semaphore across all file/dir/chunk tools, fix edge-case validation & transfer limit alignment (`5 MB`/`10 MB`), only show `"connected"` after `auth_ok`, and pin dependencies + Nuitka metadata.
4. **Phase 4 — Node/DO API Parity, MCP Protocol Compliance & Telemetry (`BUG-15`, `BUG-16`, `BUG-17`, `BUG-19`)**
   - Upgrade Node `server/mcpRoutes.mjs` to SDK-standard Streamable HTTP + Zod input validation, add tool allowlist/schema on `POST /api/users/tools`, unify validation & secret prefixes (`axn_`/`axb_`/`axk_`/`axq_`) between Node and DO, remove/guard duplicate `/api/auth/users`, persist full telemetry & offline `get_system_info` audit logs, and add Vite dev proxy + configurable live mode toggle.
5. **Phase 5 — Frontend UX, PWA Caching & SEO Polish (`BUG-20`, `BUG-21`, `BUG-22`, `BUG-23`)**
   - Fix `McpClientsManager` reactive `origin` & copy actions, clarify Direct Device MCP auth URLs, clear command input on submit and refine `hubOnline` error handling, cache PWA icons/favicon in `sw.js`, and add SEO/OpenGraph `<meta>` tags to `hub/index.html`.
