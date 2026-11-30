# AxonDesk UI Design System — Token & Component Contract

This document is the frozen contract for all UI work. `src/styles/globals.css` is the single source of truth for tokens; `src/components/ui/` and `src/components/layout/` are the single source of truth for components.

## 1. Design Principles

- Compact, high-density, developer-tool aesthetic for `/users/*` and `/admin/*` dashboards.
- Public homepage (`/`) renders a clean, structured product landing page (hero split, prompt-to-terminal showcase, AI clients strip, 3x2 capabilities grid, 3-step quickstart pipeline, guardrails matrix, compact footer) using the exact same global tokens and primitives.
- Zero decorative clutter. Concise product summary copy is allowed on `/` only; dashboards use self-explanatory labels.
- Zero shadows, glows, or heavy highlights. 1px borders only.
- One font: `"Segoe UI", system-ui, -apple-system, sans-serif`.
- Weights: `400` body/data, `500` headers/labels. `700+` forbidden.
- Minimal radius: `--radius-sm: 2px`, `--radius-md: 4px` only.
- Palette: neutral scale + 1 soft primary accent + semantic status colors.
- Pages/sections NEVER contain inline styles, `<style>` tags, or custom CSS.

## 2. Color Tokens

Defined per theme via `[data-theme="light"]` / `[data-theme="dark"]` on `<html>`.

| Token | Purpose |
|---|---|
| `--bg-app` | Application background |
| `--bg-surface` | Cards, panels, inputs |
| `--bg-elevated` | Modals, dropdowns, toasts |
| `--bg-hover` | Hover state for interactive rows/items |
| `--border-color` | All 1px borders |
| `--border-color-strong` | Emphasized borders (focused inputs, active nav) |
| `--text-primary` | Headings, primary data |
| `--text-secondary` | Secondary labels, metadata |
| `--text-muted` | Disabled, placeholders |
| `--primary` | Soft primary accent (buttons, active states, links) |
| `--primary-hover` | Primary hover state |
| `--primary-text` | Text on primary backgrounds |
| `--success` / `--warning` / `--error` | Semantic status colors |
| `--success-bg` / `--warning-bg` / `--error-bg` | Status badge/pill backgrounds |

## 3. Typography Tokens

| Token | Value |
|---|---|
| `--font-family` | `"Segoe UI", system-ui, -apple-system, sans-serif` |
| `--font-size-xs` | 11px |
| `--font-size-sm` | 12px |
| `--font-size-md` | 13px |
| `--font-size-lg` | 15px |
| `--font-size-xl` | 18px |
| `--font-size-hero` | clamp(26px, 3vw, 32px) |
| `--font-weight-regular` | 400 |
| `--font-weight-medium` | 500 |

`<Text>` component variants (`hero`/`h1`/`h2`/`h3`/`body`/`label`/`caption`/`mono`) map to these tokens. Never set `font-family` outside `globals.css`.

## 4. Spacing & Sizing Tokens

| Token | Value | Use |
|---|---|---|
| `--space-1` | 4px | Tight gaps |
| `--space-2` | 8px | Component padding |
| `--space-3` | 12px | Section padding |
| `--space-4` | 16px | Card padding |
| `--space-5` | 24px | Layout gutters |
| `--space-6` | 32px | Page padding |
| `--header-height` | 44px | Navbar height |
| `--sidebar-width` | 200px | Desktop sidebar |
| `--bottom-nav-height` | 52px | Mobile bottom bar |
| `--control-height-sm` | 26px | Compact buttons/inputs |
| `--control-height-md` | 32px | Default buttons/inputs |

## 5. Radius & Border Tokens

| Token | Value |
|---|---|
| `--radius-sm` | 2px |
| `--radius-md` | 4px |
| `--border-width` | 1px |

No `box-shadow` anywhere. No radius above `4px`.

## 6. Component Contract (`src/components/ui/`)

| Component | Props (contract) | Notes |
|---|---|---|
| `Button` | `variant` (`primary`/`secondary`/`ghost`/`danger`), `size` (`sm`/`md`), `loading`, `disabled`, `onClick`, `type` | Compact; no shadows |
| `Input` | `label`, `type`, `value`, `onChange`, `placeholder`, `disabled`, `error` | Label required, self-explanatory |
| `Card` | `title`, `actions`, `padding`, `children` | 1px border, surface bg |
| `Modal` | `open`, `onClose`, `title`, `children`, `footer` | Elevated bg, no shadow — border only |
| `Table` | `columns` (`[{key,label}]`), `rows`, `emptyMessage`, `onRowClick` | Dense rows, 1px row borders |
| `Form` | `onSubmit`, `children` | Wrapper only; field layout via `Form.Field`/grid classes |
| `Section` | `title`, `actions`, `children` | Page section header + bordered container |
| `Text` | `variant` (`h1`/`h2`/`h3`/`body`/`label`/`caption`/`mono`), `color`, `children` | Only text primitive allowed in pages |
| `Icon` | `name`, `size` | Inline SVG icon set; no icon fonts |
| `Dropzone` | `onFiles`, `accept`, `disabled`, `label` | Drag-and-drop upload target |
| `Toast` | rendered via `lib/toast.js` | `toast.success(msg)` / `toast.error(msg)` / `toast.warning(msg)` / `toast.info(msg)` |

Import everything from `src/components/ui` (barrel `index.js`).

## 7. Layout Contract (`src/components/layout/`)

- `Navbar` — 44px top bar: brand, active device status chip, theme toggle, quick actions.
- `Sidebar` — 200px fixed nav (desktop only; hidden on mobile).
- `Footer` — compact status/footer strip.
- `MainLayout` — composes Navbar + Sidebar + `<Outlet>`/children + mobile bottom nav + Toast host.

## 8. Routing Contract (`src/router/AppRouter.jsx`)

History API router (no page reload). Routes include at minimum:

```
/                  → Dashboard
/devices           → Device list
/devices/:id       → Device detail
/files             → File transfer
/logs              → Command logs
/settings          → Settings
*                  → NotFound
```

`useNavigate`, `useParams`, `Link`-equivalent `NavLink` exported from the router module. Refresh on any route must render the same route.

## 9. PWA Contract

- `manifest.webmanifest`: name "AxonDesk", `display: standalone`, theme colors matching tokens.
- `sw.js`: minimal cache-first shell; registered from `main.jsx`.
- `index.html`: viewport meta with `viewport-fit=cover`, `theme-color`, manifest link, apple-mobile-web-app meta tags.

## 10. Reporting Contract

- Every action/transfer/command → `toast.*()` with the EXACT backend/agent message.
- Reports logged via `lib/report.js`-style helper (extend `lib/toast.js` if needed) — never paraphrase errors.
