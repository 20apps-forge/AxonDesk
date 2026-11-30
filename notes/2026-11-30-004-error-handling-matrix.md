# 004 — Error Handling Inventory & Hardening Plan

- **Document ID:** `004`
- **Date:** 2026-11-30
- **Baseline Reference:** `project/BASELINE.md` (`2026-11-30T06:56:00-08:00`)

---

## 1. Existing Error Handling Already Implemented (Verified in Source)

### 1.1 Frontend (`hub/src/`)
| Layer | Current Handling | Verified Code Proof |
|---|---|---|
| **Global Toast & Report Bus** | `toast.success/warning/error/info` + `toast.report` preserve exact backend message verbatim (`sessionStorage` capped at 200 reports; ignored if storage unavailable). | `hub/src/lib/toast.js:23-61` |
| **API Fetch Client (`api.js`)** | `try/catch` around `fetch()` converts network exceptions to `{ ok: false, status: 0, message }`; `normalizeApiPayload` guards non-JSON/HTML error bodies so exact HTTP status & text surface cleanly. | `hub/src/lib/api.js:44-58`, `apiHelpers.js` |
| **Auth Fetch (`auth.js`)** | `.json().catch(...)` returns `"Unexpected server response (<status>)."` and surfaces network error `err.message`. | `hub/src/lib/auth.js:40-54` |
| **Route & Setup Guard** | `TierRouter` + `SetupGuard` hold rendering on `"Checking session..."` until `ready === true`, avoiding premature route flash. | `hub/src/App.jsx:334-359` |
| **UI Action Components** | `AdminUsersTable`, `AdminFleetTable`, `UserDevicesPage` (create/rotate), `CommandLogs`, `FileTransfer`, `UserSettingsPage` all wrap async calls in `try/finally` (resetting busy flags) and call `toast.report` with exact backend `res?.message`. | `CommandLogs.jsx:20-38`, `FileTransfer.jsx:13-28`, `AdminUsersTable.jsx:10-40` |

### 1.2 Edge Middleware & Pages Functions (`hub/functions/`)
| Layer | Current Handling | Verified Code Proof |
|---|---|---|
| **Missing DO Binding** | Returns `503 { ok: false, message: "HUB_DO Durable Object binding is not configured." }` with CORS headers applied. | `hub/functions/_middleware.ts:96-103` |
| **Unhandled Middleware Exceptions** | Top-level `try/catch` returns `500 { ok: false, message }` with CORS headers. | `hub/functions/_middleware.ts:198-203` |
| **Auth / RBAC / MCP Guards** | `/api/users/*` -> `401`; `/api/admin/*` -> `403`; `/mcp/:deviceId` missing token -> `401`, invalid token -> `401`, paused device -> `423`. | `hub/functions/_middleware.ts:137-191` |
| **Zod Input Validation** | `users/[[route]].ts` validates device register (`registerSchema`), command (`commandSchema`), tool (`toolSchema`), files (`filesSchema`) and returns `400` with first Zod issue message. | `hub/functions/api/users/[[route]].ts:37-51, 119-204` |
| **WS Upgrade Guard** | Rejects non-WebSocket upgrades on `/ws/agent` with HTTP `426`, missing `HUB_DO` with `503`. | `hub/functions/ws/agent.ts:6-18` |
| **Hono `onError`** | `auth`, `users`, `admin` Pages Functions catch unexpected exceptions and return JSON `500`. | `auth/[[route]].ts:224-227`, `users/[[route]].ts:214-217`, `admin/[[route]].ts:81-84` |

### 1.3 Durable Object (`hub/do-worker/src/index.ts`)
| Layer | Current Handling | Verified Code Proof |
|---|---|---|
| **Malformed WS JSON** | `webSocketMessage` wraps `JSON.parse` in `try/catch` and safely ignores malformed frames. | `hub/do-worker/src/index.ts:574-578` |
| **Unauthenticated WS Frame** | Replies `{ type: "auth_failed", message: "Unauthenticated socket." }` and closes `1008`. | `hub/do-worker/src/index.ts:633-640` |
| **Device Lookup / Pause / Offline** | Returns `404` unknown device, `423` device paused (`writeLog(..., "rejected")`), `503` offline / `200` cached offline `get_system_info`, `504` dispatch timeout, `502` agent tool failure. | `hub/do-worker/src/index.ts:1572-1658, 1686-1696` |
| **Atomic Initial Setup** | `transactionSync` prevents concurrent double-admin race (`403`). | `hub/do-worker/src/index.ts:990-1018` |

### 1.4 Node Production Server (`server/`) & Python Agent (`agent/`)
| Layer | Current Handling | Verified Code Proof |
|---|---|---|
| **Node Auth Routes & SQLite** | `verifySameOriginOrHeader` CSRF check (`403`), `JSON` parse check (`400`), SQLite `ROLLBACK` on bootstrap failure (`500`), self/last-admin RBAC guards (`400`), unique email (`409`). | `server/authRoutes.mjs:69-100, 109-112`, `server/authDb.mjs:312-316, 609-618` |
| **Agent 5-Layer Guardrails** | Pre-execution RAM/CPU breaker (`CircuitBreakerTriggered`), `asyncio.TimeoutError` + `kill_process_tree` (`taskkill /T /F` + `psutil`), 32 KB output truncation, 100 KB / 500 line read cap, binary file detection (`BinaryFileError`), protected root delete block (`DeleteBlocked`), `allowed_directories` enforcement (`PathAccessDenied`), exponential WS reconnect (`1s..30s`). | `agent/guardrails.py:121-335`, `agent/tools.py:51-112, 157-335`, `agent/agent.py:285-324` |

---

## 2. Missing Error Handling to Add (Exact Gaps & Phase Assignment)

| Gap ID | Layer & File | Missing / Broken Error Handling | Target Behavior to Implement | Phase |
|---|---|---|---|---|
| **ERR-01** | `hub/src/lib/auth.js` + `AppRouter.jsx` | Silently swallows `/api/auth/setup-status` `500`/`503`/network failure and bypasses `/setup` gate. | **DONE (Phase 01):** Keep `initialized = null`, expose `authError`, render clear error banner + `Retry` button in `SetupGuard`. | **Phase 01 (Done)** |
| **ERR-02** | `server/index.mjs` | Unmatched `/mcp/*` and `/ws/*` paths fall through to SPA `200 index.html` instead of JSON/426 errors; `/api/users/*` & `/api/admin/*` return `404`. | **DONE (Phase 01):** Mount real handlers; return JSON `404` for unknown `/api/*` & `/mcp/*`, HTTP `426` for non-WS `/ws/*`. | **Phase 01 (Done)** |
| **ERR-03** | `hub/functions/_middleware.ts` | Missing `403 Cross-origin state mutation blocked.` CSRF guard on `/api/*` mutations. | **DONE (Phase 01):** Reject cross-origin or headerless cookie mutations with `403`. | **Phase 01 (Done)** |
| **ERR-04** | `hub/do-worker/src/index.ts` | No `400` error when admin attempts to suspend/demote self or last active admin. | **DONE (Phase 01):** Return `400` with explicit self-lockout / last-admin message inside `transactionSync`. | **Phase 01 (Done)** |
| **ERR-05** | `hub/do-worker/src/index.ts` | Missing authentication check before killing active WS sockets; unauthenticated caller faces no rejection before disrupting others. | **DONE (Phase 02):** Verify `?token=` / `type: "auth"` before closing existing sockets; ignore unauthenticated closes and track authenticated sockets via `getAuthenticatedDeviceSockets`. | **Phase 02 (Done)** |
| **ERR-06** | `agent/agent.py` | Uncaught exception inside `heartbeat_loop` dies silently without closing socket or triggering reconnect. | **DONE (Phase 02):** Wrap `heartbeat_loop` in `try/except Exception` logging failure, closing WS to trigger reconnect, and awaiting cancellation cleanly in `finally`. | **Phase 02 (Done)** |
| **ERR-07** | `hub/do-worker/src/index.ts` | DO 15s timer races agent 15s timer, reporting generic timeout instead of exact agent stderr/timeout/kill reason. | **DONE (Phase 02):** Add +3s DO deadline margin (`effectiveTimeoutSec * 1000 + 3000`), track `timedOutRequests`, and sweep expired `pending:*` KV keys in DO `alarm()`. | **Phase 02 (Done)** |
| **ERR-08** | `FileTransfer.jsx`, `users/[[route]].ts`, `AxonHubDO`, `agent/tools.py` | Missing pre-upload file size limit (`413`/`400`), missing error when multi-file target is an existing file, and no stale chunk eviction error. | **DONE (Phase 03):** Enforce 5 MB/file, 10 MB/batch, 20-file caps in UI + Edge + DO + Node (`413`/`400`); reject multi-file overwrite onto existing regular files (`Target path is an existing file`). | **Phase 03 (Done)** |
| **ERR-09** | `CommandLogs.jsx` & `AxonHubDO` | Successful commands (`exit_code === 0`) or non-zero exit commands drop `stdout`/`stderr` in DO logs. | **DONE (Phase 03):** Persist capped `stdout`/`stderr` into `command_logs.output` (+ `PRAGMA` migration) and render immediately in `CommandLogs.jsx` `Last output` card. | **Phase 03 (Done)** |
| **ERR-10** | `PublicHome.jsx` & `App.jsx` | Public landing shows `"WSS Active"` and `AdminLayout` shows `"Hub Online"` even when API returns HTTP `503`/`500` or network failure. | **DONE (Phase 04):** Live reachability tracked across `UserWorkspace`, `AdminPanel`, and `PublicShell`; `PublicHome` requires `status.ok && status.service === "online"` and shows `Hub Offline` / `Registration Closed` accurately. | **Phase 04 (Done)** |
| **ERR-11** | `UserDevicesPage.jsx:196-207`, `UserSettingsPage.jsx` | Double-clicks allowed on detail Pause/Remove; `admin-key` session gets avoidable `400` submitting profile form. | **DONE (Phase 04):** Guarded detail Rotate/Pause/Remove with `busy` lock; replaced profile form for `admin-key` sessions with informational `<Card>`. | **Phase 04 (Done)** |
| **ERR-12** | `hub/functions/mcp/[deviceId].ts` | `write_file` schema doesn't enforce `content` or `content_base64` presence at MCP boundary. | **DONE (Phase 03):** Validate `content !== undefined || content_base64 !== undefined` in both Edge MCP and Node tool dispatchers with explicit error response. | **Phase 03 (Done)** |
