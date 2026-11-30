# Contributing to AxonDesk

Thanks for your interest in contributing. AxonDesk is built by **Vib Tools** as practical, maintainable, open-source software — contributions should match that standard.

## Ground rules

1. **Read the frozen specs first:** `AGENTS.md`, `MEMORY.md`, `project/MISSION_AND_FEATURES.md`, `project/ARCHITECTURE.md`, `project/UI_DESIGN_SYSTEM.md`. They are the single source of truth.
2. **UI freeze is absolute:** no inline styles, no custom page CSS, no shadows, no radius >4px, Segoe UI stack only, weights ≤500. All visuals come from `hub/src/components/ui` + `globals.css`.
3. **Exact reporting:** never mask backend/agent error messages — surface them verbatim in toasts and logs.
4. **Docs in the same change:** update `project/` (dev docs) and `docs/` (user guides) alongside any code change. Log dev-time plans in `notes/`.
5. **Keep PRs focused** — one feature or fix per PR, with a clear problem/fix/testing description.

## Development setup

```bash
cd hub
npm install
npm run dev          # dashboard → http://localhost:5173
npm run dev:worker   # worker    → http://localhost:8787
npm run build        # verify production build
npx tsc --noEmit     # typecheck worker/
```

Agent development:

```bash
cd agent
python -m venv venv && venv\Scripts\activate
pip install -r requirements.txt
```

## Submitting changes

1. Check existing issues/discussions first.
2. Fork, branch, and keep commits clean.
3. Ensure `npm run build` and `npx tsc --noEmit` pass.
4. Open a PR describing the problem, the fix, and how you tested it.

## Reporting bugs & requesting features

Use GitHub Issues. For security vulnerabilities, follow [`SECURITY.md`](SECURITY.md) — do **not** open public issues for sensitive reports.

## License

By contributing you agree your contributions are licensed under the project's [MIT License](LICENSE).
