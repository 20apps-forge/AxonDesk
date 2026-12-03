# 004 — v4 Complete Error Handling Matrix (Existing & Planned Hardening)

- **Baseline Reference:** Baseline v4 (`2026-12-03`)
- **UI Rule:** Global `Toast.jsx` + `CommandLogs.jsx` MUST render the **exact, unmodified backend/agent error message**; zero generic masked strings.

---

## Part A — Existing Verified Error Handlers (Source-Code Inventory)

| Layer | Location | HTTP / WS / Return Code | Exact Existing Error Behavior & Message |
|---|---|---|---|
| **CF Edge Middleware** | `hub/functions/_middleware.ts:128-149` | `403`, `503` | Rejects cross-origin/missing-header `/api/*` mutations (`"Cross-origin state mutation blocked."`); fail-closed `"HUB_DO Durable Object binding is not configured."` on missing binding |
| **CF Edge Auth Guard** | `hub/functions/_middleware.ts:189-211` | `401`, `403` | `"User authentication required."` (`/api/users/*` without user session); `"Administrator authentication required."` (`/api/admin/*` without admin session or `ADMIN_KEY`) |
| **CF Edge MCP Guard** | `hub/functions/_middleware.ts:240-315` | `401` | Emits `WWW-Authenticate: Bearer resource_metadata="..."` on `/mcp/hub`; rejects invalid `/mcp/c/:id/:slug` or missing `/mcp/:deviceId` token (`"Device ID and device token (?token= or Bearer) are required."`) |
| **CF Edge Unhandled** | `hub/functions/_middleware.ts:328-333`, `[[route]].ts` `onError` | `500` | Returns `{ ok: false, message: err.message }` cleanly as JSON |
| **Setup & Auth Routes** | `hub/functions/api/auth/[[route]].ts:153-158`, `do-worker:1798-2024` | `400`, `401`, `403`, `409`, `503` | Atomic `403 "Initial admin setup is already completed."`; `503 "Server ADMIN_KEY is not configured."`; `401 "Invalid administrator key."`; `409` duplicate email; `403` suspended account |
| **Pages Users Validation** | `hub/functions/api/users/[[route]].ts:47-51, 82-86, 201-205, 227-231, 289-293, 323-327, 365-375` | `400`, `413` | Zod `safeParse` validation on device create/update, MCP client create/update, `/commands`, `/tools`, `/files` (`413` for `> 5 MB` file / `> 10 MB` batch) |
| **OAuth 2.0 Consent & Token** | `hub/functions/api/oauth/authorize.ts:203-223, 318-402`, `token.ts`, `register.ts` | `400`, `401`, `403`, `302?error=` | Rejects unsupported `response_type`, bad CSRF (`403 "Invalid or expired authorization consent CSRF token."`), invalid client/redirect (`400`), user denial (`302 ?error=access_denied`) |
| **Node HTTP & WS Agent** | `server/wsAgent.mjs:146-157, 200-519`, `server/index.mjs:93-190` | `401`, `403`, `1002`, `1009`, `4003`, `4008` | `4008` auth timeout (`AUTH_TIMEOUT_MS`); `1009` frame `> 16 MB`; `1002` bad fragment/opcode; `4003` revoked token/suspended user; `DeviceDisconnected: Agent disconnected before completing request.` |
| **Python Desktop Agent** | `agent/guardrails.py`, `agent/tools.py`, `agent/agent.py` | Exception names / `ok: False` | `PathBlockedError`, `CommandBlockedError`, `PayloadTooLargeError`, `CircuitBreakerTriggered`, `CommandTimeoutError`, `BinaryFileUnsupported`, `FileNotFoundError`; exponential WSS reconnect (`2s..60s`) resetting only on `auth_ok` |
| **Frontend API & Auth Clients** | `hub/src/lib/api.js:50-58`, `hub/src/lib/auth.js:51-65`, `hub/src/App.jsx:80-115` | `status: 0` / HTTP pass-through | `normalizeApiPayload` preserves non-JSON HTML error bodies cleanly without throwing; `SetupGuard` renders `AuthUnavailable` + `Retry` button on `/setup-status` failure |

---

## Part B — Missing / Hardened Error Cases (`ERR4-01` .. `ERR4-16` Mapped to Phases)

| ID | Gap & Target Location | Target Error Code / Type | Exact Planned Error Behavior | Phase |
|---|---|---|---|---|
| `ERR4-01` | OAuth `/token` omitting `client_secret` on confidential client (`do-worker:4211`, `authDb.mjs:2483`) | `401 invalid_client` | `{ error: "invalid_client", error_description: "client_secret is required for confidential OAuth clients." }` | **Phase 01** (`BUG-01`) |
| `ERR4-02` | OAuth `/token` omitting `client_id` (`do-worker:4188`, `authDb.mjs:2460`) | `400 invalid_grant` | `{ error: "invalid_grant", error_description: "client_id is required and must match the issued authorization code." }` | **Phase 01** (`BUG-01`) |
| `ERR4-03` | Synthetic `"admin-key"` calling `/api/users/*` (`_middleware.ts:189`, `server/index.mjs:124`) | `403 Forbidden` | `{ ok: false, message: "Workspace requires a registered user or admin email account." }` + `404` inside `handleUserRegisterDevice` if `!user` | **Phase 01** (`BUG-02`) |
| `ERR4-04` | OAuth `/authorize` missing `code_challenge` for confidential client (`authorize.ts`, `oauthRoutes.mjs`, `do-worker`, `authDb.mjs`) | `400 invalid_request` | `{ error: "invalid_request", error_description: "PKCE code_challenge is required." }` | **Phase 01** (`BUG-04`) |
| `ERR4-05` | Brute-force auth & DCR bursts (`do-worker`, `authDb.mjs`, `auth/[[route]].ts`, `oauth/token.ts`) | `429 Too Many Requests` | Persistent SQLite `rate_limits` row exceeded → HTTP `429` + `Retry-After` + `"Too many attempts. Try again in X seconds."` | **Phase 01** (`BUG-05`) |
| `ERR4-06` | Node stale WS agent socket drop (`server/wsAgent.mjs`) | WS `4008` + fast `503`/`409` | Reaper closes unresponsive socket (`4008 "Heartbeat timeout"`), flips device `offline`, fails pending with `DeviceDisconnected` | **Phase 02** (`BUG-08`) |
| `ERR4-07` | Corrupt file transfer chunk / pull assembly (`do-worker`, `workspaceRoutes.mjs`, `agent/tools.py`) | `FileCorruptError` / `400`/`502` | `FileCorruptError: SHA-256 checksum mismatch.` on push or pull digest mismatch; aborts temp file cleanly | **Phase 02** (`BUG-14`) |
| `ERR4-08` | Node/DO pull on directory, missing, binary, or `> 5 MB` file (`tools.py`, `workspaceRoutes.mjs`, `do-worker`) | `400` / `404` / `413` | Propagates exact `FileNotFoundError`, `IsADirectoryError`, `BinaryFileUnsupported`, or `PayloadTooLargeError: File exceeds 5 MB limit.` | **Phase 02** (`BUG-14`) |
| `ERR4-09` | Agent sustained CPU/RAM threshold exceeded across ALL tools (`agent/guardrails.py`, `agent/tools.py`) | `ok: False` | `"Agent busy: resource threshold exceeded"` returned deterministically during `DEGRADED` cooldown (`30s`) across all 6 tools & `file_chunk` | **Phase 03** (`BUG-11`) |
| `ERR4-10` | Agent concurrent tool/file/chunk burst (`agent/guardrails.py`, `agent/tools.py`) | `ok: False` | Immediate non-blocking rejection `"Agent busy: task in progress"` instead of unbounded queueing | **Phase 03** (`BUG-12`) |
| `ERR4-11` | Agent malformed inputs, invalid base64, blocked multi-file target, missing `pwsh`, > 5 MB file (`tools.py`, `guardrails.py`) | Explicit typed error strings | `InvalidParameter`, `InvalidBase64Payload`, `FileExistsError`, `CommandBlockedError: PowerShell (pwsh) is not installed on this host.`, `PayloadTooLargeError` | **Phase 03** (`BUG-13`) |
| `ERR4-12` | Unvalidated `/api/users/tools` args or unknown tool (`users/[[route]].ts`, `workspaceRoutes.mjs`, `mcpRoutes.mjs`) | `400` / JSON-RPC `-32602` | Zod `discriminatedUnion` / SDK schema rejection with exact first validation issue message | **Phase 04** (`BUG-15`) |
| `ERR4-13` | `adminSettings` `0` or out-of-range `timeout_sec` (`do-worker:3272`, `authDb.mjs:1662`) + `pkce` casing (`do-worker:249`) | Clamp / `400 invalid_request` | Properly clamps `0`→min (`50`/`1`) instead of falling back to default via `||`; rejects non-`"S256"|"plain"` | **Phase 04** (`BUG-16`) |
| `ERR4-14` | Offline `get_system_info` with never-connected device (`do-worker:2586`, `workspaceRoutes.mjs:77`) | `ok: false` + logged audit row | Writes failure entry into `command_logs` (`error_message` preserved) before returning offline error | **Phase 04** (`BUG-17`) |
| `ERR4-15` | `McpClientsManager` copy on unstored `no_auth`/`query_token` secret (`McpClientsManager.jsx:287`) | Toast `warning`/`info` | Copies safe base/prefix or displays exact guidance (`Rotate secret to reveal full one-time URL`) without failing silently | **Phase 05** (`BUG-20`) |
| `ERR4-16` | Hub returning HTTP `401`/`403`/`404` or HTML error page on public status probe (`hub/src/App.jsx:79, 390`) | `hubOnline = false` | Distinguishes `res.ok && data?.ok === true` from `4xx`/HTML responses so badge never displays false `"Hub Online"` | **Phase 05** (`BUG-21`) |
