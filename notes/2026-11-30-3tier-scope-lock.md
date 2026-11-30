# Plan: Scope-Locked 3-Tier Architecture (/, /users/, /admin/)

**Date:** 2026-11-30
**Spec refs:** `AGENTS.md`, `MEMORY.md`, `project/ARCHITECTURE.md`, `project/UI_DESIGN_SYSTEM.md`, `project/MISSION_AND_FEATURES.md`

## Scope
1. **3-Tier URL Architecture & Reload Persistence:**
   - `/`: Compact public entry (live service status, capability summary, Login `/users/login`, Register `/users/register`).
   - `/users/*`: User auth (`/users/login`, `/users/register`) and personal workspace (`/users/`, `/users/dashboard`, `/users/devices`, `/users/devices/:id`, `/users/files`, `/users/logs`, `/users/settings`).
   - `/admin/*`: Isolated admin panel (`/admin/login`, `/admin/`, `/admin/dashboard`, `/admin/users`, `/admin/devices`, `/admin/logs`, `/admin/settings`).
   - `hub/public/_redirects` and `hub/public/sw.js` updated for reload-safe SPA fallback on `/`, `/users/*`, `/admin/*`.
2. **Multi-User SQLite Durable Object & Pages Functions (`hub/do-worker/`, `hub/functions/`):**
   - Expand `AxonHubDO` SQLite schema to `users`, `sessions`, `devices`, `command_logs`, `system_settings` with strict `user_id` ownership isolation and PBKDF2-SHA256 password hashing.
   - Replace `/api/[[route]].ts` with `/api/auth/[[route]].ts`, `/api/users/[[route]].ts`, `/api/admin/[[route]].ts`, plus `/mcp/[deviceId].ts` and `/ws/agent.ts`.
3. **Frontend & Docs:**
   - Implement `PublicLayout`, `UserLayout`, `AdminLayout`, tier-specific pages/sections, `lib/auth.js`, and `lib/api.js` adhering to frozen UI tokens (`globals.css`, `ui.css`).
   - Lock rules in `AGENTS.md`, `project/ARCHITECTURE.md`, and `MEMORY.md`.
