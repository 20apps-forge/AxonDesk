# Plan: Cloudflare Pages + Pages Functions Architecture & Global UI Wiring

**Date:** 2026-11-30
**Spec refs:** `AGENTS.md`, `project/ARCHITECTURE.md`, `project/UI_DESIGN_SYSTEM.md`, `project/MISSION_AND_FEATURES.md`

## Scope & Steps
1. **Cloudflare Pages + Companion DO (`hub/wrangler.jsonc`, `hub/do-worker/`):**
   - Configured `hub/wrangler.jsonc` for Pages (`pages_build_output_dir: "dist"`, `compatibility_date: "2026-11-01"`, `nodejs_compat`, `HUB_DO` -> `AxonHubDO` on `axondesk-hub-do`).
   - Implemented `hub/do-worker/src/index.ts` (`AxonHubDO`) using WebSocket Hibernation (`this.ctx.acceptWebSocket`) and embedded SQLite (`devices`, `command_logs`), handling `auth`, `heartbeat`, `tool_request`/`tool_response`, `file_chunk`, and emergency `pause`/disconnect.
2. **Pages Functions (`hub/functions/`):**
   - `_middleware.ts`: CORS, `ADMIN_KEY` / device token checks, exact error pass-through.
   - `ws/agent.ts`: WebSocket upgrade forwarder to `HUB_DO`.
   - `mcp/[deviceId].ts`: Streamable HTTP MCP server (`McpServer` + `WebStandardStreamableHTTPServerTransport`) exposing `get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, `delete_path`.
   - `api/[[route]].ts`: Hono REST API (`/api/devices`, `/api/logs`, `/api/files`, `/api/commands`, `/api/tools`) protected by `ADMIN_KEY`.
3. **Frontend API Client & UI Wiring (`hub/src/`):**
   - Added `hub/src/lib/api.js`, `hub/src/lib/apiHelpers.js`, `hub/src/components/ui/Select.jsx`, and wired `App.jsx`, `DashboardPage.jsx`, `DevicesPage.jsx`, `DeviceDetailPage.jsx`, `FilesPage.jsx`, `LogsPage.jsx`, `SettingsPage.jsx`, and section components while preserving auth management and frozen UI rules.
4. **Verification & Docs:**
   - Added unit tests in `hub/src/lib/apiHelpers.test.mjs`, updated `MEMORY.md`, `project/CLOUDFLARE_PAGES.md`, `project/MANIFEST.md`, `docs/getting-started/deploy-hub.md`, and `docs/MANIFEST.md`.
