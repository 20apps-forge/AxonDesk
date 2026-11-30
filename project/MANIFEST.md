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
