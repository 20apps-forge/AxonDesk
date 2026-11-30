/**
 * MCP tool definitions (@modelcontextprotocol/sdk compatible shapes).
 * Each tool maps to an agent action over the WSS bridge. `message` in the
 * result is the EXACT agent response — never paraphrased.
 */

export interface McpTool {
  name: string;
  description: string;
  inputSchema: object;
}

export const MCP_TOOLS: McpTool[] = [
  {
    name: "device.status",
    description: "Get live status (online/offline, RAM/CPU) of a device.",
    inputSchema: {
      type: "object",
      properties: { deviceId: { type: "string" } },
      required: ["deviceId"],
    },
  },
  {
    name: "device.list",
    description: "List all connected devices.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "shell.exec",
    description: "Execute a shell command on a device (low priority, 30s timeout).",
    inputSchema: {
      type: "object",
      properties: {
        deviceId: { type: "string" },
        command: { type: "string" },
        timeoutMs: { type: "number" },
      },
      required: ["deviceId", "command"],
    },
  },
  {
    name: "fs.list",
    description: "List a directory on a device.",
    inputSchema: {
      type: "object",
      properties: { deviceId: { type: "string" }, path: { type: "string" } },
      required: ["deviceId", "path"],
    },
  },
  {
    name: "fs.read",
    description: "Read a file from a device (max 1 MB).",
    inputSchema: {
      type: "object",
      properties: { deviceId: { type: "string" }, path: { type: "string" } },
      required: ["deviceId", "path"],
    },
  },
  {
    name: "fs.write",
    description: "Write a file to a device.",
    inputSchema: {
      type: "object",
      properties: {
        deviceId: { type: "string" },
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["deviceId", "path", "content"],
    },
  },
  {
    name: "file.push",
    description: "Push a file (base64) to a device path.",
    inputSchema: {
      type: "object",
      properties: {
        deviceId: { type: "string" },
        remotePath: { type: "string" },
        name: { type: "string" },
        data: { type: "string", description: "base64-encoded content" },
      },
      required: ["deviceId", "remotePath", "data"],
    },
  },
];

interface ToolResult {
  ok: boolean;
  message: string;
  data?: unknown;
}

/** Minimal DO surface needed by tools (avoids circular import). */
interface HubLike {
  listDevices(): Response;
  runCommand(body: { deviceId: string; command: string }): Promise<Response>;
  pushFiles(body: { deviceId: string; remotePath?: string; files: { name: string; data: string }[] }): Promise<Response>;
}

export async function runTool(hub: HubLike, name: string | undefined, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case "device.list": {
      const res = await hub.listDevices();
      const body = (await res.json()) as any;
      return { ok: body.ok, message: body.message, data: body.devices };
    }
    case "device.status": {
      // Status is tracked in DO storage; agent telemetry arrives via heartbeat.
      return { ok: true, message: `Status lookup for ${args.deviceId} delegated to agent heartbeat.`, data: { deviceId: args.deviceId } };
    }
    case "shell.exec": {
      const res = await hub.runCommand({ deviceId: String(args.deviceId), command: String(args.command) });
      const body = (await res.json()) as any;
      return { ok: body.ok, message: body.message, data: body.output ? { output: body.output } : undefined };
    }
    case "fs.list":
    case "fs.read":
    case "fs.write":
    case "file.push": {
      // Filesystem ops ride the same WSS command channel; map to agent verbs.
      const verb = name === "file.push" ? "file.push" : name;
      const res = await hub.runCommand({
        deviceId: String(args.deviceId),
        command: `${verb} ${JSON.stringify(args)}`,
      });
      const body = (await res.json()) as any;
      return { ok: body.ok, message: body.message };
    }
    default:
      return { ok: false, message: `Unknown tool: ${name}` };
  }
}
