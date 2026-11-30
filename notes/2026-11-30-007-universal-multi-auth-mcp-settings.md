# Plan: Universal Multi-Auth MCP Settings (`/users/mcp-settings`) & Client Manager

- **Date:** 2026-11-30
- **Scope:**
  1. `hub/src/lib/mcpClients.js` + `mcpClients.test.mjs`: Pure client validation, OAuth redirect URI validation, PKCE `S256`/`plain` verification, endpoint formatting, and ready-to-paste config snippet builders.
  2. `hub/do-worker/src/index.ts` & `server/authDb.mjs`: Add `mcp_clients` and `oauth_tokens` SQLite tables and RPC methods (`createMcpClient`, `listMcpClients`, `rotateMcpClientSecret`, `toggleMcpClientStatus`, `deleteMcpClient`, `authenticateMcpRequest`, plus OAuth 2.0 register/authorize/token helpers).
  3. `hub/functions/` & `server/`:
     - `hub/functions/mcp/c/[clientId]/[secretSlug].ts` (No-Auth isolated client Streamable HTTP MCP endpoint)
     - `hub/functions/mcp/hub.ts` & `_middleware.ts` (Universal multi-auth: Bearer, OAuth2, X-API-Key, Query Token, plus legacy hub token fallback and RFC 9728 `WWW-Authenticate` header on 401)
     - `hub/functions/.well-known/oauth-protected-resource.ts` (RFC 9728)
     - `hub/functions/.well-known/oauth-authorization-server.ts` (RFC 8414)
     - `hub/functions/api/oauth/register.ts` (RFC 7591), `authorize.ts`, `token.ts`
     - `hub/functions/api/users/[[route]].ts`: `/mcp-clients` CRUD + rotate
     - Standalone Node server (`server/oauthRoutes.mjs`, `server/mcpRoutes.mjs`, `server/workspaceRoutes.mjs`, `server/index.mjs`) full parity.
  4. `hub/src/`:
     - `UserLayout.jsx` (`MCP Settings` nav item at `/users/mcp-settings`)
     - `UserLoginPage.jsx` (safe relative `?next=` redirect support for OAuth authorize flow)
     - `UserMcpSettingsPage.jsx` + `McpClientsManager.jsx` (100% global UI components, zero inline styles, zero noise text)
     - `api.js` + `demoWorkspace.js` full wiring.
  5. Verification: Unit tests, Node HTTP OAuth/MCP integration tests, `tsc --noEmit`, `vite build`, and live Playwright verification in light & dark themes.
