# Connect AI Clients (Universal Multi-Auth MCP Settings)

AxonDesk supports **5 MCP authentication modes** from `/users/mcp-settings` so you can connect ChatGPT (No Auth or OAuth 2.0), Claude Web/Desktop, Cursor, Windsurf, VS Code (Copilot/Cline), and auth-incapable tools to all your nicknamed desktops through one unified endpoint.

## 1. Open MCP Settings & Create a Client

1. Sign in to your workspace and open **MCP Settings** (`/users/mcp-settings`) from the left sidebar.
2. The top **Unified MCP Endpoint** card displays your base Streamable HTTP URL (`https://<your-host>/mcp/hub`) with a one-click **Copy** button.
3. Click **+ Create MCP Client**, enter a **Client Name** (2–64 characters), and choose an **Authentication Mode**:

### Option A — No Auth (ChatGPT Custom MCP / Auth-Incapable Tools)
- Select **No Auth** and click **Create Client**.
- AxonDesk generates a dedicated, secret-isolated endpoint URL:
  `https://<your-host>/mcp/c/<clientId>/<secretSlug>`
- Paste that URL directly into ChatGPT Custom MCP (**Authentication: None**) or any client that cannot send auth headers.

### Option B — Auth (Choose Auth Type)
- Select **Auth** and pick one of 4 types:
  1. **Bearer Token (`bearer`)** — Sends `Authorization: Bearer <token>` to `/mcp/hub`. Ideal for Claude Desktop, Cursor, Windsurf, and VS Code.
  2. **OAuth 2.0 (`oauth2`)** — Full OAuth 2.0 Authorization Code + PKCE (`S256`), RFC 9728/8414 discovery (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), Dynamic Client Registration (`/api/oauth/register`), user consent screen (`/api/oauth/authorize`), and refresh-token rotation (`/api/oauth/token`). Enter allowed HTTPS/localhost **Redirect URIs** (comma-separated, e.g., `https://chatgpt.com/connector_platform_oauth_redirect`).
  3. **API Key (`api_key`)** — Sends `X-API-Key: <key>` to `/mcp/hub`.
  4. **Query Token (`query_token`)** — Connects to `https://<your-host>/mcp/hub?token=<token>`.

## 2. Copy Credentials & Ready-to-Paste Config

- Immediately after creating or rotating a client, the **MCP Client Credentials** modal displays the one-time secret/URL (never stored in plaintext on the server).
- Switch between the **Claude / Cursor / VS Code** JSON snippet tab and the **ChatGPT** setup tab, then click **Copy Config**.
- From the clients table you can **Copy URL**, **Rotate** (immediately invalidates the old secret/OAuth tokens and issues a new one), **Revoke** / **Enable**, or **Delete** any client at any time.

## 3. Assign Clear Device Nicknames & Target Devices

1. On `/users/devices`, click **Add device** and enter a unique **Device Nickname** (2–32 characters: letters, numbers, spaces, `_`, or `-`, e.g., `Home-PC` or `Office-Laptop`).
2. To rename an existing device, click **Edit** next to its nickname, enter the new nickname, and click **Save** (or press `Enter`). Duplicate nicknames per account return HTTP `409`: `NicknameConflict: Device nickname "<name>" is already in use.`
3. Ask your AI client to run `list_devices` or target a PC by nickname (for example: *"Check disk space on Home-PC"* or *"Run git status on Office-Laptop"*).
4. All 6 desktop tools (`get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, `delete_path`) accept an optional `device` argument (nickname or ID). If omitted and exactly 1 online unpaused device exists, AxonDesk auto-selects it; otherwise it returns `DeviceRequired`.
5. Legacy personal `/mcp/hub?token=<user_token>` and direct per-device `/mcp/<deviceId>` endpoints remain supported unchanged.
