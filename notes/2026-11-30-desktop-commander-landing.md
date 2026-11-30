# 2026-11-30 — Desktop Commander-Style Product Landing Page (`/`)

## Plan
1. **Unlock Public Landing Spec:** Update `AGENTS.md` and `project/UI_DESIGN_SYSTEM.md` to allow a clean, full product landing page at `/` (hero split, prompt-to-terminal showcase, AI clients strip, 6-card features grid, 3-step quickstart pipeline, guardrails matrix, compact footer) while keeping `"Segoe UI"` typography (`400`/`500`), Light/Dark theme invariance, 1px borders, max `4px` radius, zero shadows, and global component/CSS styling (`src/styles/globals.css`, `src/components/ui/`, `src/components/layout/`).
2. **Global Tokens & Layout Styles:**
   - Ensure `html` also uses `var(--font-family)` in `hub/src/styles/globals.css` and add `--font-size-hero: clamp(26px, 3vw, 32px)`.
   - Add reusable landing layout classes (`.navbar__nav`, `.landing-hero`, `.landing-terminal`, `.landing-clients`, `.landing-features`, `.landing-steps`, `.landing-footer-meta`) in `hub/src/components/layout/layout.css` with smooth anchor scroll (`scroll-margin-top`).
3. **Navbar & Footer (`PublicLayout`):**
   - Remove the `Demo` badge from `/` (`Navbar.jsx` only shows `Demo` badge inside authenticated `/users/*` or `/admin/*` dev mode, never on `/`).
   - On `tier === "public"`, `Navbar.jsx` renders: left (`AxonDesk` logo + `Hub Online` status dot), center desktop jump links (`Features`, `How It Works`, `Guardrails`, `MCP Clients`), right (`Toggle theme`, `Login` -> `/users/login`, `Get Started` -> `/users/register`).
   - On `tier === "public"`, `Footer.jsx` renders: left (`AxonDesk — Lightweight Edge-to-PC MCP Bridge`), right (`User Login` -> `/users/login`, `Register` -> `/users/register`, `Hub Online` status).
4. **Public Landing Page (`HomePage.jsx` + `PublicHome.jsx`):**
   - Remove old status/demo cards (`User workspace`, `Administration`, `Capabilities`).
   - Build Desktop Commander-style landing sections: Hero (2-col split with live AI prompt-to-terminal showcase), Supported AI Clients Strip (`#clients`), Core Capabilities 3x2 grid (`#features`), 3-Step Quickstart Pipeline (`#how-it-works`), Hardware Guardrails Matrix (`#guardrails`).
   - Zero `Admin console` link on `/`, zero duplicate auth buttons inside lower cards.
5. **Verify & Document:**
   - Run `npm --prefix hub run typecheck`, unit tests, `npm run build`, and live headless Chromium (`playwright-cli`) inspection on `/` in Light (`1440x900`), Dark (`1440x900`), and Mobile (`390x844`), confirming 0 console errors.
   - Update `MEMORY.md`, `project/BASELINE.md`, `project/MANIFEST.md`.

## Verification Log (2026-11-30)
- Typecheck, 16 unit/integration tests, and `npm run build` passed (`PROD_BUNDLE_CLEAN`, `STYLE_FREEZE_OK`).
- Headless Chromium verified Light/Dark theme parity (`geometryMatches: true`), zero `Demo` badge on `/`, zero `/admin/*` links on `/`, `"Segoe UI"` single font across DOM, zero shadows, zero weights >= 700, zero console errors, and responsive `390x844` mobile layout.
- Fixed stale dev preview caching: bumped `hub/public/sw.js` to `axondesk-v3` (bypassing dev module paths), disabled SW registration and auto-cleared existing SW/caches in `hub/src/main.jsx` when `import.meta.env.DEV` is true, added `Cache-Control: no-store` in `hub/vite.config.js`, cleared `hub/node_modules/.vite`, and restarted the dev server (`swCount: 0`).
