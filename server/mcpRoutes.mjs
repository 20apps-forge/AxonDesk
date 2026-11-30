import { Hono } from "hono";
import { invokeDeviceTool } from "./workspaceRoutes.mjs";
import { buildHubMcpInstructions } from "../hub/src/lib/deviceNickname.js";

const MCP_TOOLS = [
  {
    name: "get_system_info",
    description: "Get live OS, CPU, and RAM telemetry for the target device.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "execute_command",
    description: "Execute a shell command on the device (BELOW_NORMAL priority, max 30s timeout).",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string", minLength: 1 },
        timeout_sec: { type: "number", minimum: 1, maximum: 30 },
        shell: { type: "string", enum: ["auto", "powershell"] },
      },
      required: ["command"],
    },
  },
  {
    name: "read_file",
    description: "Read a file from the device (capped at 100 KB / 500 lines).",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", minLength: 1 },
        offset: { type: "integer", minimum: 0 },
        length: { type: "integer", minimum: 1, maximum: 500 },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write UTF-8 text or base64-encoded content to a file on the device.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", minLength: 1 },
        content: { type: "string" },
        content_base64: { type: "string" },
        mode: { type: "string", enum: ["rewrite", "append"] },
      },
      required: ["path"],
    },
  },
  {
    name: "list_directory",
    description: "List files and directories at a path on the device.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", minLength: 1 },
        depth: { type: "integer", minimum: 1, maximum: 5 },
      },
      required: ["path"],
    },
  },
  {
    name: "delete_path",
    description: "Delete a file or target path on the device.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", minLength: 1 },
      },
      required: ["path"],
    },
  },
];

const HUB_MCP_TOOLS = [
  {
    name: "list_devices",
    description:
      "List all user devices with their nickname, status, OS info, CPU percent, and RAM percent.",
    inputSchema: { type: "object", properties: {} },
  },
  ...MCP_TOOLS.map((tool) => ({
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        device: {
          type: "string",
          description: "Target device nickname or ID",
        },
        ...tool.inputSchema.properties,
      },
    },
  })),
];

function summarizeHubDevice(d) {
  return {
    id: d.id,
    nickname: d.nickname || d.name || d.id,
    status: d.status || "offline",
    paused: Boolean(d.paused),
    os_info: d.os_info ?? null,
    cpu_percent: d.cpu_percent ?? null,
    ram_percent: d.ram_percent ?? null,
  };
}

export function createMcpRoutes(authDb, broker) {
  const router = new Hono();

  const handleHubMcp = async (c) => {
    const userId = String(c.get("mcpHubUserId") || "").trim();
    if (!userId) {
      return c.json(
        { ok: false, message: "MCP authentication required (Bearer, X-API-Key, or ?token=)." },
        401
      );
    }

    const fetchDevices = () =>
      authDb.listUserDevices(userId, (devId) => broker.hasLiveSocket(devId)).map(summarizeHubDevice);

    if (c.req.method === "GET") {
      const devices = fetchDevices();
      return c.json({
        ok: true,
        protocol: "mcp-streamable-http",
        server: "axondesk-hub",
        instructions: buildHubMcpInstructions(devices),
        devices,
        tools: HUB_MCP_TOOLS.map((t) => t.name),
      });
    }

    if (c.req.method === "DELETE") {
      return c.json({ ok: true });
    }

    if (c.req.method !== "POST") {
      return c.json({ ok: false, message: "Method not allowed." }, 405);
    }

    const rpc = await c.req.json().catch(() => null);
    if (!rpc || typeof rpc !== "object") {
      return c.json(
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
        400
      );
    }

    const id = rpc.id ?? null;
    const method = String(rpc.method || "");

    if (method === "initialize") {
      const devices = fetchDevices();
      return c.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "axondesk-hub", version: "1.0.0" },
          instructions: buildHubMcpInstructions(devices),
        },
      });
    }

    if (method === "notifications/initialized" || method === "ping") {
      return c.json({ jsonrpc: "2.0", id, result: {} });
    }

    if (method === "tools/list") {
      return c.json({
        jsonrpc: "2.0",
        id,
        result: { tools: HUB_MCP_TOOLS },
      });
    }

    if (method === "tools/call") {
      const params = rpc.params && typeof rpc.params === "object" ? rpc.params : {};
      const toolName = String(params.name || "");
      const args =
        params.arguments && typeof params.arguments === "object" ? { ...params.arguments } : {};

      if (toolName === "list_devices") {
        const devices = fetchDevices();
        return c.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({ ok: true, count: devices.length, devices }),
              },
            ],
            isError: false,
          },
        });
      }

      const valid = MCP_TOOLS.some((t) => t.name === toolName);
      if (!valid) {
        return c.json({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        });
      }

      const targetDevice = typeof args.device === "string" ? args.device : undefined;
      delete args.device;

      let resolved;
      try {
        resolved = authDb.resolveUserDevice(userId, targetDevice, (devId) =>
          broker.hasLiveSocket(devId)
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return c.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ ok: false, message }) }],
            isError: true,
          },
        });
      }

      const res = await invokeDeviceTool(authDb, broker, {
        userId,
        deviceId: resolved.id,
        tool: toolName,
        args,
        skipOwnershipCheck: false,
      });

      return c.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: Boolean(res.body.ok),
                device: resolved.nickname,
                device_id: resolved.id,
                message: res.body.message,
                ...(res.body.data !== undefined ? { data: res.body.data } : {}),
              }),
            },
          ],
          isError: !res.body.ok,
        },
      });
    }

    return c.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  };

  // Unified Multi-Device MCP Endpoint (/mcp/hub)
  router.all("/hub", handleHubMcp);

  // Isolated No-Auth MCP Endpoint (/mcp/c/:clientId/:secretSlug)
  router.all("/c/:clientId/:secretSlug", handleHubMcp);

  // Per-Device MCP Endpoint (/mcp/:deviceId — preserved intact)
  router.all("/:deviceId", async (c) => {
    const deviceId = decodeURIComponent(String(c.req.param("deviceId") || "")).trim();
    if (!deviceId) {
      return c.json({ ok: false, message: "Missing deviceId route parameter." }, 400);
    }

    if (c.req.method === "GET") {
      return c.json({
        ok: true,
        protocol: "mcp-streamable-http",
        server: `axondesk-${deviceId}`,
        tools: MCP_TOOLS.map((t) => t.name),
      });
    }

    if (c.req.method === "DELETE") {
      return c.json({ ok: true });
    }

    if (c.req.method !== "POST") {
      return c.json({ ok: false, message: "Method not allowed." }, 405);
    }

    const rpc = await c.req.json().catch(() => null);
    if (!rpc || typeof rpc !== "object") {
      return c.json(
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
        400
      );
    }

    const id = rpc.id ?? null;
    const method = String(rpc.method || "");

    if (method === "initialize") {
      return c.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: `axondesk-${deviceId}`, version: "1.0.0" },
        },
      });
    }

    if (method === "notifications/initialized" || method === "ping") {
      return c.json({ jsonrpc: "2.0", id, result: {} });
    }

    if (method === "tools/list") {
      return c.json({
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS },
      });
    }

    if (method === "tools/call") {
      const params = rpc.params && typeof rpc.params === "object" ? rpc.params : {};
      const toolName = String(params.name || "");
      const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
      const valid = MCP_TOOLS.some((t) => t.name === toolName);
      if (!valid) {
        return c.json({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        });
      }
      const res = await invokeDeviceTool(authDb, broker, {
        userId: "",
        deviceId,
        tool: toolName,
        args,
        skipOwnershipCheck: true,
      });
      return c.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: Boolean(res.body.ok),
                ...(res.body.device_nickname ? { device: res.body.device_nickname } : {}),
                message: res.body.message,
                ...(res.body.data !== undefined ? { data: res.body.data } : {}),
              }),
            },
          ],
          isError: !res.body.ok,
        },
      });
    }

    return c.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  });

  return router;
}
