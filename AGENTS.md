# AGENTS.md — AxonDesk Agent Instructions

These rules are **mandatory and permanent**. Every generated file must comply. Do not weaken, reinterpret, or partially apply them.

## 1. UI / UX & DESIGN FREEZE (100% MANDATORY)

### A. Visual Aesthetics & Compact Density
- **Compact & high-density** workspace/admin dashboards modeled after modern developer tools. Small sizes, tight spacing, zero decorative whitespace. The public entry (`/`) may render a clean, full product landing page (hero split, prompt-to-terminal showcase, clients strip, feature grid, quickstart steps, guardrails) using the same global UI primitives and tokens.
- **Zero-noise text:** strictly NO `subTitle`, `subDescription`, `extraIntro`, helper taglines, or decorative filler paragraphs inside `/users/*` or `/admin/*` dashboards. On `/`, concise 1–2 line product copy is permitted for clarity.
- **No shadows or glows:** strictly NO `box-shadow`, drop shadows, neon glows, or heavy visual highlights. Separation is done with crisp 1px borders (`--border-color`) only.
- **Minimal border radius:** no large rounded corners. Only compact radius tokens (`--radius-sm: 2px`, `--radius-md: 4px`) may be used.
- **Restrained palette:** 1 neutral surface/border scale + 1 soft primary accent color, plus semantic status colors (success, warning, error) for exact reporting.

### B. Typography (One Font Only)
- **Font family:** `"Segoe UI", system-ui, -apple-system, sans-serif` ONLY. No other fonts are permitted anywhere.
- **Font weight:** `700+` forbidden. Use `400` for body/data, `500` for headers/labels.

### C. Dual Theme Support (Light & Dark)
- Both themes supported via CSS variables: `[data-theme="light"]` and `[data-theme="dark"]` in `src/styles/globals.css`.
- Theme switching MUST change color tokens ONLY. Font family, font sizes, spacing, padding, borders, and layout geometry MUST remain 100% identical across both themes.

### D. 100% Component-Driven Global Design — Zero Internal Page Styles
- Every visual primitive — colors, sizes, spacing, borders, buttons, cards, modals, sections, nav, forms, tables, icons, text, dropzone, toasts — is defined ONCE inside `src/styles/globals.css` and `src/components/ui/`.
- **Zero internal styles allowed:** files in `src/pages/*` and `src/components/sections/*` are strictly forbidden from having inline `style={{}}`, `<style>` tags, custom CSS files, or ad-hoc color/padding/font overrides.
- Every UI element must be imported from `src/components/ui` or `src/components/layout`. Updating one token or UI component must update the whole application globally.

### E. Responsive Layout & Native-Like PWA
- Clean, compact, responsive top header (`Navbar.jsx`) with active device status, theme toggle, and quick actions.
- Desktop: fixed compact `Sidebar.jsx` with all navigation menus.
- Mobile/PWA: full PWA support (`manifest.webmanifest`, `sw.js`, meta tags). Mobile viewports adapt to a native app layout — collapsible drawer / bottom bar navigation, touch-friendly compact controls.
- A global reusable `Dropzone.jsx` in `src/components/ui/` provides drag-and-drop file uploads to connected desktops.

### F. Scope-Locked 3-Tier URL Routing & Reload Persistence
- URL router at `src/router/AppRouter.jsx` + `hub/public/_redirects` enforces 3 strictly isolated route tiers:
  - **`/` (Public Entry):** Clean developer-tool product landing page with live prompt-to-terminal showcase, supported MCP clients, capabilities, 3-step quickstart, guardrails, and Login (`/users/login`) / Register (`/users/register`) entry (no `/admin/*` links on `/`).
  - **`/users/*` (User Workspace):** `/users/login`, `/users/register`, `/users/`, `/users/dashboard`, `/users/devices`, `/users/devices/:id`, `/users/files`, `/users/logs`, `/users/settings`.
  - **`/admin/*` (Admin Control Panel):** `/admin/login`, `/admin/`, `/admin/dashboard`, `/admin/users`, `/admin/devices`, `/admin/logs`, `/admin/settings`.
- Reloading or refreshing on ANY inner page MUST keep the user/admin on that exact route — never redirect to `/`.

### G. Toast Notifications & Exact Result Reporting
- Every user action, file transfer, or remote command triggers a non-intrusive global `Toast.jsx` notification and logs an exact execution report.
- Always display the EXACT, unmodified success/warning/error message returned by the backend or desktop agent. Never mask errors with generic messages.

## 2. Stack & Structure
- Frontend: React (Vite) PWA in `hub/src/` — component-driven, zero page CSS, 3-tier layout/pages (`public/`, `users/`, `admin/`).
- Edge backend: Cloudflare Pages Functions (`hub/functions/` with Hono + TypeScript) + Companion SQLite Durable Object Worker (`hub/do-worker/`).
- Desktop agent: Python 3.12 + Nuitka → `AxonDesk.exe` (`agent/`).
- Frozen contracts live in `project/` (`MISSION_AND_FEATURES.md`, `ARCHITECTURE.md`, `UI_DESIGN_SYSTEM.md`) — implement to spec, update docs with every change.

## 3. Documentation Folders (MANDATORY — git-tracked)

Three documentation folders are part of the repo and MUST be maintained on every change:

- **`notes/`** — Development-time notes ONLY. Before starting ANY update/change/add, write the plan/report here. Keep step/phase logs and record every implemented update/fix (what, when, why). Free-form markdown allowed. Never let `notes/` override frozen specs.
- **`project/`** — Living A-to-Z project encyclopedia (development, planning, feature docs). For EVERY code change/update/fix/add, update or add the relevant markdown HERE in the same step: what each function does, which files do what, how to set things up, where logic lives, which modules are used and why, when/where/how things are used. Keep phase/update logs. Each file/folder has `README.md` (purpose + instructions) and `MANIFEST.md` (index of contents).
- **`docs/`** — End-user documentation ONLY. Complete A-to-Z usage guidelines: how to use the app, every page, every button, setup steps, expected results. Everything must be real, exact, and verified — no guessing, no assumed details, nothing omitted. Mark unbuilt features `Planned`. Update in the same step as any user-facing change.

Every folder above contains `README.md` (purpose/rules/when-to-use) and `MANIFEST.md` (file index) — keep both updated whenever contents change.

## 4. Workflow Rules
- **READ-FIRST (mandatory):** Before implementing ANY phase or feature, read `AGENTS.md`, `MEMORY.md`, `project/MISSION_AND_FEATURES.md`, `project/UI_DESIGN_SYSTEM.md`, and `project/ARCHITECTURE.md` — in that order. These documents are the frozen single source of truth; if requirements conflict or are ambiguous, STOP and ask rather than invent behavior.
- **DOCS-FIRST:** Before writing/changing code, log the plan in `notes/`; after the change, update `project/` (and `docs/` if user-facing) in the same step.
- Before adding UI, check `project/UI_DESIGN_SYSTEM.md` for the token and component contract.
- If a needed primitive does not exist, add it to `src/components/ui/` — never inline it in a page.
- If a needed token does not exist, add it to `src/styles/globals.css` under both theme blocks — never hardcode values.
