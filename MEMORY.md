# AxonDesk — Project Memory

Persistent context for all agents working on this repo. Read `AGENTS.md`, `project/MISSION_AND_FEATURES.md`, `project/UI_DESIGN_SYSTEM.md`, and `project/ARCHITECTURE.md` first — they are frozen and non-negotiable.

## Project identity

- **Name:** AxonDesk
- **Purpose:** Remote management hub for Windows PCs — compact PWA dashboard + MCP-accessible desktop agent.
- **Architecture:**
  - Edge Hub: **Cloudflare Pages Functions + SQLite-backed Durable Objects** (`hub/functions/`, `hub/do-worker/src/index.ts`, Hono router, class `AxonHubDO`) & standalone Node server (`server/`).
  - Dashboard: React + Vite PWA in `hub/src` (component-driven, zero page CSS).
  - Desktop Agent: **Python packaged with Nuitka** → `AxonDesk.exe` (`agent/`), WSS client with hardware guardrails.

## Phase status

| Phase | Scope | Status |
|---|---|---|
| Phase 1 | Monorepo layout, docs (`MEMORY.md`, `ARCHITECTURE.md`, `README.md`), base configs, `.gitignore` | ✅ Complete |
| Doc Freeze | `project/MISSION_AND_FEATURES.md` created (11-section A-to-Z spec); `README.md` rewritten for public release; `AGENTS.md` read-first rule + this file updated | ✅ Complete |
| Doc Folders | `notes/` (dev-time plans/logs), `docs/` (user guides) created; `project/README.md` + `MANIFEST.md` added; AGENTS.md §3 mandates docs upkeep on every change | ✅ Complete |
| GitHub Docs | Audited Vib Tools author master context; added LICENSE (MIT © Vib Tools), AUTHORS.md, CONTRIBUTING.md, CHANGELOG.md, SECURITY.md; rewrote README.md SEO-friendly with full A-Z feature list and author/contact block | ✅ Complete |
| Doc Audit | Forensic markdown audit: removed keyword-stuffing/hype wording, fixed stale claims (AGENTS stack, SECURITY versions, Tailwind reference), added honest early-development status | ✅ Complete |
| Phase 2+ | Cloudflare Pages + Pages Functions (`hub/functions/`), Companion SQLite DO (`hub/do-worker/`), `hub/src/lib/api.js` & UI wiring, Dev/Prod Auth | ✅ Complete |
| 3-Tier Scope Lock | Multi-user SQLite isolation (`users`, `sessions`, `system_settings`), `/`, `/users/*`, `/admin/*` routing & layouts, SPA `_redirects`, role-guarded API routes | ✅ Complete |
| Baseline Freeze | Forensic audit complete; verified architecture, test status, and known gaps frozen in `project/BASELINE.md` | ✅ Complete |
| Initial Setup Gate | Atomic `/setup` first-time admin flow (`setup-status`, `/setup`, `SetupGuard`, `AdminSetupPage.jsx`) locking `/` until first admin is created | ✅ Complete |
| Public Product Landing | Desktop Commander-style landing page at `/` (Navbar jump links, 2-col Hero + live AI-to-PC terminal showcase, Supported MCP Clients, 3x2 Capabilities, 3-step Quickstart, Guardrails, clean Footer; zero `Demo` badge or `/admin/*` links on `/`) | ✅ Complete |
| Desktop Agent (`agent/`) | Modular hardware-guarded Python WSS agent (`agent.py`, `guardrails.py`, `tools.py`, `tray.py`), 100% `AxonHubDO` protocol aligned, Nuitka `build.bat` (`AxonDesk.exe`), and `test_agent.py` (22/22 mock-WS tests passing) | ✅ Complete |
| Multi-Device Nicknames & Unified MCP Hub | Per-user unique device nicknames (Add/Inline Edit/Save via `PATCH /api/users/devices/:id`), personal Unified Multi-Device MCP endpoint (`/mcp/hub` + `GET/POST /api/users/mcp-hub[/rotate]`), `list_devices` tool + nickname-routed tool calls across DO, Pages Functions, Node server, and compact UI | ✅ Complete |
| Universal Multi-Auth MCP Settings & OAuth 2.0 | `/users/mcp-settings` Client Manager + all 5 auth modes (`No Auth` `/mcp/c/:clientId/:secretSlug`, `Bearer`, `OAuth 2.0` PKCE/RFC 9728/8414/7591, `API Key`, `Query Token`), one-time credentials + copyable ChatGPT/Claude/Cursor/VS Code configs, rotate/revoke/delete, full DO + Pages Functions + Node parity | ✅ Complete |
| Cycle 3 Hardening (Baseline v4) | All 24 verified forensic bugs (`BUG-01`..`BUG-24`) resolved across 5 sequential Scope-Locked phases (`notes/2026-12-03-015..021`): Phase 01 (`BUG-01`..`BUG-06`), Phase 02 (`BUG-07`..`BUG-09`, `BUG-14`, `BUG-18`), Phase 03 (`BUG-10`..`BUG-13`, `BUG-24`), Phase 04 (`BUG-15`..`BUG-17`, `BUG-19`) & Phase 05 (`BUG-20`..`BUG-23` + Doc Sync) (`55/55` tests PASS) | ✅ Complete (5 / 5 Phases) |

## Locked UI rules (summary — full contract in `project/UI_DESIGN_SYSTEM.md`)

- Font: `"Segoe UI", system-ui, -apple-system, sans-serif` ONLY; weights 400/500 only (no 700+).
- No `box-shadow`, no glows, no heavy highlights — 1px `--border-color` separation only.
- Border radius ≤ 4px (`--radius-sm: 2px`, `--radius-md: 4px`).
- Compact, high-density developer-tool aesthetic inside `/users/*` and `/admin/*`; clean product landing layout at `/` (`PublicHome.jsx`).
- Light & Dark themes via `[data-theme]` — color tokens only; geometry/typography identical.
- 100% component-driven: pages/sections use only `components/ui` + `components/layout`; NO inline `style={{}}`, `<style>` tags, or custom CSS.
- Unique reload-safe URL per view via `src/router/AppRouter.jsx` (history API, no redirects on refresh).
- Every action reports via global `Toast` + exact unmodified backend/agent message — never masked.

## Key contracts

- `project/BASELINE.md` — **FROZEN** forensic baseline snapshot (exact file map, verified test/build health, known gaps, continuation rules).
- `project/MISSION_AND_FEATURES.md` — **FROZEN** A-to-Z product/engineering spec; mandatory read before any phase. Defines scope, personas, feature matrix, examples, and anti-hallucination guardrails.
- `project/ARCHITECTURE.md` — SQLite schema, `/ws/agent` WebSocket protocol, `/mcp/:deviceId` endpoints, 5-layer hardware guardrails.
- `MEMORY.md` (this file) — persistent project state; update the Phase table as work lands.
