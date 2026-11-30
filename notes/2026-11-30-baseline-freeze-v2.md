# AxonDesk — Baseline Freeze v2 (Matched to Deep Forensic Production Audit)

- **Baseline Freeze Timestamp:** 2026-11-30T06:56:00-08:00
- **Supersedes / Extends:** `notes/2026-11-30-baseline-freeze.md` (05:58 snapshot)
- **Synced Project Contract:** `project/BASELINE.md`
- **Linked Audit Report:** `notes/2026-11-30-forensic-production-audit.md` (22 verified issues)

---

## 1. Freshly Measured Baseline Checks (2026-11-30T06:56:00-08:00)

| Check | Exact Command | Result |
|---|---|---|
| TypeScript (`hub/functions` + `hub/do-worker`) | `npm --prefix hub run typecheck` | **PASS** (0 errors) |
| Auth & Server Unit Tests (`npm test`) | `npx --yes tsx --test hub/src/auth/authLogic.test.ts && node --test server/authLogic.test.mjs` | **PASS** (3/3 + 3/3 = 6/6) |
| Routing & API Helper Unit Tests | `npx --yes tsx --test hub/src/lib/routingLogic.test.ts && node --test hub/src/lib/apiHelpers.test.mjs` | **PASS** (5/5 + 5/5 = 10/10) |
| Python Desktop Agent Unit Tests | `python3 -m unittest agent/test_agent.py -v` | **PASS** (10/10 in 1.666s) |
| Production Frontend Build | `npm --prefix hub run build` | **PASS** (`dist/index.html` 0.89 kB, CSS `21.70 kB`, JS `219.02 kB`, 87 modules) |

---

## 2. Baseline-to-Forensic-Audit Reconciliation

At 05:58 (`project/BASELINE.md` v1), the static checks (`tsc`, `vite build`, unit tests) passed, creating an impression of general readiness. Line-by-line runtime comparison between **Demo Mode** and **Production Mode** (`notes/2026-11-30-forensic-production-audit.md`) verified **22 concrete production gaps** (`4 Critical`, `12 High`, `5 Medium`, `1 Low`) that were either unexposed by isolated unit tests or emerged across runtime boundaries:

1. **Node Production Entry (`server/index.mjs`) vs. Edge Runtime (`hub/functions/` + `AxonHubDO`):** `npm run start` exposes only `/api/auth/*` and `/api/health`, uses `scrypt` without `devices`/`command_logs`, and auto-provisions admins on `/api/auth/login` when `password === ADMIN_KEY` (`BUG-01`, `BUG-02`, `BUG-06`).
2. **Cloudflare Pages Functions Security & Cookies:** `/api/auth/setup` sets `SameSite=Strict; Secure` (`BUG-04`), CSRF header/origin checks are absent on Pages Functions (`BUG-08`), `AuthProvider` masks `/setup-status` errors (`BUG-05`), and `AxonHubDO.handleAdminUpdateUser` omits self-lockout / last-admin guards (`BUG-07`).
3. **DO WebSocket & Agent Runtime Gaps:** Unauthenticated WS upgrade kicks active devices (`BUG-09`), dual 15s timeouts leak `pending:<requestId>` KV keys (`BUG-10`), admin `kill` terminates `AxonDesk.exe` permanently breaking `"Resume"` (`BUG-11`), admin RAM/CPU settings never reach the agent (`BUG-12`), and heartbeat/CPU-window/`_transfers` edge cases exist (`BUG-13`).
4. **Production UI & MCP Parity Gaps:** Production `command_logs` drops command `stdout`/`stderr` (`BUG-14`), multi-file upload overwrites without trailing `/` & lacks size caps (`BUG-15`), `/mcp/:deviceId` omits supported agent args (`BUG-16`), layout `online` props and `PublicHome` misreport offline/telemetry (`BUG-17`), `demoWorkspace.js` diverges in 5 places (`BUG-18`), admin user CRUD & `admin-key` profile UX are incomplete (`BUG-19`), and minor UI polish issues remain (`BUG-20`).
5. **PWA & Dead Code:** `icon-192.png` & `icon-512.png` are missing (`BUG-21`), paused/stale sockets are counted as `active_agents`, and unused `hub/src/auth/*` + `hub/worker/*` remain on disk (`BUG-22`).

`project/BASELINE.md` is updated alongside this freeze so both documents serve as a single unified baseline before Phase 01 begins.
