import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

interface HubDeviceSummary {
  id: string;
  nickname: string;
  status: string;
  paused: boolean;
  os_info: string | null;
  cpu_percent: number | null;
  ram_percent: number | null;
}

interface HubToolRpcResponse {
  ok: boolean;
  message: string;
  device_id?: string;
  device_nickname?: string;
  data?: unknown;
}

function getStub(env: HubEnv): DurableObjectStub {
  return env.HUB_DO.get(env.HUB_DO.idFromName("default"));
}

async function fetchUserDevices(env: HubEnv, userId: string): Promise<HubDeviceSummary[]> {
  const res = await getStub(env).fetch(
    `https://do/internal/users/devices?userId=${encodeURIComponent(userId)}`
  );
  if (!res.ok) return [];
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    devices?: Array<Record<string, unknown>>;
  };
  if (!body?.ok || !Array.isArray(body.devices)) return [];
  return body.devices.map((d) => ({
    id: String(d.id || ""),
    nickname: String(d.nickname || d.name || d.id || ""),
    status: String(d.status || "offline"),
    paused: Boolean(d.paused),
    os_info: typeof d.os_info === "string" ? d.os_info : null,
    cpu_percent: typeof d.cpu_percent === "number" ? d.cpu_percent : null,
    ram_percent: typeof d.ram_percent === "number" ? d.ram_percent : null,
  }));
}

function buildInstructions(devices: HubDeviceSummary[]): string {
  if (devices.length === 0) {
    return 'Connected user devices: none. Call "list_devices" after registering a device in AxonDesk.';
  }
  const formatted = devices
    .map((d) => `${d.nickname} (${d.paused ? "paused" : d.status})`)
    .join(", ");
  return `Connected user devices: ${formatted}. Always pass the target device nickname in the "device" argument.`;
}

async function callHubDeviceTool(
  env: HubEnv,
  userId: string,
  device: string | undefined,
  tool: string,
  args: Record<string, unknown>
) {
  const res = await getStub(env).fetch("https://do/internal/users/hub-tool", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId,
      device,
      tool,
      args,
    }),
  });

  const payload = (await res.json().catch(() => ({
    ok: false,
    message: `HUB_DO returned HTTP ${res.status}`,
  }))) as HubToolRpcResponse;

  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          ok: Boolean(payload.ok),
          ...(payload.device_nickname ? { device: payload.device_nickname } : {}),
          ...(payload.device_id ? { device_id: payload.device_id } : {}),
          message: payload.message,
          ...(payload.data !== undefined ? { data: payload.data } : {}),
        }),
      },
    ],
    isError: !payload.ok,
  };
}

function createUnifiedHubMcpServer(
  env: HubEnv,
  userId: string,
  devices: HubDeviceSummary[]
): McpServer {
  const deviceArg = z
    .string()
    .optional()
    .describe("Target device nickname or ID");

  const server = new McpServer(
    {
      name: "axondesk-hub",
      version: "1.0.0",
    },
    {
      instructions: buildInstructions(devices),
    }
  );

  server.registerTool(
    "list_devices",
    {
      description:
        "List all user devices with their nickname, status, OS info, CPU percent, and RAM percent.",
      inputSchema: {},
    },
    async () => {
      const latest = await fetchUserDevices(env, userId);
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              ok: true,
              count: latest.length,
              devices: latest,
            }),
          },
        ],
        isError: false,
      };
    }
  );

  server.registerTool(
    "get_system_info",
    {
      description: "Get live OS, CPU, and RAM telemetry for the target device.",
      inputSchema: {
        device: deviceArg,
      },
    },
    async ({ device }) => callHubDeviceTool(env, userId, device, "get_system_info", {})
  );

  server.registerTool(
    "execute_command",
    {
      description:
        "Execute a shell command on the target device (BELOW_NORMAL priority, max 30s timeout).",
      inputSchema: {
        device: deviceArg,
        command: z.string().min(1),
        timeout_sec: z.number().min(1).max(30).optional(),
        shell: z.enum(["auto", "powershell"]).optional(),
      },
    },
    async ({ device, command, timeout_sec, shell }) =>
      callHubDeviceTool(env, userId, device, "execute_command", {
        command,
        ...(timeout_sec !== undefined ? { timeout_sec } : {}),
        ...(shell !== undefined ? { shell } : {}),
      })
  );

  server.registerTool(
    "read_file",
    {
      description: "Read a file from the target device (capped at 100 KB / 500 lines).",
      inputSchema: {
        device: deviceArg,
        path: z.string().min(1),
        offset: z.number().int().min(0).optional(),
        length: z.number().int().min(1).max(500).optional(),
      },
    },
    async ({ device, path, offset, length }) =>
      callHubDeviceTool(env, userId, device, "read_file", {
        path,
        ...(offset !== undefined ? { offset } : {}),
        ...(length !== undefined ? { length } : {}),
      })
  );

  server.registerTool(
    "write_file",
    {
      description: "Write UTF-8 text or base64-encoded content to a file on the target device.",
      inputSchema: {
        device: deviceArg,
        path: z.string().min(1),
        content: z.string().optional(),
        content_base64: z.string().optional(),
        mode: z.enum(["rewrite", "append"]).optional(),
      },
    },
    async ({ device, path, content, content_base64, mode }) => {
      if (content === undefined && content_base64 === undefined) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                ok: false,
                message: "Either 'content' or 'content_base64' is required.",
              }),
            },
          ],
          isError: true,
        };
      }
      return callHubDeviceTool(env, userId, device, "write_file", {
        path,
        ...(content !== undefined ? { content } : {}),
        ...(content_base64 !== undefined ? { content_base64 } : {}),
        ...(mode !== undefined ? { mode } : {}),
      });
    }
  );

  server.registerTool(
    "list_directory",
    {
      description: "List files and directories at a path on the target device.",
      inputSchema: {
        device: deviceArg,
        path: z.string().min(1),
        depth: z.number().int().min(1).max(5).optional(),
      },
    },
    async ({ device, path, depth }) =>
      callHubDeviceTool(env, userId, device, "list_directory", {
        path,
        ...(depth !== undefined ? { depth } : {}),
      })
  );

  server.registerTool(
    "delete_path",
    {
      description: "Delete a file or target path on the target device.",
      inputSchema: {
        device: deviceArg,
        path: z.string().min(1),
      },
    },
    async ({ device, path }) =>
      callHubDeviceTool(env, userId, device, "delete_path", { path })
  );

  return server;
}

export const onRequest: PagesFunction<HubEnv> = async ({ request, env, data }) => {
  let userId = data?.mcpHubUserId || "";

  if (!userId) {
    const url = new URL(request.url);
    const auth = request.headers.get("Authorization") || "";
    const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
    const token = (url.searchParams.get("token") || bearer).trim();
    if (!token) {
      return Response.json(
        { ok: false, message: "Unified MCP hub token (?token= or Bearer) is required." },
        { status: 401 }
      );
    }
    const verifyRes = await getStub(env).fetch("https://do/internal/verify-mcp-hub", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const verifyBody = (await verifyRes.json().catch(() => ({
      ok: false,
      message: "Invalid unified MCP hub token.",
    }))) as { ok?: boolean; userId?: string; message?: string };
    if (!verifyRes.ok || !verifyBody.ok || !verifyBody.userId) {
      return Response.json(
        { ok: false, message: verifyBody.message || "Invalid unified MCP hub token." },
        { status: verifyRes.status || 401 }
      );
    }
    userId = verifyBody.userId;
  }

  const devices = await fetchUserDevices(env, userId);
  const server = createUnifiedHubMcpServer(env, userId, devices);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
};
