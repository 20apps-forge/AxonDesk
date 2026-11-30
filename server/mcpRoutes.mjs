import { Hono } from "hono";
import { invokeDeviceTool } from "./workspaceRoutes.mjs";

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

export function createMcpRoutes(authDb, broker) {
  const router = new Hono();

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
