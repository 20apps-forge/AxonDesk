# AxonDesk Architecture Specification

Frozen technical contract between the Edge Hub and Desktop Agent. Later phases must implement exactly this — deviations require updating this document first.

## 1. Topology

```
ChatGPT / Claude ──MCP (Streamable HTTP)──> Cloudflare Worker ──WSS──> AxonDesk.exe (Windows agent)
                                                    │
                                                    └── Static Assets: PWA dashboard (React)
```

- **Edge Hub** (`hub/worker/`): Hono on Cloudflare Workers. One SQLite-backed Durable Object (`AxonHubDO`, binding `HUB_DO`) holds all device state, the live agent sockets, and command logs.
- **Desktop Agent** (`agent/`): Python → Nuitka onefile `AxonDesk.exe`. Dials OUT to `wss://<hub>/ws/agent` (survives NAT; no inbound ports), executes whitelisted tools under hardware guardrails, optional system tray via `pystray`.

## 2. SQLite Schema (inside `AxonHubDO`)

```sql
CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'user',      -- user | admin
  status         TEXT NOT NULL DEFAULT 'active',    -- active | suspended
  max_devices    INTEGER NOT NULL DEFAULT 5,
  mcp_token_hash TEXT,                              -- SHA-256 hash of personal Unified Hub MCP token
  mcp_token_enc  TEXT,                              -- AES-256-GCM encrypted token for user retrieval
  created_at     TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  role       TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE devices (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL DEFAULT '',
  name         TEXT,
  nickname     TEXT NOT NULL,                       -- 2–32 chars [a-zA-Z0-9 _-], unique per user (case-insensitive)
  token_hash   TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'offline',   -- online | degraded | offline | paused
  os_info      TEXT,
  cpu_percent  REAL,
  ram_percent  REAL,
  ram_used_mb  REAL,
  ram_total_mb REAL,
  last_seen    TEXT,
  paused       INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);

CREATE TABLE command_logs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT NOT NULL DEFAULT '',
  device_id       TEXT NOT NULL,
  device_nickname TEXT,
  tool_name       TEXT NOT NULL,
  summary         TEXT,
  status          TEXT NOT NULL,                    -- ok | error | timeout | rejected
  duration_ms     INTEGER,
  error_message   TEXT,
  output          TEXT,
  created_at      TEXT NOT NULL
);

CREATE TABLE system_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- Seeded defaults: setup_completed='false', registration_enabled='true', default_max_ram='85', default_max_cpu='90', default_timeout_sec='15'

CREATE TABLE mcp_clients (
  id              TEXT PRIMARY KEY,                 -- e.g. cli_<hex>
  user_id         TEXT NOT NULL,
  name            TEXT NOT NULL,
  auth_mode       TEXT NOT NULL,                    -- no_auth | auth
  auth_type       TEXT NOT NULL,                    -- none | bearer | oauth2 | api_key | query_token
  secret_hash     TEXT NOT NULL,                    -- SHA-256 hash of secret/token/slug
  secret_prefix   TEXT NOT NULL,                    -- 8-char display prefix
  oauth_client_id TEXT UNIQUE,                      -- axc_<hex> for oauth2 clients
  redirect_uris   TEXT,                             -- JSON array of allowed HTTPS/localhost URIs
  status          TEXT NOT NULL DEFAULT 'active',   -- active | revoked
  last_used_at    TEXT,
  created_at      TEXT NOT NULL
);

CREATE TABLE oauth_tokens (
  token_hash      TEXT PRIMARY KEY,                 -- SHA-256 hash of code/access/refresh token
  token_type      TEXT NOT NULL,                    -- auth_code | access_token | refresh_token
  client_id       TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  redirect_uri    TEXT,
  code_challenge  TEXT,                             -- PKCE challenge
  code_method     TEXT,                             -- S256 | plain
  scope           TEXT,
  expires_at      TEXT NOT NULL,
  consumed        INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL
);
```

## 3. WebSocket Protocol — `GET /ws/agent`

Agent connects with `?device_id=<id>&token=<device_token>`. All frames are JSON.

### 3.1 `auth` (agent → hub, first frame)

```json
{ "type": "auth", "device_id": "pc-01", "token": "<device_token>", "name": "Office-PC", "os_info": "Windows 11 Pro" }
```
Hub validates `sha256(token)` against `devices.token_hash`; replies `auth_ok` or closes with `auth_failed`.

### 3.2 `heartbeat` (agent → hub, every 10s)

```json
{ "type": "heartbeat", "device_id": "pc-01",
  "cpu_percent": 12.4, "ram_percent": 41.0,
  "ram_used_mb": 6560, "ram_total_mb": 16384,
  "agent_state": "online" }
```
Updates `devices` telemetry columns + `last_seen`. Missed 3 heartbeats (30s) → `status = 'offline'`.

### 3.3 `tool_request` (hub → agent)

```json
{ "type": "tool_request", "request_id": "uuid", "tool": "execute_command", "args": { "command": "dir" } }
```

### 3.4 `tool_response` (agent → hub)

```json
{ "type": "tool_response", "request_id": "uuid", "ok": true,
  "result": { "stdout": "...", "stderr": "", "exit_code": 0 },
  "error": null }
```
`ok:false` carries the EXACT error string in `error`. Hub writes a `command_logs` row and returns the message verbatim to the caller/toast.

### 3.5 `file_chunk` (both directions)

```json
{ "type": "file_chunk", "transfer_id": "uuid", "seq": 0, "total": 12,
  "name": "report.pdf", "op": "push" | "pull", "data": "<base64 256KB chunk>" }
```
Final chunk flagged with `seq == total - 1`; hub/agent ACKs per chunk. SHA-256 verified at completion.

## 4. MCP Endpoints — `/mcp/hub` (Unified) & `/mcp/:deviceId` (Per-Device)

### 4.1 Unified Multi-Device Hub — `/mcp/hub` & No-Auth Isolated Path `/mcp/c/:clientId/:secretSlug`
- Transport: **Streamable HTTP** (JSON-RPC 2.0 over POST).
- Universal Multi-Auth (`mcp_clients` + legacy `users.mcp_token_hash`):
  1. **No Auth (Isolated Secret Path):** `POST /mcp/c/:clientId/:secretSlug` — validates `secretSlug` against `mcp_clients.secret_hash` (constant-time SHA-256), works for ChatGPT Custom MCP (No Auth) and auth-incapable tools.
  2. **Bearer Token:** `Authorization: Bearer <token>` on `/mcp/hub` (matches `mcp_clients` `bearer` token, OAuth 2.0 `access_token`, or legacy `users.mcp_token_hash`).
  3. **OAuth 2.0 (PKCE + Discovery + DCR):** `Authorization: Bearer <oauth_access_token>` issued via `/.well-known/oauth-protected-resource` (RFC 9728), `/.well-known/oauth-authorization-server` (RFC 8414), `POST /api/oauth/register` (RFC 7591), `GET/POST /api/oauth/authorize` (redirects to `/users/login?next=...` if unauthenticated, renders escaped consent page, issues single-use PKCE auth code), and `POST /api/oauth/token` (`authorization_code` + PKCE `S256`/`plain`, `client_credentials` + HTTP Basic, `refresh_token` rotation). Unauthenticated requests to `/mcp/hub` return HTTP `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`.
  4. **API Key:** `X-API-Key: <key>` header on `/mcp/hub`.
  5. **Query Token:** `/mcp/hub?token=<token>` (matches `mcp_clients` `query_token` or legacy `users.mcp_token_hash`).
- Client Management API (`/api/users/mcp-clients`):
  - `GET /api/users/mcp-clients` — list user's MCP clients (masked prefixes, status, `last_used_at`).
  - `POST /api/users/mcp-clients` — create client (`name`, `auth_mode`, `auth_type`, optional `redirect_uris`); returns one-time `rawSecret` + `endpointUrl`.
  - `PATCH /api/users/mcp-clients/:id` — toggle `status` (`active` | `revoked`) and revoke active OAuth tokens on revocation.
  - `POST /api/users/mcp-clients/:id/rotate` — rotate secret/token/slug and invalidate prior OAuth tokens; returns new one-time `rawSecret` + `endpointUrl`.
  - `DELETE /api/users/mcp-clients/:id` — delete client and cascade-delete associated `oauth_tokens`.
- Live Context Injection: `initialize` returns `instructions` listing the user's live device nicknames and statuses so AI clients know exact target names immediately.
- Device Resolution (`resolveUserDevice`):
  - Omitted `device`: auto-selects when the user has exactly 1 online unpaused device; otherwise returns `DeviceRequired`.
  - Provided `device`: matches `nickname` case-insensitively first (exact, then space/hyphen/underscore normalized), then falls back to `device_id`. Returns `DeviceNotFound` or `DeviceUnavailable` verbatim when unresolved/offline/paused.
- Device Management API:
  - `POST /api/users/devices` accepts `{ nickname, id? }` (enforces 2–32 chars `[a-zA-Z0-9 _-]` and case-insensitive per-user uniqueness → HTTP `409` `NicknameConflict: Device nickname "<nickname>" is already in use.`).
  - `PATCH /api/users/devices/:id` updates `{ nickname?, paused? }` with the same validation and uniqueness rules.

### 4.2 Per-Device Endpoint — `/mcp/:deviceId`
- Transport: **Streamable HTTP** (JSON-RPC 2.0 over POST; SSE optional).
- Auth: `?token=<device_token>` query param OR `Authorization: Bearer <device_token>` header. Validated against `devices.token_hash`.
- Standard methods: `initialize`, `tools/list`, `tools/call`, `ping`.

### Tools

| Tool | Args (`/mcp/hub` adds optional `device?`) | Result |
|---|---|---|
| `list_devices` (`/mcp/hub` only) | — | `{ ok, count, devices: [{ id, nickname, status, paused, os_info, cpu_percent, ram_percent, last_seen }] }` |
| `get_system_info` | `{ device? }` | `{ os_info, cpu_percent, ram_percent, ram_used_mb, ram_total_mb, agent_state }` |
| `execute_command` | `{ device?, command, timeout_sec? }` | `{ stdout, stderr, exit_code }` |
| `read_file` | `{ device?, path, offset?, max_lines? }` | `{ content, size, truncated }` |
| `write_file` | `{ device?, path, content?, content_base64?, mode? }` | `{ bytes_written }` |
| `list_directory` | `{ device?, path }` | `{ entries: [{ name, type, size }] }` |
| `delete_path` | `{ device?, path }` | `{ deleted: true }` |

Every `tools/call` result is `{ ok, device?, device_id?, message, data? }` where `message` is the exact agent/hub response.

## 5. Five-Layer Hardware Guardrails (agent-side, mandatory)

1. **Pre-execution circuit breaker** — sample `psutil` every 2s; if RAM > 85% or CPU > 90% sustained 10s → `DEGRADED`; new tool requests rejected with exact message `"Agent busy: resource threshold exceeded"`; auto-recover after 30s clear.
2. **Low-priority execution** — all subprocesses spawned with `creationflags=subprocess.BELOW_NORMAL_PRIORITY_CLASS` on Windows.
3. **Single-task semaphore** — `max_concurrent = 1`; extra requests queue or reject with `"Agent busy: task in progress"`.
4. **Hard timeout + tree kill** — default 15s, max 30s; on expiry `taskkill /PID <pid> /T /F` kills the whole process tree; result `status = "timeout"`.
5. **Output caps** — file reads capped at 100 KB / 500 lines; stdout+stderr capped at 32 KB (truncate marker appended).

## 6. Dashboard Contract (3-Tier Scope Lock & UI Freeze)

- First-Time Setup & Launch Gate:
  - Endpoints: `GET /api/auth/setup-status` (`{ ok: true, initialized: boolean }`) and `POST /api/auth/setup` (single-run atomic SQLite lock via `setup_completed = 'true'` + `role = 'admin'` count; returns HTTP `403` `"Initial admin setup is already completed."` once initialized; issues `HttpOnly; Secure; SameSite=Strict; Path=/` admin session cookie on HTTP `201`).
  - Route Guard (`SetupGuard`): while `initialized === false`, `/`, `/users/*`, and `/admin/*` lock/redirect to `/setup` (`AdminSetupPage.jsx`); once `initialized === true`, `/setup` permanently locks and redirects to `/admin/dashboard` (if admin) or `/` (public live).
- Routes:
  - Public (`/`): live service status, capabilities, `/users/login`, `/users/register`, `/admin/login`.
  - User Workspace (`/users/*`): `/users/login`, `/users/register`, `/users/`, `/users/dashboard`, `/users/devices`, `/users/devices/:id`, `/users/mcp-settings`, `/users/files`, `/users/logs`, `/users/settings`.
  - Admin Panel (`/admin/*`): `/admin/login`, `/admin/`, `/admin/dashboard`, `/admin/users`, `/admin/devices`, `/admin/logs`, `/admin/settings`.
- Refresh-safe via history router + Cloudflare Pages `hub/public/_redirects` (`/* /index.html 200` excluding `/api/*`, `/mcp/*`, `/ws/*`, `/.well-known/*`).
- All visuals via `src/components/ui` + `globals.css`; exact backend/agent `message` strings shown verbatim in toasts and log rows.
