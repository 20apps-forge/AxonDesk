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
- `ADMIN_KEY`: Required secret used to authorize `/api/*` dashboard requests (`X-Admin-Key`).
- `ALLOWED_ORIGINS` (optional): Comma-separated CORS origin allowlist.

## 5. Connect the Dashboard
1. Open the deployed Pages URL (`/`).
2. Register or sign in as a user at `/users/register` or `/users/login`.
3. Sign in as administrator at `/admin/login` using your `ADMIN_KEY` to manage user quotas, global fleet status, and hardware guardrails (`/admin/settings`).
4. In your user workspace (`/users/devices`), click **Add device**, and copy the generated Device ID, Device token, Agent WSS URL (`/ws/agent`), and MCP Endpoint (`/mcp/:deviceId`).
