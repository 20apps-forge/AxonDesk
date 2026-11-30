# 2026-11-30 — Public Homepage (`/`) Product UI Upgrade

## Plan
1. Update `hub/src/components/layout/layout.css` with reusable `.grid--3`, `.stack-sm`, and `.pill-row` utilities (zero shadows, 1px borders, theme-invariant geometry).
2. Remove duplicate `Login`/`Register` buttons from `Navbar.jsx` on `tier === "public"` and remove `/admin/login` link from `Footer.jsx` on `tier === "public"` (passed via `PublicLayout.jsx`), keeping `/admin/*` isolated to direct URL access and keeping auth actions (`Get Started`, `Sign In`) once in the top Product Header action bar.
3. Harden `HomePage.jsx` `getPublicStatus()` fetch with `.catch(() => {})` so runtime fetches never produce unhandled errors on `/`.
4. Upgrade `PublicHome.jsx` using `Section`, `Card`, `Table`, `Badge`, `Text`, and `Icon` primitives into:
   - Compact Product Header (`AxonDesk`, `Hub Online`, `WSS Ready`, supported clients, `Get Started`, `Sign In`) + 4-column telemetry strip.
   - 3-Step Connection Pipeline (`.grid--3`).
   - Side-by-Side Live MCP Endpoint Format & Desktop Agent Release (`AxonDesk-win64.exe` + `config.json` preview).
   - 4-row Hardware Guardrails & Architecture Matrix (`Table`).
5. Verify `npm --prefix hub run build`, zero console errors on `/`, and Light/Dark theme invariance via headless Chromium (`playwright-cli`).

## Verification Log (2026-11-30)
- `npm --prefix hub run typecheck`: PASS (0 errors).
- `npx --yes tsx --test hub/src/lib/routingLogic.test.ts hub/src/auth/authLogic.test.ts`: PASS (8/8).
- `node --test server/authLogic.test.mjs hub/src/lib/apiHelpers.test.mjs`: PASS (8/8).
- `npm --prefix hub run build`: PASS (`dist/index.html` 0.89 kB, CSS `17.50 kB`, JS `214.77 kB`, `PROD_BUNDLE_CLEAN`, `STYLE_FREEZE_OK`).
- Headless Chromium (`playwright-cli`): PASS on `/` (Light/Dark `1440x900` identical layout geometry `geometryMatches: true`, `loginLinks: 1`, `registerLinks: 1`, `adminLinks: 0`, `0` console errors, `390x844` mobile zero horizontal overflow).
