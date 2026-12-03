# docs/ — Manifest

Index of all files in this folder. Update whenever a guide is added/removed.

| File | Status | Purpose |
|---|---|---|
| `README.md` | Active | Folder purpose, rules, planned structure |
| `MANIFEST.md` | Active | This index |
| `getting-started/deploy-hub.md` | Active | Cloudflare Pages + companion DO deploy, `ADMIN_KEY`, Settings & Device registration |
| `getting-started/connect-ai-client.md` | Active | Unified Multi-Device MCP URL (`/mcp/hub`), token rotation, and device nickname management |

## Planned guides (written as features ship)

| Guide | Status | Covers |
|---|---|---|
| `getting-started/setup-agent.md` | Planned | config.json, AxonDesk.exe, first connection |
| `dashboard/devices.md` | Planned | Device list, detail page, pause/revoke |
| `dashboard/files.md` | Planned | Dropzone upload flow |
| `dashboard/logs.md` | Planned | Command log reading |
| `dashboard/settings.md` | Planned | Settings page options |
| `agent/usage.md` | Planned | Agent config, tray, reconnect behavior |

## Changelog

| Date | Entry | File(s) |
|---|---|---|
| 2026-11-30 | Folder created; guide index planned | `README.md`, `MANIFEST.md` |
| 2026-11-30 | Added Cloudflare Pages + DO deployment guide | `getting-started/deploy-hub.md`, `MANIFEST.md` |
| 2026-11-30 | Synced `deploy-hub.md` with `/setup` bootstrap, standalone Node runtime, Admin User CRUD, and PWA icons (Phase 05) | `getting-started/deploy-hub.md`, `MANIFEST.md` |
| 2026-11-30 | Added Unified Multi-Device MCP Hub & device nickname guide | `getting-started/connect-ai-client.md`, `MANIFEST.md` |
| 2026-11-30 | Synced `deploy-hub.md` with `MCP_TOKEN_SECRET`, smart `/admin/login`, `/mcp/hub` & `/users/mcp-settings`, and root test/lint commands (Cycle 2 Phase 05) | `getting-started/deploy-hub.md`, `MANIFEST.md` |
| 2026-12-03 | Synced `connect-ai-client.md` and `deploy-hub.md` with Direct Device MCP auth header/query, bidirectional SHA-256 file pull/push, SQLite rate limits, and `VITE_API_MODE=live` dev proxy (Cycle 3 Phase 05) | `getting-started/connect-ai-client.md`, `getting-started/deploy-hub.md`, `MANIFEST.md` |
