# Actual Feature Implementation Status Ledger (Baseline v3)

- **Baseline Freeze:** `2026-11-30T09:19:00-08:00` (`project/BASELINE.md` v3)
- **Verification Method:** 100% direct source-code audit (`notes/2026-11-30-008-production-forensic-audit-report.md`) — zero assumptions.
- **Purpose:** Ground-truth tracker of what is **Actually Working Right Now**, what is **Broken / Partial**, and which production capabilities become **100% Working** after each Phase (`Phase 01` → `Phase 05`).

---

## 1. Ground-Truth Feature Status (At Baseline v3 Freeze — Before Phase 01)

### A. Actually Working End-to-End Right Now (Verified Across UI + Node + CF Pages/DO)
- **3-Tier URL Routing & Reload Persistence:** `/`, `/setup`, `/users/*`, `/admin/*` isolated cleanly; refreshing any inner route keeps the exact URL; tier-aware `NotFoundPage`.
- **Atomic First-Time Admin Setup (`/setup`):** Single-run admin bootstrap, fail-closed `SetupGuard` with `Retry` on error, protocol-aware `HttpOnly` session cookie.
- **User Authentication & RBAC:** Registration (respects `registration_enabled`), Login, Logout, PBKDF2-SHA256 / scrypt verification, Profile Update, self-lockout & last-admin guards.
- **Multi-Device Registration & Nickname Management:** Add/Edit/Save/Change device nicknames (`2–32` chars, case-insensitive unique per user, exact `409 NicknameConflict`), rotate device tokens, delete devices.
- **Unified Nickname-Routed MCP Hub (`/mcp/hub`) & Direct Device MCP (`/mcp/:deviceId`):** 7 MCP tools (`list_devices`, `get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, `delete_path`) + `device` nickname auto-select/fuzzy-error resolution.
- **Command Logs & Output Persistence:** `command_logs` stores `device_nickname` and real `stdout`/`stderr` `output`, displayed immediately in `CommandLogs.jsx`.
- **Admin Dashboard, Fleet View, Audit Logs & Global Guardrail Settings:** Live stats, user CRUD UI, guardrail updates pushed to connected agents.
- **PWA Manifest, Icons & Light/Dark Design System Freeze:** Real `192x192` & `512x512` PNG icons, dual theme invariance, 0 inline styles, 0 shadows, Segoe UI typography, Demo mode 100% excluded from production bundle.

### B. Broken or Partial Right Now (Requires Cycle 2 Phases 01–05)

| Feature / Capability | Current Actual Status | Root Cause (Verified Audit ID) | Unlocks / Fixes In |
|---|---|---|---|
| **Cloudflare Pages Live Desktop Agent WebSocket (`/ws/agent`)** | **WORKING (Fixed in Phase 01)** — `101` / `.webSocket` passthrough added in `_middleware.ts` | `AUDIT-01` (**FIXED**) | **Phase 01 (DONE)** |
| **Cloudflare Pages Universal Multi-Auth MCP Clients (Bearer, OAuth 2.0, API Key, Query Token)** | **WORKING (Fixed in Phase 01)** — `AxonHubDO.createMcpClient` accepts snake_case & camelCase | `AUDIT-02` (**FIXED**) | **Phase 01 (DONE)** |
| **Python Agent Reconnect Stability on Close / Invalid Token / Kill** | **WORKING (Fixed in Phase 01)** — exponential backoff on clean close + reset strictly on `auth_ok` (`14/14` tests) | `AUDIT-03` (**FIXED**) | **Phase 01 (DONE)** |
| **OAuth 2.0 Production Security (RFC 6749 `redirect_uri`, Confidential `refresh_token`, DCR Abuse Cap, Consent CSRF, `/.well-known/*` 404)** | **WORKING (Fixed in Phase 02)** — strict `redirect_uri`, confidential `refresh_token` secret, DCR rate limit/cap/cleanup, consent double-submit CSRF, `/.well-known/*` 404 JSON + `sw.js` bypass | `AUDIT-04`, `AUDIT-05`, `AUDIT-06`, `AUDIT-09`, `AUDIT-16` (**FIXED**) | **Phase 02 (DONE)** |
| **Node Server Admin Emergency Resume (`/api/admin/devices/:id/kill`)** | **WORKING (Fixed in Phase 03)** — sends `control: resume` and preserves live `online` status | `AUDIT-07` (**FIXED**) | **Phase 03 (DONE)** |
| **Local Agent Tray Pause Synced to Hub UI** | **WORKING (Fixed in Phase 03)** — heartbeat preserves `paused: true` / `agent_state: "paused"` in both Node & DO | `AUDIT-11` (**FIXED**) | **Phase 03 (DONE)** |
| **Cross-Engine DB Cleanup & User Suspend/Delete Parity** | **WORKING (Fixed in Phase 03)** — full cascade cleanup, `oauth_tokens` revoke + WS `4003` close on suspend/delete, DO password reset & automatic expired session/token pruning | `AUDIT-08`, `AUDIT-12`, `AUDIT-13`, `AUDIT-17` (**FIXED**) | **Phase 03 (DONE)** |
| **Real-Time WS Reliability & Tool/Upload Parameter Parity** | **WORKING (Fixed in Phase 03)** — fail-fast `DeviceDisconnected`, pre-auth `auth_ok`, 10s auth timeout (`4008`), 16 MB WS cap (`1009`), unified `65536` chunks / `5` fallback quota / `write_file` & `shell` validation | `AUDIT-14`, `AUDIT-15`, `AUDIT-18` (**FIXED**) | **Phase 03 (DONE)** |
| **Python Agent Tray "Quit" & File/Directory Tool Guardrails** | **WORKING (Fixed in Phase 04)** — thread-safe tray Quit via `call_soon_threadsafe` + backoff cancel; `write_file` CircuitBreaker & 5 MB cap, `list_directory` 500-entry global cap, `handle_file_chunk` completeness/ID/10 MB cap (`18/18` tests) | `AUDIT-10`, `AUDIT-19` (**FIXED**) | **Phase 04 (DONE)** |
| **UI Consistency, Mobile 6-Tab Nav, Landing Copy, `.env.example`, Full Root Test Runner** | **WORKING (Fixed in Phase 05)** — custom `hubUrl` in `UserDevicesPage`, 7-tool `/mcp/hub` landing copy, 6-tab mobile bottom nav (verified at 390px Light+Dark), smart `AdminLoginPage` default tab, `MCP_TOKEN_SECRET` docs, lean single-DO `_middleware.ts`, full `npm test` + `lint` + `test:agent` (`48/48` PASS) | `AUDIT-20` .. `AUDIT-24` (**FIXED**) | **Phase 05 (DONE)** |

---

## 2. Post-Phase Actual Working Feature Unlock Log

| Phase | Features Unlocked to 100% Production Working | Status |
|---|---|---|
| **After Phase 01** | Cloudflare Pages `/ws/agent` live desktop connections working; all 5 MCP Auth modes working on Cloudflare Pages + DO; Python agent clean-close backoff stable | **COMPLETED (`2026-11-30T09:28`)** |
| **After Phase 02** | Production-hardened OAuth 2.0 (strict `redirect_uri`, confidential `refresh_token`, rate-limited/capped DCR, CSRF-protected consent page, RFC-clean `/.well-known/*` 404s) | **COMPLETED (`2026-11-30T09:56`)** |
| **After Phase 03** | Full Node ↔ Cloudflare DO backend parity (Admin Resume, local pause sync, zero DB orphans, fail-fast disconnect, hardened WS broker, auto-pruned DO sessions, unified upload/tool validation) | **COMPLETED (`2026-11-30T10:38`)** |
| **After Phase 04** | Clean instant Windows system-tray Quit + airtight Python agent file-chunk integrity, recursive directory cap, and `write_file` circuit-breaker/size guards | **COMPLETED (`2026-11-30T10:44`)** |
| **After Phase 05** | Custom `hubUrl` honored everywhere, accurate 7-tool `/mcp/hub` landing copy, full 6-item mobile nav, smart Admin Login tab, documented `MCP_TOKEN_SECRET`, lean `_middleware.ts`, and 1-command full regression test + lint suite (`48/48` PASS, Playwright verified) | **COMPLETED (`2026-11-30T10:49`) — 100% PRODUCTION READY** |
