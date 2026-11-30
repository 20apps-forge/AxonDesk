# Plan: Multi-Device Nickname Management & Unified `/mcp/hub` Endpoint (2026-11-30)

## Scope
1. **SQLite & Durable Object (`hub/do-worker/src/index.ts`) + Node Parity (`server/authDb.mjs`)**:
   - `users`: add `mcp_token_hash` and AES-GCM encrypted `mcp_token_enc` for retrievable/rotatable personal Unified MCP Hub token.
   - `devices`: add `nickname TEXT NOT NULL` (backfilled from `name`/`id`), `2–32` chars `[a-zA-Z0-9 _-]`, per-user case-insensitive uniqueness (`409 NicknameConflict`).
   - `command_logs`: add `device_nickname TEXT` and join `devices.nickname` in user/admin log queries.
   - Implement `updateDeviceNickname`, `resolveUserDevice`, and unified MCP hub token CRUD (`get`/`rotate`/`verify`).
2. **API & Unified MCP Endpoint (`hub/functions/` + `server/`)**:
   - `POST /api/users/devices` (accepts `nickname` / `name`, returns `{ device, token, device_token }`).
   - `PATCH /api/users/devices/:id` (updates `nickname` and/or `paused`).
   - `GET /api/users/mcp-hub` and `POST /api/users/mcp-hub/rotate`.
   - `hub/functions/mcp/hub.ts` + `server/mcpRoutes.mjs` (`/mcp/hub` keeping `/mcp/:deviceId` intact): live device nicknames injected into MCP `instructions`, `list_devices` tool, and optional `device` nickname/ID routing via `resolveUserDevice` on all 6 execution tools.
3. **Compact UI (`hub/src/`)**:
   - `UnifiedMcpCard` on `/users/devices` and `/users/dashboard` with one-click Copy URL & Rotate Token.
   - Primary **Device Nickname** input in Add Device modal; inline Edit / Save / Cancel in `DeviceList.jsx` and `/users/devices/:id` detail header with exact Toast notifications.
   - Display device **Nickname** in `CommandLogs.jsx`.
4. **Verification & Docs Sync**:
   - Unit tests (`deviceNickname.test.mjs`, `authLogic.test.mjs`, `demoWorkspace.test.mjs`), `npm --prefix hub run typecheck`, `npm --prefix hub run build`, Playwright live browser verification, and updates to `project/ARCHITECTURE.md`, `MEMORY.md`, `project/BASELINE.md`, `docs/`.
