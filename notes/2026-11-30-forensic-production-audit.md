# AxonDesk — Deep Forensic Source-Code Audit Report (Demo vs. Production)

**Audit Date:** 2026-11-30  
**Audit Basis:** Direct line-by-line inspection of all active source files on disk (`hub/src/`, `hub/functions/`, `hub/do-worker/`, `hub/public/`, `hub/wrangler.jsonc`, `server/`, `agent/`, `package.json`, `.env.example`). No markdown specs or assumptions were used.

**Total Verified Issues:** **22** (4 Critical, 12 High, 5 Medium, 1 Low)

---

## 1. Executive Summary Matrix — Demo Mode vs. Production Mode

| Feature / Surface | Dev / Demo (`import.meta.env.DEV`) | Production (`npm run build && npm run start` on Node) | Production (Cloudflare Pages + `AxonHubDO`) | Proof |
|---|---|---|---|---|
| **Initial Admin Setup (`/setup`)** | Works in `sessionStorage` | Works in `storage/axondesk-auth.db` | Works in `AxonHubDO`, **but cookie fails over HTTP / cross-origin iframe** (`Secure; SameSite=Strict`) | `hub/functions/api/auth/[[route]].ts:41-50` |
| **User / Admin Auth (`/api/auth/*`)** | `demoWorkspace.js` (`sessionStorage`) | Works in `server/authRoutes.mjs`, **but `/api/auth/login` auto-creates admin if `password === ADMIN_KEY`** | Works in `AxonHubDO`, **lacks CSRF header/origin check with `SameSite=None`** | `server/authDb.mjs:328-351`, `hub/functions/api/auth/[[route]].ts:29-38` |
| **User Workspace (`/api/users/*`)** | Simulated in `demoWorkspace.js` | **404 Not Found** (routes missing from `server/index.mjs`) | Works in `AxonHubDO`, **command stdout/stderr never stored or shown** | `server/index.mjs:34-44`, `hub/do-worker/src/index.ts:294-305, 1552` |
| **Admin Panel (`/api/admin/*`)** | Simulated in `demoWorkspace.js` | **404 Not Found** (routes missing from `server/index.mjs`) | Works, **missing self/last-admin guard & RAM/CPU guardrails do not affect agent** | `hub/do-worker/src/index.ts:1814-1861, 1965-2007` |
| **MCP Endpoint (`/mcp/:deviceId`)** | Not available | **Returns `index.html` (`200 text/html`)** | Works, **but omits `offset`, `length`, `content`, `mode`, `depth`, `shell` args** | `server/index.mjs:40-82`, `hub/functions/mcp/[deviceId].ts:64-121` |
| **Agent WebSocket (`/ws/agent`)** | Not available | **Returns `index.html` (`200 text/html`)** | Works, **but unauthenticated upgrade kills live device socket (DoS)** | `hub/do-worker/src/index.ts:518-555` |
| **File Transfer (`/users/files`)** | Logs filename only | **404 Not Found** | Multi-file `remotePath` without trailing `/` overwrites prior files; no size cap | `agent/tools.py:431-435`, `hub/src/lib/api.js:137-151` |
| **PWA Installability** | SW unregistered in DEV | **Broken (`icon-192.png` & `icon-512.png` missing)** | **Broken (`icon-192.png` & `icon-512.png` missing)** | `hub/public/manifest.webmanifest:11-24`, `hub/public/icons/.gitkeep` |

---

## 2. Verified Bugs & Code Proofs (22 Issues)

### Group A — Production Runtime, Deployment & Backend Split

#### BUG-01 [CRITICAL] — `npm run start` (`server/index.mjs`) Only Mounts Auth Routes; All Workspace, Admin, MCP, and WS Endpoints Fail in Node Production
`package.json` defines the production start script as `server/index.mjs`. However, `server/index.mjs` only mounts `/api/auth` and `/api/health`. Every `/api/users/*` and `/api/admin/*` call returns `404 Not found`, while `/mcp/:deviceId` and `/ws/agent` fall through the SPA wildcard and return `hub/dist/index.html` with `200 OK`.

```json
// package.json:11
"start": "NODE_ENV=production node server/index.mjs",
```

```js
// server/index.mjs:34-45, 70-82
app.route("/api/auth", createAuthRoutes(authDb));

app.get("/api/health", (c) => {
  return c.json({ ok: true, mode: "production", ...authDb.getStatus() });
});

app.get("*", async (c) => {
  const reqPath = c.req.path;
  if (reqPath.startsWith("/api/")) {
    return c.json({ ok: false, message: "Not found." }, 404);
  }
  ...
  const html = fs.readFileSync(indexFile, "utf-8");
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
  });
});
```

---

#### BUG-02 [CRITICAL] — Split & Incompatible Backend Databases (`server/authDb.mjs` vs. `AxonHubDO`)
Two completely separate SQLite backends exist with incompatible schemas, password hashes, and capabilities:
- `server/authDb.mjs` uses `node:sqlite` (`storage/axondesk-auth.db`), `scrypt` password hashes, and an `active INTEGER` column, and has **no** `devices` or `command_logs` tables.
- `hub/do-worker/src/index.ts` uses Durable Object SQLite, `PBKDF2` password hashes, `status TEXT` column, and owns `devices` and `command_logs`.

```js
// server/authDb.mjs:45-49, 97-115
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}
// Tables in server/authDb.mjs: users, sessions, system_settings ONLY
```

```ts
// hub/do-worker/src/index.ts:165, 253-312
return `pbkdf2$${PBKDF2_ITERS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
// Tables in AxonHubDO: users, sessions, devices, command_logs, system_settings
```

---

#### BUG-03 [HIGH] — `UserSettingsPage` "Hub base URL override" Ignores Auth Endpoints & Fails CORS
`UserSettingsPage.jsx` lets users set a custom `Hub base URL override` (`axondesk.hubUrl`). `api.js` prepends `hubUrl` to `/api/users/*` and `/api/admin/*` calls, but `auth.js` hardcodes same-origin `/api/auth${path}`. Additionally, `hub/functions/_middleware.ts` only emits CORS headers if `env.ALLOWED_ORIGINS` matches, and `ALLOWED_ORIGINS` is absent from `hub/wrangler.jsonc` and `.env.example`.

```js
// hub/src/lib/api.js:34-35
const { hubUrl } = getHubSettings();
const url = buildApiUrl(hubUrl, path);

// hub/src/lib/auth.js:33 (ignores getHubSettings().hubUrl)
const res = await fetch(`/api/auth${path}`, {
```

```ts
// hub/functions/_middleware.ts:22-35
const allowlist = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
if (allowlist.length === 0) {
  try {
    const reqUrl = new URL(request.url);
    if (new URL(origin).origin === reqUrl.origin) return origin;
  } catch { return null; }
  return null;
}
```

---

### Group B — Authentication, Cookies, RBAC & CSRF Security

#### BUG-04 [HIGH] — `buildStrictSetupCookie` Hardcodes `Secure; SameSite=Strict`, Breaking Session Persistence Over HTTP & Embedded Iframes
In `hub/functions/api/auth/[[route]].ts`, `login` and `register` use `buildSessionCookie` (which switches between `SameSite=None; Secure; Partitioned` on HTTPS and `SameSite=Lax` on HTTP), whereas `POST /api/auth/setup` uses `buildStrictSetupCookie` with hardcoded `Secure; SameSite=Strict`.
1. Over plain HTTP (local `wrangler pages dev` or HTTP hosts), browsers discard the `Secure` cookie.
2. Inside HTTPS cross-origin iframes (preview environments), `SameSite=Strict` blocks sending the cookie on page reload. Because `memoryAccessToken` in `hub/src/lib/auth.js:7` is in-memory only, refreshing `/admin/dashboard` after `/setup` logs the admin out.

```ts
// hub/functions/api/auth/[[route]].ts:29-50, 79-81
function buildSessionCookie(token: string, requestUrl: string, maxAgeSec = 604800): string {
  const isHttps = requestUrl.startsWith("https://");
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/", "HttpOnly", `Max-Age=${maxAgeSec}`,
    isHttps ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax",
  ];
  return parts.join("; ");
}

function buildStrictSetupCookie(token: string, maxAgeSec = 604800): string {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "HttpOnly", "Secure", "SameSite=Strict", "Path=/", `Max-Age=${maxAgeSec}`,
  ].join("; ");
}
```

---

#### BUG-05 [HIGH] — `AuthProvider.refreshSession` Masks Backend Errors & Bypasses `/setup` Gate on API Failure
In production (`hub/src/lib/auth.js:77-83`), if `/api/auth/setup-status` fails (e.g., `503 HUB_DO binding is not configured`, `500`, or network error), `refreshSession` sets `setInitialized(true)` silently and opens the public site instead of surfacing the error or preserving the setup gate.

```js
// hub/src/lib/auth.js:77-83
const setupRes = await authFetch("/setup-status");
if (!setupRes || setupRes.ok !== true) {
  setInitialized(true);
  setAuthToken(null);
  setUser(null);
  return;
}
```

---

#### BUG-06 [CRITICAL] — `server/authDb.mjs` Auto-Provisions Admin Account via Regular `/api/auth/login` & Bypasses `/setup` via `ADMIN_KEY`
In `server/authDb.mjs`, posting **any** non-existent email with `password === ADMIN_KEY` to the user `/api/auth/login` endpoint automatically creates a brand-new `admin` account. Meanwhile, `loginAdmin({ adminKey })` inserts an `admin-key` admin row into `users` without checking `setup_completed`, silently flipping `getSetupStatus().initialized` to `true` (`countAllAdmins() > 0`).

```js
// server/authDb.mjs:328-351
const configured = configuredAdminKey();
const matchesEnvAdminKey = configured.length > 0 && safeEqualText(password, configured);

if (!userRow) {
  if (matchesEnvAdminKey) {
    ...
    db.prepare(
      `INSERT INTO users (id, name, email, role, active, password_hash, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, 'admin', 1, ?, ?, ?, ?)`
    ).run(id, nameFromEmail, cleanEmail, hashPassword(password), now, now, now);
```

---

#### BUG-07 [HIGH] — `AxonHubDO.handleAdminUpdateUser` Has Zero Self-Lockout or Last-Admin Protection
Unlike `server/authDb.mjs:609-618` and `hub/src/auth/authLogic.ts:88-113`, `hub/functions/api/admin/[[route]].ts:29-39` never passes the acting admin's `userId` to `AxonHubDO`, and `AxonHubDO.handleAdminUpdateUser` has no check preventing an admin from suspending or demoting themselves or the last remaining active admin account.

```ts
// hub/do-worker/src/index.ts:1814-1826, 1851-1853
private handleAdminUpdateUser(
  targetId: string,
  body: { status?: string; max_devices?: number; role?: string }
): Response {
  const target = this.findUserById(targetId);
  if (!target) {
    return Response.json({ ok: false, message: "User not found." }, { status: 404 });
  }
  if (body.status === "active" || body.status === "suspended") {
    this.ctx.storage.sql.exec(`UPDATE users SET status = ? WHERE id = ?`, body.status, targetId);
    ...
  }
  if (body.role === "user" || body.role === "admin") {
    this.ctx.storage.sql.exec(`UPDATE users SET role = ? WHERE id = ?`, body.role, targetId);
  }
```

---

#### BUG-08 [HIGH] — Cloudflare Pages Functions Lack CSRF Origin / Header Enforcement Despite `SameSite=None` Cookies
`server/authRoutes.mjs:69-100` enforces `verifySameOriginOrHeader` (`Origin` vs `Host` or `X-Requested-With`), whereas Cloudflare Pages Functions (`_middleware.ts`, `auth/[[route]].ts`, `users/[[route]].ts`, `admin/[[route]].ts`) perform **zero** `Origin`, `Content-Type`, or `X-Requested-With` verification. Because `buildSessionCookie` sets `SameSite=None; Secure; Partitioned`, a third-party site can issue cross-site `POST` requests with `Content-Type: text/plain` (simple request, no CORS preflight) that `.json()` in Hono still parses alongside the session cookie.

```ts
// hub/functions/api/auth/[[route]].ts:206-217 (no Origin/Content-Type/X-Requested-With check)
app.post("/profile", async (c) => {
  const user = c.env.eventContext?.data?.sessionUser ?? null;
  if (!user) return c.json({ ok: false, message: "Authentication required." }, 401);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
```

---

### Group C — WebSocket Bridge, Durable Object & Desktop Agent Protocol

#### BUG-09 [CRITICAL] — Unauthenticated WebSocket Upgrade Kills Active Device Connection (Trivial DoS)
In `AxonHubDO.handleWsUpgrade`, if a client connects to `/ws/agent?device_id=<target>` **without** a `?token=` query parameter, `token` is empty (`""`), so `verifyDeviceCredentials` is skipped. Immediately afterward (lines 539–545), `handleWsUpgrade` closes **all existing authenticated sockets** for that `deviceId` before the attacker ever sends an `auth` frame.

```ts
// hub/do-worker/src/index.ts:528-545
let authenticated = false;
let userId = "";
if (token) {
  const check = await this.verifyDeviceCredentials(deviceId, token);
  if (!check.ok) {
    return Response.json({ ok: false, message: check.message }, { status: check.status || 401 });
  }
  authenticated = true;
  userId = check.userId!;
}

for (const existing of this.getDeviceSockets(deviceId)) {
  try {
    existing.close(1000, "Superseded by new connection");
  } catch { /* ignore */ }
}
```

---

#### BUG-10 [HIGH] — Command Timeout Race & Permanent `pending:<requestId>` DO Storage Leak
1. **Identical 15s Timeout Race**: `AxonHubDO.handleToolCall` defaults to `15s` (`default_timeout_sec = 15`), and `agent/guardrails.py` also defaults to `15s` (`DEFAULT_CMD_TIMEOUT_SEC = 15`) plus up to `2.0s` for `taskkill` + `proc.wait()`. The DO timer expires before the agent's `tool_response` returns, discarding the real timeout/cleanup message.
2. **Storage Leak**: When `dispatchToAgent` times out, it deletes `requestId` from `this.pending`. When the agent's response arrives shortly after, `webSocketMessage` sees `this.pending.get(requestId) === undefined` and writes `pending:${requestId}` to `this.ctx.storage`, which is never cleaned up.

```ts
// hub/do-worker/src/index.ts:712-718
const resolver = this.pending.get(requestId);
if (resolver) {
  this.pending.delete(requestId);
  resolver(resolved);
} else {
  await this.ctx.storage.put(`pending:${requestId}`, resolved);
}
```

```python
# agent/guardrails.py:28, 287-313
DEFAULT_CMD_TIMEOUT_SEC = 15
...
raw_stdout, raw_stderr = await asyncio.wait_for(proc.communicate(), timeout=float(timeout))
```

---

#### BUG-11 [HIGH] — Admin `"Force disconnect"` Permanently Kills `AxonDesk.exe`, Making `"Resume"` Unusable
When an admin clicks `"Force disconnect"` in `AdminFleetTable.jsx`, `AxonHubDO.handleAdminKillDevice` sets `paused = 1` and sends `{ type: "control", action: "kill" }`. On the desktop agent, `action == "kill"` invokes `self.request_stop()` (`self.stopping = True`), which terminates the `run()` loop and **exits the Windows process completely**. Clicking `"Resume"` later in `AdminFleetTable.jsx` only updates `paused = 0` in SQLite; the killed agent cannot reconnect unless manually restarted by the desktop user.

```ts
// hub/do-worker/src/index.ts:1893-1909
if (nextPaused) {
  for (const ws of sockets) {
    try {
      ws.send(JSON.stringify({ type: "control", action: "kill" }));
      ws.close(4002, "Force disconnected by administrator");
    } catch { /* ignore */ }
  }
}
```

```python
# agent/agent.py:202-204
elif action in ("kill", "disconnect"):
    log.warning("Received '%s' control command from Hub.", action)
    self.request_stop()  # sets self.stopping = True -> exits run() forever
```

---

#### BUG-12 [HIGH] — Admin Guardrails (`default_max_ram`, `default_max_cpu`) Are Stored Only in DO SQLite and Never Enforced by Agent
`AdminSettingsForm.jsx` lets admins configure `Default max RAM (%)` and `Default max CPU (%)`, saved to `system_settings` in `AxonHubDO`. However, `default_max_ram` and `default_max_cpu` are **never** sent in `auth_ok`, `control`, or `tool_request` frames; `agent/guardrails.py` strictly reads local `config.json` (`max_ram_percent: 85`, `max_cpu_percent: 90`). Similarly, `default_timeout_sec` only governs the DO wait timer unless explicitly sent in `args.timeout_sec`.

```ts
// hub/do-worker/src/index.ts:1980-1987 (written to system_settings, never read elsewhere)
if (body.default_max_ram !== undefined) { ... entries.push(["default_max_ram", String(n)]); }
if (body.default_max_cpu !== undefined) { ... entries.push(["default_max_cpu", String(n)]); }
```

```python
# agent/guardrails.py:196-199
self.breaker = CircuitBreaker(
    max_ram_percent=float(cfg.get("max_ram_percent", DEFAULT_MAX_RAM_PERCENT)),
    max_cpu_percent=float(cfg.get("max_cpu_percent", DEFAULT_MAX_CPU_PERCENT)),
)
```

---

#### BUG-13 [MEDIUM] — Agent Heartbeat Silent Death, `psutil.cpu_percent(interval=None)` Micro-Window Skew, & Unbounded `_transfers` Cache
1. In `agent/agent.py:296-301`, `heartbeat_loop` runs inside `hb_task = asyncio.create_task(heartbeat_loop())` with no exception handler; if `ws.send` fails, `hb_task` silently dies until `websockets` ping timeout expires (~40s, exceeding DO's `HEARTBEAT_STALE_MS = 30_000`).
2. `sample_system_resources()` (`agent/guardrails.py:85`) calls `psutil.cpu_percent(interval=None)` both in the 10s heartbeat and immediately before commands in `CircuitBreaker.check()`. Rapid consecutive calls measure sub-second deltas and can falsely trip or miss CPU thresholds.
3. In `agent/tools.py:438-449`, partial `self._transfers[transfer_id]` buffers are only removed on `seq == total - 1` or exception; interrupted multi-chunk transfers remain in RAM indefinitely.

```python
# agent/guardrails.py:82-88
if psutil is not None:
    vm = psutil.virtual_memory()
    try:
        cpu = float(psutil.cpu_percent(interval=None))
```

```python
# agent/tools.py:438-445
state = self._transfers.setdefault(transfer_id, {"dest": dest, "total": total, "chunks": {}})
state["chunks"][seq] = chunk_b64
if seq == total - 1: ... self._transfers.pop(transfer_id, None)
```

---

### Group D — UI Features Broken, Incomplete, or Mismatched vs. Demo Mode

#### BUG-14 [HIGH] — Command `stdout`/`stderr` Completely Lost and Invisible in Production UI
In Production, `AxonHubDO.command_logs` has **no `output` column**. `handleToolCall` discards `res.result` (`stdout`/`stderr`) when calling `this.writeLog(...)`. `handleUserListLogs` and `handleAdminListLogs` return `output: r.error_message || r.summary || ""` (which for successful commands is merely the input command string itself!). Meanwhile, `CommandLogs.jsx:25-38` never renders `result.data.stdout` / `stderr` on screen after `onCommand` completes—only showing `result.message` (e.g., `"exit code 0 (42ms)"`) in a toast. Thus, **command output can never be seen anywhere in the Production UI**, whereas Demo mode (`demoWorkspace.js:438-445`) stores and displays `[demo stdout] ...` in the log modal.

```ts
// hub/do-worker/src/index.ts:294-304, 1552
CREATE TABLE IF NOT EXISTS command_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL DEFAULT 'system',
  device_id TEXT NOT NULL, tool_name TEXT NOT NULL, summary TEXT,
  status TEXT NOT NULL, duration_ms INTEGER, error_message TEXT, created_at TEXT NOT NULL
)
...
output: r.error_message || r.summary || "",
```

```jsx
// hub/src/components/sections/CommandLogs.jsx:25-35 (ignores result.data.stdout / stderr)
const result = await onCommand?.({ deviceId: selectedDeviceId.trim(), command: command.trim() });
const message = result?.message ?? result?.error ?? "Command executed.";
toast.report({ action: "command.exec", deviceId: selectedDeviceId.trim(), status: result && result.ok === false ? "error" : "ok", message });
```

---

#### BUG-15 [HIGH] — Multi-File Upload Overwrite Bug & Unbounded Base64 JSON Payload
1. **Multi-File Overwrite**: `FileTransfer.jsx` supports selecting multiple files (`Dropzone` has `multiple`). `AxonHubDO.handlePushFiles` forwards `remote_path: body.remotePath || file.name` for every file. In `agent/tools.py:431-435`, if `remotePath` is a new directory path **without** a trailing `/` (e.g. `C:/Users/Alice/Desktop/uploads`), file 1 creates a **file** named `uploads`, and file 2 sees `dest.is_dir() == False` and **overwrites** file 1!
2. **No File Size Cap**: `api.js:141-146` base64-encodes entire files into a single JSON `POST /api/users/files` body with no size limit in `FileTransfer.jsx`, `api.js`, or `users/[[route]].ts` (risking Worker 128 MB isolate OOM / HTTP request limits).
3. **Stale Queue**: `FileTransfer.jsx:18-26` never clears `files` state after a successful transfer, and uses `id: f.name` as row key (`line 89`).

```python
# agent/tools.py:431-435
raw_dest = str(msg.get("remote_path") or msg.get("remotePath") or name).strip()
default_base = _default_upload_dir()
dest = resolve_safe_path(raw_dest, self.allowed_directories, default_base=default_base)
if raw_dest.endswith(("/", "\\")) or (dest.exists() and dest.is_dir()):
    dest = resolve_safe_path(str(dest / name), self.allowed_directories)
```

---

#### BUG-16 [HIGH] — MCP Server Endpoint (`hub/functions/mcp/[deviceId].ts`) Strips Supported Agent Tool Arguments
`agent/tools.py` and `agent/guardrails.py` implement `offset` and `length` on `read_file`, `content` and `mode` (`rewrite`/`append`) on `write_file`, `depth` on `list_directory`, and `shell` (`auto`/`powershell`) on `execute_command`. However, `hub/functions/mcp/[deviceId].ts` omits all of those parameters from both `inputSchema` and the forwarded argument object, blocking AI clients (ChatGPT/Claude) from paginating large files, writing plain UTF-8 text, appending files, controlling directory recursion depth, or selecting PowerShell.

```ts
// hub/functions/mcp/[deviceId].ts:65-110
inputSchema: { command: z.string().min(1), timeout_sec: z.number().min(1).max(30).optional() }, // omits shell
...
inputSchema: { path: z.string().min(1) }, // read_file omits offset, length
...
inputSchema: { path: z.string().min(1), content_base64: z.string() }, // write_file omits content, mode
...
inputSchema: { path: z.string().min(1) }, // list_directory omits depth
```

---

#### BUG-17 [MEDIUM] — `PublicLayout` / `AdminLayout` Hardcode `online={true}` & `PublicHome` Ignores Real Telemetry / Misreports Offline as `"WSS Active"`
1. `hub/src/App.jsx:276` (`<AdminLayout online>`) and `hub/src/App.jsx:338` (`<PublicLayout online>`) hardcode `online={true}`, always displaying `"Hub Online"` in the Navbar/Footer even when the backend fails.
2. `UserWorkspace` (`App.jsx:50`) only flips `hubOnline` to `false` when `res.status === 0`, leaving it `true` on HTTP 500/503 responses.
3. `HomePage.jsx` fetches `api.getPublicStatus()`, which returns `{ service, active_agents, total_devices, registration_enabled }`, but `PublicHome.jsx` never renders `active_agents`, `total_devices`, or disables registration CTAs when `registration_enabled === false`. Worse, `const serviceOnline = status?.service !== "offline"` evaluates to `true` (`"WSS Active"`) while `status` is `null` or when `/api/auth/public-status` returns HTTP 503.

```jsx
// hub/src/App.jsx:276, 338
<AdminLayout online>
...
<PublicLayout online>

// hub/src/components/sections/PublicHome.jsx:94
const serviceOnline = status?.service !== "offline";
```

---

#### BUG-18 [MEDIUM] — Demo Mode (`demoWorkspace.js`) Divergences from Production Behavior
1. **Fake Tool Runner (`lines 448–453`)**: `userInvokeTool` routes every MCP tool (`get_system_info`, `list_directory`, `read_file`, `write_file`, `delete_path`) to `userRunCommand`, returning dummy stdout text instead of structured tool responses.
2. **State Corruption on Resume (`line 384`)**: `device.status = device.paused ? "paused" : "online"` forces an offline device `"online"` when unpaused, whereas Production sets `hasSocket ? "online" : "offline"`.
3. **Orphaned Seed Device After `/setup` (`lines 44–59, 158–168`)**: `pc-build-02` is seeded with `user_id: "demo-admin-1"`, while `/setup` creates an admin with `id: "demo-admin-${Date.now()}"`.
4. **Stats Count (`line 495`) vs `getPublicStatus` (`line 183`)**: `adminGetStats` counts `d.status === "online"` without `!d.paused`.
5. **Missing Validations (`lines 335, 365`)**: `userRegisterDevice` skips ID regex (`^[a-zA-Z0-9._-]{2,64}$`) and `registerUser` skips password max-length (`128`) enforced by `AxonHubDO`.

---

#### BUG-19 [MEDIUM] — Missing Admin User CRUD in UI/DO & Broken `admin-key` Workspace Profile Flow
1. `server/authDb.mjs` (`adminCreateUser`, `adminDeleteUser`, `adminUpdateUser` with `role`) and `server/authRoutes.mjs` implement full user CRUD (`POST /users`, `PATCH /users/:id`, `DELETE /users/:id`), and `AxonHubDO.handleAdminUpdateUser` accepts `role`, yet `AdminUsersTable.jsx` only provides `Quota` and `Suspend/Activate` (no Create User, Delete User, or Role toggle).
2. `Navbar.jsx:152` gives admins a `"Workspace"` link to `/users/dashboard`. If signed in via `ADMIN_KEY` (`user.id === "admin-key"`), `UserSettingsPage.jsx` shows the `"Profile & security"` form, which always fails with 400 `"Profile updates require a user account."` (`hub/do-worker/src/index.ts:1270`), and devices created by `"admin-key"` appear in `AdminFleetTable` with owner `"admin-key"` because `"admin-key"` has no row in `AxonHubDO.users` (`index.ts:1866-1870`).

---

#### BUG-20 [LOW] — Minor UI UX Defects in Device Detail, File/Log Selectors, & 404 Back Link
1. `UserDevicesPage.jsx:155-206`: Detail-view `Pause/Resume` and `Remove` buttons have no `busy` / `disabled` state while requests are in flight (allowing double submits).
2. `FileTransfer.jsx:35-55` & `CommandLogs.jsx:46-66`: Render a raw `<Input label="Device" />` while `devices` is empty (flashing before `devices` loads or confusing users with 0 devices).
3. `NotFoundPage.jsx:9`: Hardcodes `<Link to="/">Back to dashboard</Link>` even when inside `/users/*` or `/admin/*`.

---

### Group E — PWA Assets, Counts & Legacy Dead Code

#### BUG-21 [HIGH] — PWA Icons Referenced in `manifest.webmanifest` Do Not Exist on Disk
`hub/public/manifest.webmanifest` declares `/icons/icon-192.png` and `/icons/icon-512.png`, but `hub/public/icons/` contains only `.gitkeep`. Browsers receive 404s when installing or inspecting the PWA manifest.

```json
// hub/public/manifest.webmanifest:11-24
"icons": [
  { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
  { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" }
]
```

---

#### BUG-22 [MEDIUM] — Inaccurate Active-Agent Counting & Dead Legacy Codebases on Disk
1. **Paused/Stale Sockets Counted as Active Agents**: `AxonHubDO.handlePublicStatus` (`index.ts:923-926`) and `handleAdminStats` (`index.ts:1775-1778`) count `this.getDeviceSockets(d.id).length > 0` without checking `paused === 0` or `HEARTBEAT_STALE_MS`, contradicting `toPublicDevice` (`index.ts:210-220`).
2. **Legacy Unused Files with Conflicting APIs**: `hub/src/auth/AuthContext.jsx`, `demoAuth.js`, `prodAuth.js`, `mode.js` and `hub/worker/index.ts`, `hub-do.ts`, `mcp-tools.ts` are completely unused by `hub/src/App.jsx` and `hub/wrangler.jsonc`, yet define incompatible routes (`/api/devices`, `/api/commands`, `/api/auth/bootstrap`, `shell.exec`) and separate `sessionStorage` keys.
