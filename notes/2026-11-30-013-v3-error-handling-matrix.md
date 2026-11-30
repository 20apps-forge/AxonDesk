# 004 — Error Handling Inventory & Hardening Plan (Baseline v3)

- **Baseline Reference:** `project/BASELINE.md` (v3 — `2026-11-30T09:19:00-08:00`)
- **Audit Reference:** `notes/2026-11-30-008-production-forensic-audit-report.md`
- **Design Rule (AGENTS.md §1G):** Always surface the **exact, unmodified** backend or agent error message to the UI via global `Toast` and execution logs. Never swallow or mask failures with generic placeholders.

---

## 1. Existing Error Handling Already Verified in Source Code

| Layer | File(s) | Currently Implemented Error Handling (Verified) |
|---|---|---|
| **Frontend API Client** | `hub/src/lib/apiHelpers.js`, `hub/src/lib/api.js` | Safely parses JSON; detects HTML fallback responses (SPA misroutes) and reports exact HTTP status + backend `message`; propagates errors to `Toast` without masking |
| **Frontend Auth & Setup Gate** | `hub/src/lib/auth.js`, `hub/src/App.jsx` | Fail-closed `/setup-status` check (`initialized = null`, shows `authError` + `Retry` button instead of wrongly redirecting to `/setup` on network failure) |
| **Frontend UI Forms & Modals** | `UserLoginPage`, `UserRegisterPage`, `AdminLoginPage`, `UserDevicesPage`, `McpClientsManager`, `FileTransfer`, `AdminUsersTable` | Displays exact `400`/`401`/`403`/`404`/`409`/`413`/`500`/`503` backend messages (e.g., `NicknameConflict: Device nickname "..." is already in use.`) via `toast.error(msg)` + inline error banners |
| **Cloudflare Edge Middleware** | `hub/functions/_middleware.ts` | Returns `503` if `HUB_DO` unbound, `403` on disallowed CSRF `Origin`, `401` on missing `/api/users/*` or `/mcp/*` auth (with RFC 9728 `WWW-Authenticate` header on `/mcp/hub`), `403` on non-admin `/api/admin/*`, `500` JSON catch-all |
| **Pages Functions & Node REST** | `hub/functions/api/*`, `server/{authRoutes,workspaceRoutes,oauthRoutes,mcpRoutes}.mjs` | Zod / input validation returning exact `400` messages; `409` on duplicate email/nickname/device ID; `413` on file >5 MB / batch >10 MB / >20 files; `426` on non-WS request to `/ws/agent`; `404` JSON on unknown `/api/*` and `/mcp/*` |
| **Durable Object & Node SQLite** | `hub/do-worker/src/index.ts`, `server/authDb.mjs` | Atomic SQLite transactions; self-lockout & last-admin protection (`400`); device quota exceeded (`403`); suspended account enforcement (`403`); device offline/paused checks (`503`/`409`); MCP JSON-RPC error formatting |
| **Python Desktop Agent** | `agent/{agent,tools,guardrails,tray}.py` | 5-layer hardware guardrails (`CircuitBreakerTripped` on high CPU/RAM, `CommandTimeout` with process-tree kill, 32 KB output truncation, path sandbox `AccessDenied`, `AgentPaused`, `FileTransferFailed`); headless fallback when `pystray`/`pillow` unavailable |

---

## 2. Missing / Defective Error Handling Identified in Baseline v3 Audit (`ERR2-01` .. `ERR2-14`)

Every item below maps directly to a verified audit bug and will be implemented inside its locked phase:

| Error ID | Audit Ref | Current Broken / Missing Behavior | Planned Exact Error Handling & Status Code | Target Phase |
|---|---|---|---|---|
| `ERR2-01` | `AUDIT-01` | `_middleware.ts` catches `RangeError` on WS `101` clone and returns `500` JSON, killing all agent upgrades | Bypass `Response` cloning for `response.status === 101` / `response.webSocket` so valid WS upgrades succeed cleanly (and non-WS calls still get `426`) | **Phase 01** |
| `ERR2-02` | `AUDIT-02` | `AxonHubDO.createMcpClient` silently ignores snake_case `auth_mode`/`auth_type` and creates wrong `no_auth` client with HTTP `201` | Normalize both `auth_mode`/`authMode` and `auth_type`/`authType`; return exact `400` on invalid enum or invalid `redirect_uris` | **Phase 01** |
| `ERR2-03` | `AUDIT-03` | Agent logs nothing and tight-loops at 0ms when Hub closes cleanly or sends `auth_failed` | Log exact WS close code/reason + exponential backoff delay on clean close; keep backoff escalating on `auth_failed` | **Phase 01** |
| `ERR2-04` | `AUDIT-04` | OAuth `token` endpoint succeeds if `redirect_uri` is omitted | Return `400 { error: "invalid_grant", error_description: "redirect_uri is required and must match the authorization request." }` | **Phase 02** |
| `ERR2-05` | `AUDIT-05` | OAuth `refresh_token` succeeds for confidential clients when `client_secret` is omitted | Return `401 { error: "invalid_client", error_description: "client_secret is required for this confidential OAuth client." }` | **Phase 02** |
| `ERR2-06` | `AUDIT-06` | Anonymous DCR inserts unlimited DB rows; empty `redirect_uris` fails open; invalid `code_challenge_method` accepted at `/authorize` | Return `429 { error: "too_many_requests", error_description: "..." }` on DCR rate/cap limit; `400 invalid_request` on empty `redirect_uris` or unsupported `code_challenge_method` | **Phase 02** |
| `ERR2-07` | `AUDIT-09` | OAuth consent POST without `Origin` header passes unchecked | Return `403 { error: "invalid_request", error_description: "Invalid or expired authorization consent CSRF token." }` when form/cookie CSRF token mismatches | **Phase 02** |
| `ERR2-08` | `AUDIT-16` | Unmatched `/.well-known/*` returns `200 text/html` on Node | Return `404 { ok: false, message: "Not found." }` JSON on unmatched `/.well-known/*` | **Phase 02** |
| `ERR2-09` | `AUDIT-14` | Disconnected agent causes callers to wait 15–33s for generic timeout | Fail fast immediately on WS close with `503` / exact `DeviceDisconnected: Agent disconnected before completing request.` | **Phase 03** |
| `ERR2-10` | `AUDIT-15` | Node WS never times out idle unauthenticated sockets and has no cumulative buffer/fragment cap | Close idle unauthenticated socket after 10s (`4008 Authentication timeout`); close oversized buffer/fragments (`1009 Message too big`) | **Phase 03** |
| `ERR2-11` | `AUDIT-18` | DO `handleToolCall` silently writes 0 bytes when `write_file` omits `content` & `content_base64` | Return `400 { ok: false, message: "write_file requires 'content' or 'content_base64'." }` (matching Node) | **Phase 03** |
| `ERR2-12` | `AUDIT-19` | `handle_file_chunk` silently writes corrupted file if chunks are missing or `transfer_id` is empty, and has no max transfer cap | Return `file_chunk_ack` with `ok: false` and exact `FileTransferFailed: Missing transfer_id`, `Incomplete file transfer: received X/Y chunks`, or `Transfer exceeds 10 MB limit` | **Phase 04** |
| `ERR2-13` | `AUDIT-19` | `list_directory` can OOM on deep trees; `write_file` bypasses `CircuitBreaker` & size cap | Truncate cleanly at global `MAX_TOTAL_DIR_ENTRIES` with `truncated: true`; return exact `CircuitBreakerTripped` or `WriteFileTooLarge: Payload exceeds 5 MB limit.` | **Phase 04** |
| `ERR2-14` | `AUDIT-23` | `/admin/login` defaults to Admin Key tab even when `ADMIN_KEY` is unset, causing immediate `503` | Default to `"Admin Email"` tab when `adminKeyConfigured === false` so operators don't hit an avoidable `503` | **Phase 05** |
