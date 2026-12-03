# AxonDesk — Ground-Truth Actual Feature Status Ledger (Baseline v4)

- **Baseline Reference:** Baseline v4 (`2026-12-03`)
- **Audit Source:** `notes/2026-12-03-015-deep-forensic-audit-report.md`
- **Purpose:** Maintain an honest, source-verified record of **what works right now in real production**, **what is Dev/Demo-only simulation**, **what is broken/partial (`BUG-01`..`BUG-24`)**, and **what becomes production-verified after each Cycle-3 phase (`01`..`05`)**.

---

## 1. Actually Working in Production Today (Verified Real Implementation)

*(Active in `npm run build` + `hub/functions/` + `hub/do-worker/` + `server/` + `agent/`)*:

1. **Atomic First-Admin Setup Gate (`/setup`)** — `transactionSync` / `BEGIN IMMEDIATE` locks public hub setup until first admin is provisioned (`do-worker:1798-1840`, `authDb.mjs`).
2. **Real Cryptography & Password Hashing** — `PBKDF2-SHA256` (`do-worker`), `scrypt`/`PBKDF2` (`authDb.mjs`), `SHA-256` session hashes, `AES-256-GCM` reversible per-user MCP hub token encryption.
3. **3-Tier Role-Scoped Web SPA & History Persistence** — `/`, `/users/*`, `/admin/*` isolated by `_redirects`, `AppRouter.jsx`, `_middleware.ts`, and `server/index.mjs`.
4. **Per-User Multi-Device CRUD & Unique Nicknames** — Create, rename (`PATCH`), token-rotate (closes active WS `4003`), pause/resume (from Hub), and delete per user.
5. **Universal Multi-Auth MCP Endpoints & Discovery** — `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`, DCR `/api/oauth/register`, consent HTML UI, `/mcp/c/:clientId/:secretSlug`, `/mcp/hub` (`Bearer`, `X-API-Key`, `?token=`, OAuth token), `/mcp/:deviceId`.
6. **Real Outbound WSS Agent Connectivity & Chunked Push** — CF DO WebSocket Hibernation API + Node `wsAgent.mjs` + Python asyncio WSS client (`agent.py`) + 5 OS tools + chunked file push + path whitelist & root-delete safety.
7. **Global UI Design System Freeze** — Single CSS token system (`globals.css`), 0 inline styles/`<style>` in `pages/` or `sections/`.
8. **Hardened OAuth 2.1 + Reverse-Proxy TLS + SQLite Rate Limiting (`Phase 01`)** — Unconditional `client_id` & confidential `client_secret` validation + universal PKCE (`BUG-01`, `BUG-04`), native CF consent form POST (`BUG-03`), strict `"admin-key"` workspace deny (`BUG-02`), persistent SQLite `rate_limits` throttling with `429` + `Retry-After` (`BUG-05`), and full `X-Forwarded-Proto`/`X-Forwarded-Host` awareness across cookies, `.well-known/*`, and MCP endpoints (`BUG-06`).
9. **Zero-Lag Local Pause Sync, Self-Healing Node WS Reaper, Fast DO Wakeups & Bidirectional SHA-256 File Push/Pull (`Phase 02`)** — Immediate agent heartbeat broadcast on tray pause/resume + Hub `devices.paused` SQLite sync (`BUG-07`), Node `wsAgent.mjs` `0x9` Ping keepalive & stale-socket reaper (`4008`) + `broker.shutdown()` (`BUG-08`), zero-storage-read hot path in `AxonHubDO.dispatchToAgent` (`BUG-09`), bidirectional `op: "pull"` file download (`POST /api/users/files/pull` + `FileTransfer.jsx`) & end-to-end SHA-256 checksum verification across push and pull (`BUG-14`), and reduced CF MCP DO RPCs + async Node static file serving with weak `ETag`/`304` and `SIGINT`/`SIGTERM` graceful shutdown (`BUG-18`).
10. **Non-Blocking Asyncio Desktop Agent, 2s/10s/30s Sustained Circuit Breaker, Busy Lock & Build Hardening (`Phase 03`)** — Worker-thread offloading (`asyncio.to_thread`) for all disk/dir/chunk/taskkill operations (`BUG-10`), `2s` resource sample cache + `10s` sustained threshold breach latching + `30s` healthy cooldown auto-recovery enforced across all tools (`BUG-11`), non-blocking `"Agent busy: task in progress"` single-task concurrency lock (`BUG-12`), strict `validate=True` base64 decoding + `_parse_int` validation + `64 KB` binary probe + Windows `CREATE_NEW_PROCESS_GROUP` + POSIX `pwsh` check + `auth_ok`-gated tray status + headless Linux display check + unified `5 MB`/`10 MB` transfer limits (`BUG-13`), and pinned `agent/requirements.txt` upper bounds + Nuitka metadata flags (`BUG-24`).
11. **Official MCP SDK Streamable HTTP Parity, Validated `/api/users/tools`, Full Telemetry Persistence & Vite Live Proxy (`Phase 04`)** — Node `server/mcpRoutes.mjs` powered by `@modelcontextprotocol/sdk` (`McpServer` + `WebStandardStreamableHTTPServerTransport` + `zod` returning `202` empty on `notifications/initialized`) + allowlisted per-tool Zod validation on `POST /api/users/tools` (`BUG-15`), `X-Admin-Key` + session parity on `/api/auth/users` + numeric `max_devices` coercion + `Number.isFinite` `0`/`1` clamping on `updateAdminSettings` + exact `"S256" | "plain"` PKCE casing (`BUG-16`), persisted `hostname`, `cpu_count`, `disk_total_gb`, `disk_free_gb`, `uptime_sec` on `devices` + dynamic `system_health` (`"degraded"` vs `"healthy"`) + logged offline `get_system_info` (`!isDeviceLiveOnline`) + `error_message` on user/admin logs + unified MCP client secret prefixes (`s_`, `axm_b_`, `axm_k_`, `axm_q_`, `axs_`) + accurate `FileTransfer.jsx` limit label (`BUG-17`), and `hub/vite.config.js` `/api`, `/mcp`, `/ws`, `/.well-known` dev proxy + `VITE_API_MODE=live` toggle (`BUG-19`).
12. **Reactive MCP Endpoint UX, Direct Device Auth Guidance, Strict Hub Online Probe, PWA Offline Icon Caching & SEO/OG Metadata (`Phase 05`)** — Reactive `origin` resolution + one-time secret base-route copy & rotation guidance in `McpClientsManager.jsx` + Direct Device `?token=<device_token>` and `Authorization: Bearer <device_token>` examples in `UserDevicesPage.jsx` (`BUG-20`), auto-cleared command input on successful execution in `CommandLogs.jsx` + verified `getPublicStatus()` fallback for `hubOnline` / `adminHubOnline` in `App.jsx` (`BUG-21`), `axondesk-v5` service worker precaching and runtime caching for `/favicon.svg` and `/icons/icon-{192,512}.png` in `hub/public/sw.js` (`BUG-22`), `<meta name="description">` and OpenGraph tags in `hub/index.html` (`BUG-23`), and 100% synchronized `project/` & `docs/` specifications.

---

## 2. Dev / Demo-Only Simulation Features (`npm run dev`, `!VITE_API_MODE=live`)

*(Tree-shaken completely out of `npm run build`, active exclusively in `hub/src/lib/demoWorkspace.js` during Vite dev when `VITE_API_MODE !== "live"`)*:

- Simulated login/admin-key auth (`user@axondesk.local` / `UserDemo#2026`, `axondesk-demo-admin`).
- Simulated devices (`pc-office-01`, `pc-build-02`) with static fake CPU/RAM metrics.
- Simulated shell commands (`[demo stdout] ... -> OK`), fake directory listings, fake file contents, and simulated push/pull transfers.

---

## 3. Currently Broken, Partial, or Misaligned Features (Pending Remediation)

| Feature / Area | Current Reality (Verified Bug IDs) | Target Resolution Phase |
|---|---|---|
| *(None — All 24/24 verified bugs `BUG-01`..`BUG-24` resolved across Phases 01–05)* | **0 remaining bugs** | **All Phases Complete (`5 / 5`)** |

---

## 4. Per-Phase Production Unlock Checklist

- [x] **Phase 01 Unlocked (`2026-12-03`):** Cryptographically strict OAuth 2.1 (`client_id` + confidential `client_secret` + universal PKCE), native consent POST on CF Pages, isolated `"admin-key"` RBAC, SQLite rate limiting, reverse-proxy `HTTPS` / `Host` correctness.
- [x] **Phase 02 Unlocked (`2026-12-03`):** Zero-lag pause sync, self-healing Node WS reaper, fast in-memory DO wakeups, bidirectional push/pull file transfers with end-to-end SHA-256 verification, async Node static server & graceful shutdown.
- [x] **Phase 03 Unlocked (`2026-12-03`):** Non-blocking asyncio Python desktop agent with true 2s/10s/30s circuit breaker, `"Agent busy: task in progress"` concurrency lock, hardened file/shell edge cases, unified `5 MB`/`10 MB` caps, pinned agent dependencies.
- [x] **Phase 04 Unlocked (`2026-12-03`):** Full MCP Streamable HTTP SDK parity across CF Edge and Node, allowlisted Zod validation on `/api/users/tools`, complete telemetry & log persistence (`hostname`, `disk_*`, `uptime_sec`, `cpu_count`, `error_message`, real `system_health`), unified secret prefixes, and working live-backend `vite dev` proxy.
- [x] **Phase 05 Unlocked (`2026-12-03`):** Polished MCP client/device copy UX, clean command bar & `hubOnline` status, complete offline PWA icon precaching (`axondesk-v5`), HTML meta/OG tags, and 100% synced `project/` & `docs/` documentation.

