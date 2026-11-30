# notes/ — Manifest

Index of all development-time notes. Update whenever a note is added/removed.

| File | Date | Summary |
|---|---|---|
| `README.md` | — | Folder purpose, rules, naming format |
| `MANIFEST.md` | — | This index |
| `2026-11-30-doc-folders.md` | 2026-11-30 | Created `notes/` and `docs/` folders + README/MANIFEST indexing; added `AGENTS.md` §3 |
| `2026-11-30-cloudflare-pages-scaffold.md` | 2026-11-30 | Scaffolded Cloudflare Pages + Pages Functions + `AxonHubDO` + `api.js` & UI wiring |
| `2026-11-30-3tier-scope-lock.md` | 2026-11-30 | Scope-locked 3-tier `/`, `/users/*`, `/admin/*` architecture and multi-user SQLite DO |
| `2026-11-30-baseline-freeze.md` | 2026-11-30 | Full forensic audit and frozen project baseline (`project/BASELINE.md`) |
| `2026-11-30-initial-setup-gate.md` | 2026-11-30 | Atomic first-time admin setup flow (`/setup`) and public launch gate |
| `2026-11-30-auth-mode-separation.md` | 2026-11-30 | Scope-locked Dev/Demo vs Production SQLite auth mode separation |
| `2026-11-30-public-homepage-ui.md` | 2026-11-30 | Upgraded `/` public homepage to compact product UI with zero duplicate auth/admin links |
| `2026-11-30-desktop-commander-landing.md` | 2026-11-30 | Replaced `/` with Desktop Commander-style product landing page and unlocked public landing spec |
| `2026-11-30-desktop-agent.md` | 2026-11-30 | Built modular 5-layer hardware-guarded Python desktop agent (`agent/`) + Nuitka `.exe` builder & unit tests |
| `2026-11-30-forensic-production-audit.md` | 2026-11-30 | Source-code-verified forensic audit comparing Demo vs Production across UI, Pages Functions, DO, Node server, and agent (22 issues) |
| `2026-11-30-baseline-freeze-v2.md` | 2026-11-30 | Refreshed baseline freeze v2 (`2026-11-30T06:56:00-08:00`) reconciled with the 22-bug forensic audit |
| `2026-11-30-001-production-readiness-audit-and-scope-lock.md` | 2026-11-30 | `001` — Forensic production readiness report mapping all 22 verified bugs to strict per-phase scope locks |
| `2026-11-30-002-phase-roadmap-and-implementation-plan.md` | 2026-11-30 | `002` — A-to-Z 5-phase roadmap & exact code-patch blueprints (`BUG-01`..`BUG-22`) |
| `2026-11-30-003-phase-progress-log.md` | 2026-11-30 | `003` — Phase completion tracker, scope lock check & next-phase ledger (`0 / 5` completed) |
| `2026-11-30-004-error-handling-matrix.md` | 2026-11-30 | `004` — Existing error handling inventory & missing error handling plan (`ERR-01`..`ERR-12`) |
| `2026-11-30-005-actual-feature-status.md` | 2026-11-30 | `005` — Ground-truth matrix of Actually Working vs Partial/Broken vs Pending features per phase |
| `2026-11-30-006-multi-device-nickname-and-mcp-hub.md` | 2026-11-30 | Multi-Device Nickname Management & Unified Nickname-Routed `/mcp/hub` implementation plan and verification log |
| `2026-11-30-007-universal-multi-auth-mcp-settings.md` | 2026-11-30 | Universal Multi-Auth MCP Settings (`/users/mcp-settings`), 5 auth modes, OAuth 2.0 PKCE/Discovery/DCR implementation plan & verification (Completed) |
| `2026-11-30-008-production-forensic-audit-report.md` | 2026-11-30 | 100% source-code-verified forensic production audit report across PWA, Cloudflare Pages/DO, Node server & Python agent (24 verified findings, read-only) |
| `2026-11-30-009-baseline-freeze-v3.md` | 2026-11-30 | Baseline Freeze v3 snapshot (`2026-11-30T09:19:00-08:00`, 41/41 tests passing) reconciled 1-to-1 against all 24 forensic audit findings |
| `2026-11-30-010-v3-production-audit-and-scope-lock.md` | 2026-11-30 | `001` (v3) — Master register of `AUDIT-01`..`AUDIT-24` mapped to strict per-phase Scope Locks (Phases 01–05) |
| `2026-11-30-011-v3-phase-roadmap-and-patch-plan.md` | 2026-11-30 | `002` (v3) — A-to-Z 5-Phase Implementation Roadmap & exact file/line code-patch blueprints (`AUDIT-01`..`AUDIT-24`) |
| `2026-11-30-012-v3-phase-progress-log.md` | 2026-11-30 | `003` (v3) — Phase completion ledger, scope-lock verification checklist & remaining-phase tracker (`0 / 5` completed) |
| `2026-11-30-013-v3-error-handling-matrix.md` | 2026-11-30 | `004` (v3) — Existing error handling inventory + planned hardening matrix (`ERR2-01`..`ERR2-14`) mapped to Phases 01–05 |
| `2026-11-30-014-v3-actual-feature-status.md` | 2026-11-30 | Ground-truth Actual Feature Status ledger (Actually Working vs Broken/Partial vs Post-Phase Unlock tracker) |


