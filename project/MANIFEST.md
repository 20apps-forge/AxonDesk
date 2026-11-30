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
