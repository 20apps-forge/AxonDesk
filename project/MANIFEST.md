# project/ — Manifest

Index of all files in this folder. Update whenever a file is added/removed/renamed.

## Frozen specifications

| File | Phase | Purpose |
|---|---|---|
| `MISSION_AND_FEATURES.md` | Doc Freeze | A-to-Z mission, personas, feature matrix, examples, agent guardrails |
| `ARCHITECTURE.md` | Phase 1 | SQLite schema, `/ws/agent` protocol, `/mcp/:deviceId`, 5-layer guardrails |
| `UI_DESIGN_SYSTEM.md` | Phase 0 | Frozen design tokens, component contract, routing/PWA/reporting rules |

## Living documentation

| File | Phase | Purpose |
|---|---|---|
| `README.md` | — | Folder purpose, rules, contents overview |
| `MANIFEST.md` | — | This index |
| `CLOUDFLARE_PAGES.md` | Phase 2 | Companion DO Worker, Pages Functions, and frontend API wiring reference |
| `BASELINE.md` | Baseline Freeze | Verified forensic audit, exact file/API/schema map, known gaps, and continuation rules |

## Changelog

| Date | Entry | File(s) |
|---|---|---|
| 2026-11-30 | Doc Freeze — mission/features spec written | `MISSION_AND_FEATURES.md` |
| 2026-11-30 | Phase 1 — architecture contract + UI freeze docs | `ARCHITECTURE.md`, `UI_DESIGN_SYSTEM.md` |
| 2026-11-30 | Folder README + MANIFEST added (dev-docs workflow) | `README.md`, `MANIFEST.md` |
| 2026-11-30 | GitHub-ready docs: LICENSE, AUTHORS, CONTRIBUTING, CHANGELOG, SECURITY; README SEO rewrite with Vib Tools author block | root markdown files |
| 2026-11-30 | Phase 2 — Cloudflare Pages + Pages Functions + AxonHubDO + API client & UI wiring | `CLOUDFLARE_PAGES.md`, `MANIFEST.md` |
| 2026-11-30 | 3-Tier Scope Lock — `/`, `/users/*`, `/admin/*` routing, multi-user SQLite isolation, SPA `_redirects` | `ARCHITECTURE.md`, `CLOUDFLARE_PAGES.md`, `MANIFEST.md` |
| 2026-11-30 | Baseline Freeze — full forensic audit and verified baseline snapshot | `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Initial Setup Gate — atomic `/setup` admin setup flow and launch gate | `ARCHITECTURE.md`, `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Public Homepage (`/`) Product UI Upgrade — Desktop Commander-style product landing page (Navbar jump links, 2-col hero + live terminal showcase, MCP clients, 3x2 capabilities, 3-step quickstart, guardrails, clean footer; zero Demo badge/admin links) | `UI_DESIGN_SYSTEM.md`, `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Desktop Agent (`agent/`) — 5-layer hardware guardrails, full MCP tools, chunked file transfer, tray UI, Nuitka `build.bat`, and 10 unit tests | `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Baseline Freeze v2 — reconciled `BASELINE.md` with the 22-issue source-code forensic production audit & 5-phase remediation plan | `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Phase 01 Complete — unified Node production runtime (`wsAgent`, `workspaceRoutes`, `mcpRoutes`, `authDb`), protocol-aware `/setup` cookie, fail-closed `/setup-status` + `Retry`, CSRF guard, `ADMIN_KEY` & self/last-admin RBAC (`BUG-01`..`BUG-08`) | `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Phase 02 Complete — DO WS auth-before-evict, +3s timeout margin & KV alarm sweep, recoverable admin pause+disconnect, live guardrail push (`auth_ok` & `PUT /settings`), agent CPU sample cache, `_transfers` TTL eviction & heartbeat recovery (`BUG-09`..`BUG-13`) | `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Phase 03 Complete — `command_logs.output` stdout/stderr persistence + `CommandLogs.jsx` immediate output card, safe multi-file dir upload + 5 MB/10 MB/20-file caps + queue clear, full Edge MCP arg parity (`BUG-14`..`BUG-16`) | `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Phase 04 Complete — live Hub reachability across Public/User/Admin layouts & `PublicHome` live counts/registration state, full Admin User Create/Role/Delete CRUD (DO+Edge+UI), `admin-key` Settings guard, `demoWorkspace` parity + tests, detail `busy` locks, selector empty/loading UX & tier-aware 404 (`BUG-17`..`BUG-20`) | `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Phase 05 Complete (All 5/5 Phases Done) — generated real `icon-192.png` & `icon-512.png` PWA assets, unified `isDeviceLiveOnline` in `AxonHubDO`, removed verified unused `hub/worker/*` & 4 unused `hub/src/auth/*` files, synced `docs/` & `project/` (`BUG-21`, `BUG-22`) | `BASELINE.md`, `MANIFEST.md`, `docs/*` |
| 2026-11-30 | Baseline Freeze v3 — froze current state (41/41 tests passing, 7 SQLite tables incl. Multi-Device Nicknames + Universal Multi-Auth MCP/OAuth 2.0) and reconciled 24-issue forensic audit into 5 Scope-Locked Phases (`notes/2026-11-30-008..014`) | `BASELINE.md`, `MANIFEST.md` |
| 2026-11-30 | Cycle 2 Phase 01 Complete (`AUDIT-01`..`AUDIT-03`) — CF Pages `_middleware.ts` WS `101` passthrough, `AxonHubDO.createMcpClient` snake/camelCase normalization, Python agent clean-close exponential backoff & `auth_ok`-only reset (`14/14` agent tests, `typecheck` 0 errors) | `BASELINE.md`, `MANIFEST.md`, `notes/2026-11-30-012..014` |
| 2026-11-30 | Cycle 2 Phase 02 Complete (`AUDIT-04`..`AUDIT-06`, `AUDIT-09`, `AUDIT-16`) — strict OAuth `redirect_uri` binding, confidential `refresh_token` secret enforcement + public PKCE `none` support, DCR per-IP rate limit/24h prune/100-row cap, OAuth consent double-submit CSRF cookie+field, Node CSRF deduplication, `/.well-known/*` 404 JSON + `sw.js` v4 bypass (`7/7` authLogic tests, `typecheck` 0 errors) | `BASELINE.md`, `MANIFEST.md`, `notes/2026-11-30-012..014` |
| 2026-11-30 | Cycle 2 Phase 03 Complete (`AUDIT-07`, `AUDIT-08`, `AUDIT-11`..`AUDIT-15`, `AUDIT-17`, `AUDIT-18`) — Node admin resume `control:resume` + live status, WS revocation hook on `/api/auth/users` + `/api/admin/users`, local tray pause heartbeat preservation, full DB cascade cleanup + suspend `oauth_tokens` revoke + DO password reset & session/token alarm pruning, fail-fast WS disconnect, hardened Node WS (`auth_ok`, `4008` timeout, `1009` 16 MB cap, `1002` fragment guard), unified `65536` chunks / `5` quota / `write_file` & `shell` validation (`8/8` authLogic tests, `typecheck` 0 errors) | `BASELINE.md`, `MANIFEST.md`, `notes/2026-11-30-012..014` |
| 2026-11-30 | Cycle 2 Phase 04 Complete (`AUDIT-10`, `AUDIT-19`) — Python agent thread-safe tray Quit (`call_soon_threadsafe` + backoff sleep cancel + connect-window race fix), `write_file` CircuitBreaker & 5 MB payload cap, `list_directory` 500-entry global recursive cap, `handle_file_chunk` non-empty ID / seq / completeness / 10 MB cap (`18/18` agent tests) | `BASELINE.md`, `MANIFEST.md`, `notes/2026-11-30-012..014` |
| 2026-11-30 | Cycle 2 Phase 05 Complete (All 5/5 Phases, 24/24 Audit Issues Resolved) — custom `hubUrl` in `UserDevicesPage`, 7-tool `/mcp/hub` landing copy, 6-tab mobile bottom nav, smart `AdminLoginPage` default tab, `MCP_TOKEN_SECRET` env docs, single-DO `_middleware.ts` optimization, full root `npm test` + `lint` + `test:agent` (`48/48` tests PASS, Playwright desktop/mobile/dark verified) | `BASELINE.md`, `MANIFEST.md`, `docs/getting-started/deploy-hub.md`, `docs/MANIFEST.md`, `notes/2026-11-30-012..014` |


