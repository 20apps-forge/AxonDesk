# Cloudflare Pages + Pages Functions Architecture

Living implementation guide for the Cloudflare Pages Hub inside `hub/`.

## 1. Deployment Topology

1. **Companion Durable Object Worker (`hub/do-worker/`)**
   - `hub/do-worker/wrangler.jsonc` deploys worker `axondesk-hub-do` with SQLite Durable Object migration `v1` (`new_sqlite_classes: ["AxonHubDO"]`).
   - `hub/do-worker/src/index.ts` implements `AxonHubDO` using WebSocket Hibernation (`this.ctx.acceptWebSocket`) and embedded SQLite (`this.ctx.storage.sql`) with `users`, `sessions`, `devices`, `command_logs`, and `system_settings` tables.
   - Enforces strict `user_id` ownership isolation, device quotas, PBKDF2-SHA256 user password hashing, token rotation, chunked `file_chunk` streaming (256 KB chunks), and admin fleet kill-switch.

2. **Cloudflare Pages + Pages Functions (`hub/`)**
   - `hub/wrangler.jsonc` configures Cloudflare Pages (`name: "axondesk"`, `pages_build_output_dir: "dist"`, `compatibility_date: "2026-11-01"`, `compatibility_flags: ["nodejs_compat"]`) and binds `HUB_DO` to `AxonHubDO` on `axondesk-hub-do`.
   - `hub/public/_redirects` configures SPA fallback (`/* /index.html 200`, excluding `/api/*`, `/mcp/*`, `/ws/*`) for browser reload persistence on all inner routes.
   - `hub/functions/_middleware.ts`: CORS headers, `OPTIONS` preflight, Bearer/HttpOnly cookie session extraction, constant-time `ADMIN_KEY` validation, role guards on `/api/users/*` and `/api/admin/*`, device token validation on `/mcp/:deviceId`, and verbatim error pass-through.
   - `hub/functions/ws/agent.ts`: forwards WebSocket upgrades at `/ws/agent` to `HUB_DO`.
   - `hub/functions/mcp/[deviceId].ts`: Streamable HTTP MCP endpoint (`/mcp/:deviceId`) using `@modelcontextprotocol/sdk` (`McpServer` + `WebStandardStreamableHTTPServerTransport`), exposing `get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, and `delete_path`.
   - `hub/functions/api/auth/[[route]].ts`: Public status, registration, user login, admin key/account login, session verification, logout, and profile updates.
   - `hub/functions/api/users/[[route]].ts`: User-scoped device CRUD, token rotation, pause/resume, command logs, command execution, MCP tool invocation, and file transfer.
   - `hub/functions/api/admin/[[route]].ts`: Admin global metrics, user management (suspend/activate, device quotas), fleet monitor with kill-switch, global audit logs, and guardrail settings.

3. **Frontend API Client & 3-Tier UI (`hub/src/`)**
   - `hub/src/lib/routingLogic.ts` + `hub/src/router/AppRouter.jsx`: Prefix-aware router separating `/` (Public), `/users/*` (User Workspace), and `/admin/*` (Admin Control Panel).
   - `hub/src/lib/auth.js` + `hub/src/lib/api.js`: Production uses real `/api/auth/*`, `/api/users/*`, and `/api/admin/*` calls with in-memory Bearer token + `HttpOnly` cookie; `import.meta.env.DEV` dynamically loads `hub/src/lib/demoWorkspace.js` (tree-shaken out of `hub/dist/`).
   - Layouts (`PublicLayout`, `UserLayout`, `AdminLayout`), sections, and 3-tier pages (`pages/public/`, `pages/users/`, `pages/admin/`) strictly adhere to the UI design freeze.
