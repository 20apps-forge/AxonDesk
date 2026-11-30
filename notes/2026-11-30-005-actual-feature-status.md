# 005 — Actual Working vs. Broken vs. Pending Feature Status

- **Document ID:** `005`
- **Date:** 2026-11-30
- **Progress Snapshot:** `5 / 5` BugFix Phases completed (**All 22 verified audit bugs resolved — Production Ready**)
- **Verification Basis:** Direct code inspection + verified full regression suite (`tsc`, `npm test`, `demoWorkspace`, `apiHelpers`, `routingLogic`, `agent/test_agent.py`, `vite build`, HTTP 200 PWA icons, live Node smoke, Playwright) — zero assumptions.

---

## Legend
- **WORKING:** Verified working end-to-end as designed.
- **PARTIAL / BUGGY:** Core path exists, but fails or misbehaves under verified edge/production conditions (see Bug ID).
- **BROKEN / MISSING:** Fails in production or completely unimplemented in that runtime.

---

## 1. Feature Matrix After Phase 05 (`5 / 5` Phases Done — Final)

| # | Feature Area | Dev / Demo Mode (`vite dev`) | Production — Node (`npm run start`) | Production — Cloudflare (`Pages + AxonHubDO`) | Remaining Fix Phase |
|---|---|---|---|---|---|
| 1 | **UI Design System & Dual Themes** | **WORKING** | **WORKING** (`hub/dist` built cleanly) | **WORKING** (`hub/dist` built cleanly) | — |
| 2 | **3-Tier Routing & Reload Persistence** | **WORKING** (tier-aware 404 — `BUG-20`) | **WORKING** (SPA fallback + tier-aware 404) | **WORKING** (`_redirects` + tier-aware 404) | — |
| 3 | **Initial Admin Setup (`/setup`)** | **WORKING** (`sessionStorage` + seed ownership — `BUG-18`) | **WORKING** (`BUG-06` fixed; `ADMIN_KEY` blocked pre-setup) | **WORKING** (`BUG-04` protocol-aware cookie, `BUG-05` fail-closed error + Retry) | — |
| 4 | **User Register / Login / Logout** | **WORKING** (`BUG-18` password length `8..128` synced) | **WORKING** (`BUG-06` backdoor removed; `BUG-03` hubUrl wired; CSRF `403`) | **WORKING** (`BUG-08` CSRF guard added; `BUG-03` hubUrl + `ALLOWED_ORIGINS`) | — |
| 5 | **Admin Login (`/admin/login`) & RBAC** | **WORKING** | **WORKING** (`BUG-06, 07` fixed) | **WORKING** (`BUG-06` setup gate + `BUG-07` self/last-admin RBAC) | — |
| 6 | **User Devices CRUD & Token Rotation** | **WORKING** (`BUG-18, 20` ID regex, offline pause preserve, detail busy lock) | **WORKING** (`/api/users/devices*` unified + detail busy lock — `BUG-01, 02, 20`) | **WORKING** (backend + UI detail busy lock — `BUG-20`) | — |
| 7 | **Agent WebSocket Connect & Heartbeat** | N/A (simulated) | **WORKING** (`server/wsAgent.mjs` authenticates cleanly; agent `heartbeat_loop` hardened) | **WORKING** (`BUG-09` WS auth-before-evict + `getAuthenticatedDeviceSockets` + `ERR-06` heartbeat recovery fixed) | — |
| 8 | **Remote Command Exec (`stdout`/`stderr`)** | **WORKING** (structured tools & stdout — `BUG-18, 20`) | **WORKING** (`BUG-14, 20` fixed — Node stores `output`, `CommandLogs.jsx` immediate output & empty/loading selector) | **WORKING** (`BUG-10, 14, 20` fixed — DO persists `command_logs.output`, +3s margin, immediate output & selector UX) | — |
| 9 | **Drag-and-Drop File Transfer** | **WORKING** (selector UX + validation — `BUG-15, 20`) | **WORKING** (`BUG-15, 20` fixed — 5 MB/10 MB/20-file caps, multi-file placement, queue clears, selector UX) | **WORKING** (`BUG-13, 15, 20` fixed — UI+Edge+DO caps, multi-file safe placement, stale chunk TTL, selector UX) | — |
| 10 | **Streamable HTTP MCP (`/mcp/:id`)** | N/A (simulated) | **WORKING** (`server/mcpRoutes.mjs` exposes all 6 tools, full args & `write_file` validation) | **WORKING** (`BUG-16` fixed — `hub/functions/mcp/[deviceId].ts` exposes full args & `write_file` guard) | — |
| 11 | **Admin Kill-Switch & Resume** | **WORKING** (`BUG-18` preserves offline status) | **WORKING** (`BUG-11` fixed — agent pauses & reconnects without exiting; `auth_ok` syncs `paused`) | **WORKING** (`BUG-11` fixed — Admin `"Force disconnect"` pauses & reconnects cleanly; `"Resume"` restores execution) | — |
| 12 | **Admin Global Guardrails Sync** | **WORKING** (local mock) | **WORKING** (`BUG-12` fixed — agent applies `guardrails` from `auth_ok` & `update_guardrails`) | **WORKING** (`BUG-12` fixed — DO pushes `guardrails` in `auth_ok` & live `PUT /settings` broadcast) | — |
| 13 | **Admin User Management (CRUD / Role)** | **WORKING** (`BUG-19` Create/Role/Quota/Suspend/Delete + self/last-admin guards) | **WORKING** (`BUG-19` Node routes + full UI modals & self-disable) | **WORKING** (`BUG-19` DO `POST`/`PATCH`/`DELETE /admin/users` + Edge routes + full UI) | — |
| 14 | **User Settings (`Profile` & `Hub URL`)** | **WORKING** | **WORKING** (`BUG-03, 19` fixed — `admin-key` displays explicit notice card) | **WORKING** (`BUG-03, 19` fixed — `admin-key` displays explicit notice card) | — |
| 15 | **Public Home & Hub Status Indicators** | **WORKING** (`BUG-17` live status + agent counts + closed-registration state) | **WORKING** (`BUG-17` live reachability wired to Public/User/Admin layouts) | **WORKING** (`BUG-17, 22` fixed — `isDeviceLiveOnline` excludes paused/stale sockets) | — |
| 16 | **Python Agent & Guardrails (`agent/`)** | N/A | N/A | **WORKING** (13/13 tested — `BUG-11..13, 15` fixed) | — |
| 17 | **PWA Manifest & Installability** | Disabled in Dev (`sw.js` bypassed in dev) | **WORKING** (`icon-192.png` & `icon-512.png` served HTTP 200 — `BUG-21`) | **WORKING** (`icon-192.png` & `icon-512.png` built into `hub/dist/icons/` — `BUG-21`) | — |

---

## 2. Phase-by-Phase Progression Tracker

| Phase | Features Turning **WORKING** Upon Completion | Remaining Pending After Phase |
|---|---|---|
| **After Phase 01** | Full Node (`npm run start`) workspace/admin/MCP/WS parity, HTTP/iframe-safe `/setup` cookies, fail-closed `/setup-status`, CSRF protection, clean `ADMIN_KEY` & last-admin/self-lockout RBAC (`BUG-01..08` + `ERR-01..04` solved) | `Phases 02–05` (`14` bugs) |
| **After Phase 02** | DoS-proof WS upgrade auth, clean timeout/KV lifecycle, recoverable Admin Pause/Force-Disconnect + Resume, live Admin RAM/CPU/Timeout guardrail sync to agent, resilient heartbeat & `_transfers` TTL (`BUG-09..13` + `ERR-05..07` solved) | `Phases 03–05` (`9` bugs) |
| **After Phase 03** | Full command `stdout`/`stderr` stored & visible in Production UI, collision-free multi-file upload with 5 MB/10 MB caps, 100% MCP tool arg parity (`BUG-14..16` + `ERR-08, 09, 12` solved) | `Phases 04–05` (`6` bugs) |
| **After Phase 04** | Real Hub Online/Offline telemetry across all layouts & Public Home, full Admin User Create/Role/Delete CRUD (DO + Edge + Node + UI), `admin-key` Settings guard, Demo/Prod 1:1 behavior parity, busy locks, empty/loading device selectors & tier-aware 404 (`BUG-17..20` + `ERR-10, 11` solved) | `Phase 05` (`2` bugs) |
| **After Phase 05 (FINAL)** | Installable PWA with valid `192x192` & `512x512` PNG icons, accurate `isDeviceLiveOnline` `active_agents` counts, verified dead legacy code removed, `notes/` + `project/` + `docs/` synced (`BUG-21, 22` solved) | **0 bugs remaining — Production Ready** |
