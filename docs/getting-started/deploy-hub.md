# Deploying AxonDesk to Cloudflare Pages

## 1. Prerequisites
- Node.js 22+
- Cloudflare Wrangler CLI authenticated (`wrangler login`)

## 2. Deploy the Companion Durable Object Worker
From `hub/`:
1. Install dependencies: `npm install`
2. Deploy the SQLite Durable Object worker: `npm run deploy:do`

This deploys `axondesk-hub-do` with the `AxonHubDO` SQLite migration (`v1`).

## 3. Build & Deploy Cloudflare Pages
From `hub/`:
1. Build the static frontend: `npm run build`
2. Deploy to Cloudflare Pages: `npm run deploy:pages`

## 4. Configure Environment Variables
In the Cloudflare Pages dashboard (Settings -> Environment variables):
- `ADMIN_KEY` (optional break-glass secret): Authorizes `/admin/login` (after initial `/setup` completes) and `X-Admin-Key` machine requests.
- `ALLOWED_ORIGINS` (optional): Comma-separated CORS origin allowlist for cross-origin deployments.

## 5. Standalone Node.js Option (Self-Hosted)
From the repository root:
1. Build the frontend: `npm run build`
2. Start the unified Node server (serves `hub/dist/`, `/api/auth/*`, `/api/users/*`, `/api/admin/*`, `/mcp/:deviceId`, and `/ws/agent` backed by SQLite in `storage/`): `npm run start`

## 6. First Launch & Connect the Dashboard
1. Open the deployed URL — on first boot you are automatically routed to `/setup` to create the primary administrator account.
2. Once initialized, open `/` (installable as a PWA with `icon-192.png` and `icon-512.png`), register or sign in at `/users/register` or `/users/login`.
3. Sign in as administrator at `/admin/login` to create/manage users, toggle roles, set device quotas, pause/resume fleet devices, inspect audit logs, and configure global RAM/CPU/timeout guardrails (`/admin/settings`).
4. In your user workspace (`/users/devices`), click **Add device**, and copy the generated Device ID, Device token, Agent WSS URL (`/ws/agent`), and MCP Endpoint (`/mcp/:deviceId`).
