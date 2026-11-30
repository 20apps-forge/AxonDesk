# Connect AI Clients (Unified Multi-Device MCP Hub)

AxonDesk exposes one personal **Unified Multi-Device MCP URL** per user account so you can control all your connected Windows PCs from a single MCP connection in ChatGPT, Claude, or Cursor.

## 1. Copy Your Unified MCP URL

1. Sign in to your workspace (`/users/dashboard` or `/users/devices`).
2. Locate the **Unified Multi-Device MCP URL** card at the top of the page.
3. Click **Copy URL** to copy `https://<your-host>/mcp/hub?token=<your-personal-token>`.
4. Click **Rotate Token** anytime to invalidate the old URL and issue a new token immediately.

## 2. Assign Clear Device Nicknames

1. On `/users/devices`, click **Add device** and enter a unique **Device Nickname** (2–32 characters: letters, numbers, spaces, `_`, or `-`, e.g., `Home-PC` or `Office-Laptop`).
2. To rename an existing device, click **Edit** next to its nickname in the Devices table or on `/users/devices/:id`, enter the new nickname, and click **Save** (or press `Enter`).
3. Duplicate nicknames for the same account are rejected case-insensitively with the exact error: `NicknameConflict: Device nickname "<name>" is already in use.`

## 3. Target Devices from Your AI Client

- Ask your AI client to inspect available machines (`list_devices`) or name the target PC directly (for example: *"Check disk space on Home-PC"* or *"Run git status on Office-Laptop"*).
- All 6 desktop tools (`get_system_info`, `execute_command`, `read_file`, `write_file`, `list_directory`, `delete_path`) accept an optional `device` argument (nickname or ID).
- If `device` is omitted and you have exactly 1 online unpaused device, AxonDesk routes to it automatically; otherwise it returns the exact `DeviceRequired` error listing available devices.
- Direct single-device endpoints (`/mcp/<deviceId>` with the per-device token) remain supported unchanged.
