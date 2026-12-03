# AxonDesk Architecture Specification

Frozen technical contract between the Edge Hub and Desktop Agent. Later phases must implement exactly this — deviations require updating this document first.

## 1. Topology

```
ChatGPT / Claude ──MCP (Streamable HTTP)──> Cloudflare Worker ──WSS──> AxonDesk.exe (Windows agent)
                                                    │
                                                    └── Static Assets: PWA dashboard (React)
```

- **Edge Hub** (`hub/functions/` + `hub/do-worker/src/index.ts`): Hono on Cloudflare Pages Functions + Companion SQLite-backed Durable Object (`AxonHubDO`, binding `HUB_DO`) holding all device state, live WebSocket Hibernation agent sockets, rate limits, and command logs.
- **Standalone Node Hub** (`server/`): Unified Node.js + Hono + `node:sqlite` + RFC 6455 WebSocket broker (`wsAgent.mjs`) + `@modelcontextprotocol/sdk` Streamable HTTP server with 100% API/schema parity for self-hosted deployments.
- **Desktop Agent** (`agent/`): Python 3.12 → Nuitka onefile `AxonDesk.exe`. Dials OUT to `wss://<hub>/ws/agent` (survives NAT; no inbound ports), executes whitelisted tools asynchronously via `asyncio.to_thread` under 5-layer hardware guardrails, with optional system tray via `pystray`.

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
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL DEFAULT '',
  name          TEXT,
  nickname      TEXT NOT NULL,                      -- 2–32 chars [a-zA-Z0-9 _-], unique per user (case-insensitive)
  hostname      TEXT,
  token_hash    TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'offline',    -- online | degraded | offline | paused
  os_info       TEXT,
  cpu_percent   REAL,
  cpu_count     INTEGER,
  ram_percent   REAL,
  ram_used_mb   REAL,
  ram_total_mb  REAL,
  disk_total_gb REAL,
  disk_free_gb  REAL,
  uptime_sec    REAL,
  last_seen     TEXT,
  paused        INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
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
  code_or_token_hash    TEXT PRIMARY KEY,           -- SHA-256 hash of single-use auth_code, access_token, or refresh_token
  kind                  TEXT NOT NULL,              -- auth_code | access_token | refresh_token
  client_id             TEXT NOT NULL,
  user_id               TEXT NOT NULL,
  code_challenge        TEXT,                       -- Mandatory PKCE challenge for authorization_code flow
  code_challenge_method TEXT,                       -- S256 | plain
  redirect_uri          TEXT,
  expires_at            TEXT NOT NULL,
  created_at            TEXT NOT NULL
);

CREATE TABLE rate_limits (
  key      TEXT PRIMARY KEY,                        -- Scope + client IP bucket (e.g. rl:auth_login:<ip>)
  count    INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
CREATE INDEX idx_rate_limits_reset_at ON rate_limits(reset_at);
```

## 3. WebSocket Protocol — `GET /ws/agent`

Agent connects with `?device_id=<id>&token=<device_token>`. All frames are JSON.

### 3.1 `auth` (agent → hub, first frame)

```json
{ "type": "auth", "device_id": "pc-01", "token": "<device_token>", "name": "Office-PC", "os_info": "Windows 11 Pro" }
```
Hub validates `sha256(token)` against `devices.token_hash`; replies `auth_ok` or closes with `auth_failed`.

### 3.2 `heartbeat` (agent → hub, every 10s + immediate on local tray pause/resume)

```json
{ "type": "heartbeat", "device_id": "pc-01",
  "hostname": "WORKSTATION-01", "cpu_percent": 12.4, "cpu_count": 8,
  "ram_percent": 41.0, "ram_used_mb": 6560, "ram_total_mb": 16384,
  "disk_total_gb": 512.0, "disk_free_gb": 340.5, "uptime_sec": 86400,
  "agent_state": "online" }
```
Updates `devices` telemetry columns, synchronizes `devices.paused` (`1` when `agent_state === "paused"`, `0` when `"online"`/`"degraded"` unless Hub-paused), and updates `last_seen`. Missed 3 heartbeats (30s) → `status = 'offline'` (Node `wsAgent.mjs` also sends `0x9` Ping frames every 10s and closes stale sockets with `4008`).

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

### 3.5 `file_chunk` (both directions: `POST /api/users/files` push & `POST /api/users/files/pull` pull)

```json
{ "type": "file_chunk", "transfer_id": "uuid", "seq": 0, "total": 12,
  "name": "report.pdf", "destination": "C:/Users/me/Downloads",
  "op": "push" | "pull", "data": "<base64 64KB chunk>", "sha256": "<hex>" }
```
Enforces `5 MB` per file (`5,242,880` bytes), `10 MB` per batch (`10,485,760` bytes), and `20` files max per batch. Final chunk (`seq == total - 1`) triggers end-to-end SHA-256 verification (`FileCorruptError` on mismatch). For `op: "pull"`, the agent reads the safe whitelisted file in a worker thread, returns base64 + `sha256` + `size`, and the Hub verifies the SHA-256 digest before returning to the browser.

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
| `list_devices` (`/mcp/hub` only) | — | `{ ok, count, devices: [{ id, nickname, hostname, status, paused, os_info, cpu_percent, cpu_count, ram_percent, disk_total_gb, disk_free_gb, uptime_sec, last_seen }] }` |
| `get_system_info` | `{ device? }` | `{ os_info, hostname, cpu_percent, cpu_count, ram_percent, ram_used_mb, ram_total_mb, disk_total_gb, disk_free_gb, uptime_sec, agent_state }` |
| `execute_command` | `{ device?, command, timeout_sec?, shell?, cwd? }` | `{ stdout, stderr, exit_code, timed_out, truncated, duration_ms }` |
| `read_file` | `{ device?, path, offset?, length?, encoding? }` | `{ content, size, offset, bytes_read, truncated }` |
| `write_file` | `{ device?, path, content?, content_base64?, mode?, encoding? }` | `{ path, bytes_written, mode }` |
| `list_directory` | `{ device?, path?, recursive? }` | `{ path, entries: [{ name, type, size, modified_at }], count, truncated }` |
| `delete_path` | `{ device?, path, recursive? }` | `{ path, deleted: true, type }` |

Every `tools/call` result is `{ ok, device?, device_id?, message, data? }` where `message` is the exact agent/hub response.

## 5. Five-Layer Hardware Guardrails (agent-side, mandatory)

1. **Pre-execution circuit breaker** — sample `psutil` every 2s (`_CPU_SAMPLE_WINDOW_SEC = 2.0`); if RAM > `max_ram_percent` (default 85%) or CPU > `max_cpu_percent` (default 90%) is sustained for 10s (`CIRCUIT_BREAKER_SUSTAINED_SEC = 10.0`) → latches `DEGRADED`; new tool and `file_chunk` requests are rejected across all tools with `"CircuitBreakerTriggered: Agent busy: resource threshold exceeded..."`; auto-recovers after 30s (`CIRCUIT_COOLDOWN_SEC = 30.0`) of healthy readings.
2. **Low-priority & non-blocking execution** — all subprocesses spawned with `BELOW_NORMAL_PRIORITY_CLASS | CREATE_NEW_PROCESS_GROUP` on Windows (`nice(10)` on POSIX), and all blocking disk/directory/chunk/taskkill operations offloaded to worker threads via `asyncio.to_thread`.
3. **Single-task non-blocking concurrency lock** — `max_concurrent = 1`; concurrent tool or chunk requests fail-fast immediately with `"Agent busy: task in progress"` without stalling the asyncio event loop.
4. **Hard timeout + tree kill** — default 15s, clamped to `[1, 30]`s; on expiry `taskkill /PID <pid> /T /F` (Windows) or `psutil` tree kill terminates the entire process tree in a worker thread; result `status = "timeout"`.
5. **Output & payload caps** — file reads capped at 100 KB / 500 lines (`5 MB` max source file size, `64 KB` binary null-byte probe); file writes capped at `5 MB` per file / `10 MB` per batch; `list_directory` capped at 500 entries; stdout+stderr capped at 32 KB (`\n...[truncated at 32 KB]` appended).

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
