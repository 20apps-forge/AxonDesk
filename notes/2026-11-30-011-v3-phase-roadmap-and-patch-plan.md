# 002 — A-to-Z 5-Phase Implementation Roadmap & Exact Code-Patch Plan (Baseline v3)

- **Baseline Reference:** `project/BASELINE.md` (v3)
- **Scope Lock Reference:** `notes/2026-11-30-010-v3-production-audit-and-scope-lock.md`
- **Execution Order:** Strict sequential execution (`Phase 01` → `Phase 02` → `Phase 03` → `Phase 04` → `Phase 05`). Each phase requires explicit user approval before starting.

---

## PHASE 01 — Critical Production Showstoppers (`AUDIT-01`, `AUDIT-02`, `AUDIT-03`)

**Objective:** Eliminate all 3 deployment blockers so Cloudflare Pages WebSockets work, Cloudflare authenticated MCP clients work across all 5 auth modes, and the Python desktop agent never enters a 0ms reconnect spin-loop.

### Patch 1.1 (`AUDIT-01`) — `hub/functions/_middleware.ts:312-315`
- **Problem:** `new Response(response.body, response)` throws `RangeError` on `101 Switching Protocols` WebSocket upgrades from `hub/functions/ws/agent.ts`.
- **Exact Patch Blueprint:**
```ts
    const response = await next();
    // Preserve WebSocket upgrade responses (status 101 / .webSocket) verbatim — cloning throws RangeError in workerd
    if (
      response.status === 101 ||
      (response as unknown as { webSocket?: unknown }).webSocket
    ) {
      return response;
    }
    const cloned = new Response(response.body, response);
    applyCorsHeaders(cloned.headers, request, env);
    return cloned;
```

### Patch 1.2 (`AUDIT-02`) — `hub/do-worker/src/index.ts:3277-3330`
- **Problem:** `hub/functions/api/users/[[route]].ts:212` forwards `{ userId, origin, name, auth_mode, auth_type, redirect_uris }`, while `AxonHubDO.createMcpClient` reads only `body.authMode`, `body.authType`, `body.redirectUris`.
- **Exact Patch Blueprint:** Accept both snake_case and camelCase in `createMcpClient` (and explicitly forward both or keep canonical keys):
```ts
  private async createMcpClient(body: {
    userId?: string;
    name?: string;
    authMode?: string;
    auth_mode?: string;
    authType?: string;
    auth_type?: string;
    redirectUris?: unknown;
    redirect_uris?: unknown;
    origin?: string;
  }): Promise<Response> {
    ...
    const rawMode = String(body.authMode ?? body.auth_mode ?? "no_auth").trim();
    ...
    if (authMode === "auth") {
      const candidate = String(body.authType ?? body.auth_type ?? "bearer").trim();
      ...
    }
    if (authType === "oauth2") {
      const parsed = parseRedirectUris(body.redirectUris ?? body.redirect_uris);
      ...
    }
```

### Patch 1.3 (`AUDIT-03`) — `agent/agent.py:185-204, 308-360`
- **Problem:** `backoff` resets on TCP open before `auth_ok`; clean WS close exits `async for raw in ws:` cleanly without sleeping.
- **Exact Patch Blueprint:**
  1. Track `self._authenticated_this_conn = False` and `self._backoff = BACKOFF_INITIAL_SEC` on the agent instance.
  2. Reset `self._backoff = BACKOFF_INITIAL_SEC` inside `handle_incoming` ONLY when `mtype == "auth_ok"` (not on WS connect).
  3. After `async with websockets.connect(...)` exits normally (when `not self.stopping`), apply the exact same exponential backoff sleep (`await asyncio.sleep(self._backoff); self._backoff = min(self._backoff * 2, BACKOFF_MAX_SEC)`) and log the clean close reason/code.
  4. On `auth_failed`, keep backoff advancing (never reset to 1s).
- **Phase 01 Verification Gate:**
  - `npm --prefix hub run typecheck`
  - `python3 -m unittest agent/test_agent.py -v` (with new unit tests asserting backoff executes on clean close and `auth_failed` does not reset backoff)
  - `npm --prefix hub run build`

---

## PHASE 02 — OAuth 2.0 Security, RFC Compliance & CSRF Hardening (`AUDIT-04`, `AUDIT-05`, `AUDIT-06`, `AUDIT-09`, `AUDIT-16`)

**Objective:** Close all OAuth 2.0 RFC/security bypasses, prevent anonymous DCR database bloat, harden HTML consent forms against CSRF, and fix `/.well-known/*` discovery probing.

### Patch 2.1 (`AUDIT-04`) — `server/authDb.mjs:2382` & `hub/do-worker/src/index.ts:4026`
- **Exact Patch Blueprint:** If `tok.redirect_uri` is recorded on the auth code, require `redirect_uri` to be present AND strictly equal:
```js
if (tok.redirect_uri && tok.redirect_uri !== ruri) {
  return { status: 400, body: { error: "invalid_grant", error_description: "redirect_uri mismatch or missing." } };
}
```
(Same condition in `hub/do-worker/src/index.ts:4026`: `if (tok.redirect_uri && tok.redirect_uri !== redirectUri)`.)

### Patch 2.2 (`AUDIT-05`) — `server/authDb.mjs:2495-2507` & `hub/do-worker/src/index.ts:4140-4155`
- **Exact Patch Blueprint:** Require `client_secret` on `refresh_token` whenever the registered OAuth client has a `secret_hash` (unless explicitly registered as a public PKCE-only client with `token_endpoint_auth_method === 'none'` — if we support PKCE public clients from DCR, store or check `secret_hash` consistently; for confidential clients with `secret_hash`, reject missing or wrong `client_secret` with `401 invalid_client`).
  - Note: Check `token_endpoint_auth_method` on `oauthDynamicRegister`: if `"none"`, store `secret_hash = ""` (or explicit public marker) so PKCE-only public MCP clients (like Claude/Cursor DCR with `token_endpoint_auth_method: "none"`) still work via PKCE, while confidential clients (`secret_hash` non-empty) ALWAYS require `client_secret` on both `authorization_code` (when no PKCE) and `refresh_token`!

### Patch 2.3 (`AUDIT-06`) — `server/authDb.mjs:2124-2270`, `hub/do-worker/src/index.ts:3756-3887`, `hub/functions/api/oauth/register.ts`, `server/oauthRoutes.mjs`
- **Exact Patch Blueprint:**
  1. **Unbound DCR Cleanup & Cap:** Before inserting an unbound (`user_id = ''`) DCR client, prune unbound DCR rows older than `24 hours`, enforce a global cap (e.g., max `100` active unbound DCR rows), and enforce a lightweight per-IP/per-window registration rate limit (returning HTTP `429` `too_many_requests` when exceeded).
  2. **Fail-Closed `redirect_uris`:** Change `if (pub.redirect_uris.length > 0 && !pub.redirect_uris.includes(ruri))` to `if (pub.redirect_uris.length === 0 || !pub.redirect_uris.includes(ruri))` in both `oauthClientLookup` and `oauthIssueCode` (both Node & DO).
  3. **Strict `code_challenge_method`:** Reject any value other than `"S256"` or `"plain"` at `/api/oauth/authorize` (both GET and POST) with `400 invalid_request`.

### Patch 2.4 (`AUDIT-09`) — `hub/functions/api/oauth/authorize.ts`, `server/oauthRoutes.mjs`, `server/index.mjs`, `server/authRoutes.mjs`
- **Exact Patch Blueprint:**
  1. On `GET /api/oauth/authorize`, generate a random 32-byte hex `csrfToken`, set an `HttpOnly; SameSite=Lax; Path=/api/oauth/authorize; Max-Age=600` cookie (`axondesk_oauth_csrf`, `Secure` on HTTPS), and embed `<input type="hidden" name="csrf_token" value="..." />` in the consent HTML form.
  2. On `POST /api/oauth/authorize`, verify constant-time equality between form `csrf_token` and cookie `axondesk_oauth_csrf` (clear cookie after use; reject with `403` on mismatch/missing).
  3. In `server/authRoutes.mjs:116-120`, remove the redundant hardcoded `parseAllowedOrigins()` check when already mounted under `server/index.mjs`, OR accept `getAllowedOrigins` option so standalone tests and production use the exact same single origin allowlist.

### Patch 2.5 (`AUDIT-16`) — `server/index.mjs:200-208` & `hub/public/sw.js:30-36`
- **Exact Patch Blueprint:**
  1. Add `app.all("/.well-known/*", (c) => c.json({ ok: false, message: "Not found." }, 404));` right next to `/api/*` and `/mcp/*` in `server/index.mjs`.
  2. Add `url.pathname.startsWith("/.well-known/")` to the bypass list in `hub/public/sw.js:30-36` and bump `CACHE_NAME` to `axondesk-v4`.
- **Phase 02 Verification Gate:**
  - `npm --prefix hub run typecheck`
  - `node --test server/authLogic.test.mjs` (new tests for OAuth `redirect_uri` omission, `refresh_token` missing secret, DCR cap/cleanup, `code_challenge_method`, consent CSRF token, and `/.well-known/openid-configuration` 404 JSON)

---

## PHASE 03 — Backend Engine Parity, DB Integrity & WebSocket Reliability (`AUDIT-07`, `AUDIT-08`, `AUDIT-11`, `AUDIT-12`, `AUDIT-13`, `AUDIT-14`, `AUDIT-15`, `AUDIT-17`, `AUDIT-18`)

**Objective:** Achieve 100% functional, protocol, and database parity between Standalone Node (`server/`) and Cloudflare `AxonHubDO` (`hub/do-worker/`).

### Patch 3.1 (`AUDIT-07`) — `server/workspaceRoutes.mjs:569-582` & `server/authDb.mjs:1551-1584`
- On `nextPaused === false`: send `broker.sendControlToDevice(id, { type: "control", action: "resume", reason: "Resumed by administrator" })`, pass `hasLive = broker.hasLiveSocket(id)` into `adminKillDevice(id, nextPaused, hasLive)`, and set DB `status = hasLive ? "online" : "offline"`.

### Patch 3.2 (`AUDIT-08`) — `server/authRoutes.mjs:299-360`
- Pass `broker` (optional callback `onUserRevoked`) into `createAuthRoutes` OR close sockets on suspend/delete identically to `workspaceRoutes.mjs`, and document/unify behavior so `/api/auth/users` never leaves live sockets open when a user is suspended or deleted.

### Patch 3.3 (`AUDIT-11`) — `hub/do-worker/src/index.ts:1148-1154` & `server/authDb.mjs:1126-1128`
- Update heartbeat state normalization in BOTH engines:
```ts
const agentPaused = msg.paused === true || rawState === "paused";
const normalizedState =
  row?.paused === 1 || agentPaused
    ? "paused"
    : rawState === "degraded"
      ? "degraded"
      : "online";
```

### Patch 3.4 (`AUDIT-12` & `AUDIT-13`) — `hub/do-worker/src/index.ts:2815-2885, 3033-3036` & `server/authDb.mjs:896-937`
- **`adminDeleteUser` (DO):** Add `DELETE FROM oauth_tokens WHERE user_id = ?` and `DELETE FROM mcp_clients WHERE user_id = ?`.
- **`adminDeleteUser` (Node):** Add `DELETE FROM command_logs WHERE user_id = ?`.
- **`adminUpdateUser` (Both):** When suspending (`status === "suspended"` / `!nextActive`), also execute `DELETE FROM oauth_tokens WHERE user_id = ?`.
- **`handleAdminUpdateUser` (DO):** Support optional `body.password` reset (8–128 chars, PBKDF2-SHA256 hash) matching `server/authDb.mjs:896-902`.

### Patch 3.5 (`AUDIT-14`) — `hub/do-worker/src/index.ts:1226-1239` & `server/wsAgent.mjs:120-150`
- Track `pendingDevice: Map<string, string>` (`requestId -> deviceId`) in both DO and Node broker.
- When the last live socket for `deviceId` closes (`remaining.length === 0` / `set.size === 0`), immediately resolve all pending promises for `deviceId` with `{ ok: false, message: "DeviceDisconnected: Agent disconnected before completing request.", error: "DeviceDisconnected: Agent disconnected before completing request." }` instead of waiting 15–33s.

### Patch 3.6 (`AUDIT-15`) — `server/wsAgent.mjs:46-85, 361-405`
- Send `{ type: "auth_ok", device_id, paused, guardrails }` on pre-auth upgrade (`preAuth === true`), matching `AxonHubDO:1035-1046`.
- Add a 10-second `authTimer` on unauthenticated sockets (`preAuth === false`) that closes with `4008 Authentication timeout` if `type: "auth"` is not completed.
- Enforce a cumulative `16 * 1024 * 1024` byte limit on `client._buffer` and cumulative `client._fragments` length (closing with `1009 Message too big` if exceeded).

### Patch 3.7 (`AUDIT-17`) — `hub/do-worker/src/index.ts:1245-1275, 1356-1373`
- Prune expired `sessions` (`WHERE expires_at <= ?`) on `issueSession` and prune expired `sessions` + `oauth_tokens` inside `alarm()`.

### Patch 3.8 (`AUDIT-18`) — `hub/do-worker/src/index.ts`, `server/workspaceRoutes.mjs`, `server/authDb.mjs`, `hub/functions/api/users/[[route]].ts`
- Align `CHUNK_CHAR_SIZE = 65_536` (64 KB base64 chars — safe under WS frame limits on both CF Workers and Node).
- Align fallback `max_devices` when owner row is missing/unset to `5` consistently across DO, Node, and Demo.
- Add `write_file` payload validation (`content === undefined && content_base64 === undefined` → `400`) in `AxonHubDO.handleToolCall`.
- Add `shell: z.enum(["auto", "powershell"]).optional()` to `commandSchema` in `hub/functions/api/users/[[route]].ts:278-308` and pass it through to DO.
- **Phase 03 Verification Gate:**
  - `npm --prefix hub run typecheck`
  - `node --test server/authLogic.test.mjs` (new tests for resume control frame, local pause heartbeat, delete/suspend cascade, fail-fast disconnect, WS buffer/auth-timeout, `write_file` validation)

---

## PHASE 04 — Python Desktop Agent Lifecycle & Tool Guardrails (`AUDIT-10`, `AUDIT-19`)

**Objective:** Guarantee clean system-tray shutdown on Windows and close every memory/integrity gap in `agent/tools.py`.

### Patch 4.1 (`AUDIT-10`) — `agent/agent.py:132-139, 304-363`
- Store `self._loop: asyncio.AbstractEventLoop | None = asyncio.get_running_loop()` at the start of `run()` (cleared in `finally`).
- In `request_stop()`:
```python
    def request_stop(self) -> None:
        self.stopping = True
        ws = self._ws
        loop = self._loop
        if ws is not None and loop is not None and loop.is_running():
            try:
                loop.call_soon_threadsafe(lambda: loop.create_task(ws.close()))
            except RuntimeError:
                pass
```

### Patch 4.2 (`AUDIT-19`) — `agent/tools.py:249-279, 304-325, 440-498`
1. **`handle_file_chunk`:**
   - Reject empty `transfer_id` (`if not transfer_id: raise ValueError("Missing transfer_id.")`).
   - Track cumulative `total_b64_chars` per transfer and enforce `MAX_TRANSFER_BYTES = 10 * 1024 * 1024` (10 MB decoded / ~13.7M base64 chars).
   - On final chunk (`seq == total - 1`), verify `len(state["chunks"]) == total` and every index `0..total-1` is present — otherwise raise `ValueError(f"Incomplete file transfer: received {len(state['chunks'])}/{total} chunks.")`.
2. **`list_directory`:**
   - Enforce `MAX_DIR_ENTRIES = 100` (or `MAX_TOTAL_DIR_ENTRIES = 500`) across the **entire recursive walk** (`if len(entries) >= MAX_TOTAL_DIR_ENTRIES: truncated = True; return`), preventing `100^5` explosion.
3. **`write_file`:**
   - Enforce `self.guardrails.breaker.check()` before writing (matching `read_file`/`execute_command`).
   - Enforce `MAX_WRITE_BYTES = 5 * 1024 * 1024` (5 MB) cap on decoded/UTF-8 payload.
- **Phase 04 Verification Gate:**
  - `python3 -m unittest agent/test_agent.py -v` (all existing 13 + new Phase 04 tests passing)

---

## PHASE 05 — UI/UX Polish, Config Docs, Middleware Optimization & Full Regression Harness (`AUDIT-20`, `AUDIT-21`, `AUDIT-22`, `AUDIT-23`, `AUDIT-24`)

**Objective:** Resolve all remaining Low-severity UI, documentation, performance, and test-runner polish items and run a complete end-to-end production sign-off.

### Patch 5.1 (`AUDIT-20`) — `hub/src/pages/users/UserDevicesPage.jsx:42-44`
- Import `getHubSettings` from `../../lib/api` and compute `origin = (getHubSettings().hubUrl || window.location.origin).replace(/\/+$/, "")` (matching `McpClientsManager.jsx:74-79`).

### Patch 5.2 (`AUDIT-21`) — `hub/src/components/sections/PublicHome.jsx:113, 219`
- Update `"6 Built-In MCP Tools"` → `"7 Built-In MCP Tools"` (reflecting `list_devices`) and update the MCP quickstart JSON example to `/mcp/hub` (Bearer / OAuth 2.0 / No-Auth via `/users/mcp-settings`).

### Patch 5.3 (`AUDIT-22`) — `hub/src/components/layout/Sidebar.jsx:13` & `hub/src/components/layout/layout.css`
- Allow up to 6 compact items on the mobile bottom tab bar (`items.slice(0, 6)` with compact horizontal flex/scroll so `/users/settings` is never silently hidden on mobile, preserving UI Freeze: Segoe UI, 0 shadows, 1px borders, `<=4px` radius).

### Patch 5.4 (`AUDIT-23`) — `hub/src/lib/auth.js` & `hub/src/pages/admin/AdminLoginPage.jsx:12`
- Preserve `adminKeyConfigured` from `/api/auth/status` in `AuthProvider` context, and initialize `AdminLoginPage` default tab to `"email"` when `adminKeyConfigured === false` (keeping `"key"` available or defaulting when configured).

### Patch 5.5 (`AUDIT-24`) — `.env.example`, `package.json`, `hub/functions/_middleware.ts:151-180`
- Document `MCP_TOKEN_SECRET` in `.env.example`.
- Update root `package.json` `"test"` script to execute all 7 JS/TS test files + add `"typecheck"` and `"lint"` scripts.
- In `hub/functions/_middleware.ts:164-180`, only call `DO /internal/auth/verify` when `sessionToken` is present AND the route actually consumes a web session (skip `/mcp/*` and `/ws/*` where Bearer is an MCP/OAuth/device token, eliminating 1 unnecessary DO round-trip per MCP call).
- **Phase 05 Verification Gate:**
  - Full `npm test`, `npm --prefix hub run typecheck`, `python3 -m unittest agent/test_agent.py -v`, `npm --prefix hub run build`, `compile_applet` + `lint_applet`, zero demo code check in `hub/dist/`, live Playwright headless browser check across desktop + mobile, and final `docs/` + `project/` documentation sync.
