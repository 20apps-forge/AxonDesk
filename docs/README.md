# docs/ — End-User Documentation & Guidelines

**Purpose:** Complete A-to-Z user documentation for AxonDesk — committed to git. Everything a user needs to install, configure, and operate the product: how the app works, how to use every page and button, setup guides, and troubleshooting. No detail may be omitted; everything must be real, exact, and verified — never guessed or assumed.

## Rules

- Write only **verified, real** behavior — every claim must match actual implemented code. If a feature isn't built yet, mark it `Planned` explicitly.
- Cover: how to use the app, every page, every button/control, setup steps, and expected results.
- Update `docs/` whenever user-facing behavior changes — in the same commit/phase as the code change.
- Audience: end users (dashboard operators, AI-client connectors, agent installers) — NOT developers (that's `project/`).

## Planned structure

```
docs/
├── README.md            # This file
├── MANIFEST.md          # Index of all guides
├── getting-started/     # Install & first-run guides (hub deploy, agent setup, AI client connect)
├── dashboard/           # Page-by-page user guide (devices, files, logs, settings)
└── agent/               # Desktop agent usage, config, tray, troubleshooting
```

## When to use

- Writing/updating user-facing documentation
- Explaining how to operate a shipped feature

## When NOT to use

- Internal architecture/specs → `project/`
- Dev-time plans/logs → `notes/`
