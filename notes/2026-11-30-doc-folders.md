# 2026-11-30 — Dev Notes Log

## Session: Documentation folders created

- Created `notes/`, `docs/` folders and `project/README.md` + `project/MANIFEST.md`.
- Added AGENTS.md rules mandating: plan in `notes/` before changes; keep `project/` markdown in sync with every code change; keep `docs/` as the exact user-guideline source.
- `project/` already contained frozen specs (MISSION_AND_FEATURES, ARCHITECTURE, UI_DESIGN_SYSTEM) — untouched.

## Session: GitHub-ready markdown

- Audited `ref/VIB_TOOLS_COMPANY_AUTHOR_MASTER_CONTEXT.md` → author = **Vib Tools** (github.com/vibtoolshq, hello@vibtools.io, support@vibtools.io, +880 1795-470603, Kurigram HQ, GMT+6). No founder/CEO claims — per context rules.
- Created `LICENSE` (MIT © Vib Tools), `AUTHORS.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `SECURITY.md`.
- Rewrote `README.md`: SEO description/tagline, keywords, badges, TOC, full A-Z features, architecture, quickstart, examples, security model, author block.

## Session: Markdown forensic audit

- Removed SEO-spam patterns: dropped the `Keywords:` stuffing line, removed hype words (`seamless`, `always works`), added honest `early development` status badge + note.
- Fixed mismatches: `AGENTS.md` stale "no backend logic" line → real stack; `SECURITY.md` support table (no releases yet); `MISSION_AND_FEATURES.md` §9 Tailwind claim → actual `globals.css` token system; RAM figure marked as target.
- `AI_INSTRUCTIONS.md` reviewed — generic dev rules file, kept as-is.
