# 2026-11-30 — Baseline Audit & Freeze

## Action
Performed a full forensic audit across the workspace (`hub/src/`, `hub/functions/`, `hub/do-worker/`, `hub/worker/`, `server/`, `agent/`, `project/`, `docs/`) and froze the verified project baseline in `project/BASELINE.md`.

## Verified Measurements
- `npm --prefix hub run typecheck`: PASS (0 errors across `hub/functions`, `hub/types`, `hub/do-worker/src`)
- Unit tests: 14 / 14 PASS (`routingLogic.test.ts`, `authLogic.test.ts`, `apiHelpers.test.mjs`, `server/authLogic.test.mjs`)
- `npm --prefix hub run build`: PASS (`dist/index.html` 0.89 kB, CSS 17.29 kB, JS 209.28 kB)
- Production bundle scan: `PROD_BUNDLE_CLEAN` (zero demo code or demo credentials in `hub/dist/`)
- Style freeze scan: 0 inline `style={{}}` or `<style>` tags in `hub/src/pages/` or `hub/src/components/sections/`

## Key Audit Findings Recorded
1. `agent/agent.py` still uses legacy frame names (`command`/`file.push`/`result`) and `cfg["hub_url"]` instead of `AxonHubDO`'s `auth`/`tool_request`/`tool_response`/`file_chunk` contract.
2. `server/index.mjs` + `server/authRoutes.mjs` only serves `hub/dist/`, `/api/health`, and basic `/api/auth/*`; full `/api/users/*`, `/api/admin/*`, `/mcp/:deviceId`, and `/ws/agent` endpoints are implemented in `hub/functions/` + `hub/do-worker/`.
3. `hub/public/icons/` lacks `icon-192.png` and `icon-512.png` declared in `manifest.webmanifest`.
4. Legacy `hub/worker/*` and unused `hub/src/auth/*.jsx|js` files remain on disk (with `authLogic.ts` & `authLogic.test.ts` actively used by `npm test`).
5. Cloudflare Pages / DO deployment (`deploy:do`, `deploy:pages`) has not yet been executed in this environment.
