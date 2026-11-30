import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

interface ToolRpcResponse {
  ok: boolean;
  message: string;
  data?: unknown;
}

async function callDeviceTool(
  env: HubEnv,
  deviceId: string,
  tool: string,
  args: Record<string, unknown>
) {
  const stub = env.HUB_DO.get(env.HUB_DO.idFromName("default"));
  const res = await stub.fetch("https://do/internal/users/tool", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      deviceId,
      tool,
      args,
      skipOwnershipCheck: true, // Device token verified in _middleware.ts
    }),
  });

  const payload = (await res.json().catch(() => ({
    ok: false,
    message: `HUB_DO returned HTTP ${res.status}`,
  }))) as ToolRpcResponse;

  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          ok: Boolean(payload.ok),
          message: payload.message,
          ...(payload.data !== undefined ? { data: payload.data } : {}),
        }),
      },
    ],
    isError: !payload.ok,
  };
}

function createDeviceMcpServer(env: HubEnv, deviceId: string): McpServer {
  const server = new McpServer({
    name: `axondesk-${deviceId}`,
    version: "1.0.0",
  });

  server.registerTool(
    "get_system_info",
    {
      description: "Get live OS, CPU, and RAM telemetry for the target device.",
      inputSchema: {},
    },
    async () => callDeviceTool(env, deviceId, "get_system_info", {})
  );

  server.registerTool(
    "execute_command",
    {
      description: "Execute a shell command on the device (BELOW_NORMAL priority, max 30s timeout).",
      inputSchema: {
        command: z.string().min(1),
        timeout_sec: z.number().min(1).max(30).optional(),
        shell: z.enum(["auto", "powershell"]).optional(),
      },
    },
    async ({ command, timeout_sec, shell }) =>
      callDeviceTool(env, deviceId, "execute_command", {
        command,
        ...(timeout_sec !== undefined ? { timeout_sec } : {}),
        ...(shell !== undefined ? { shell } : {}),
      })
  );

  server.registerTool(
    "read_file",
    {
      description: "Read a file from the device (capped at 100 KB / 500 lines).",
      inputSchema: {
        path: z.string().min(1),
        offset: z.number().int().min(0).optional(),
        length: z.number().int().min(1).max(500).optional(),
      },
    },
    async ({ path, offset, length }) =>
      callDeviceTool(env, deviceId, "read_file", {
        path,
        ...(offset !== undefined ? { offset } : {}),
        ...(length !== undefined ? { length } : {}),
      })
  );

  server.registerTool(
    "write_file",
    {
      description: "Write UTF-8 text or base64-encoded content to a file on the device.",
      inputSchema: {
        path: z.string().min(1),
        content: z.string().optional(),
        content_base64: z.string().optional(),
        mode: z.enum(["rewrite", "append"]).optional(),
      },
    },
    async ({ path, content, content_base64, mode }) => {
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
      return callDeviceTool(env, deviceId, "write_file", {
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
      description: "List files and directories at a path on the device.",
      inputSchema: {
        path: z.string().min(1),
        depth: z.number().int().min(1).max(5).optional(),
      },
    },
    async ({ path, depth }) =>
      callDeviceTool(env, deviceId, "list_directory", {
        path,
        ...(depth !== undefined ? { depth } : {}),
      })
  );

  server.registerTool(
    "delete_path",
    {
      description: "Delete a file or target path on the device.",
      inputSchema: {
        path: z.string().min(1),
      },
    },
    async ({ path }) => callDeviceTool(env, deviceId, "delete_path", { path })
  );

  return server;
}

export const onRequest: PagesFunction<HubEnv, "deviceId"> = async ({
  request,
  env,
  params,
}) => {
  const deviceId = decodeURIComponent(String(params.deviceId || "")).trim();
  if (!deviceId) {
    return Response.json(
      { ok: false, message: "Missing deviceId route parameter." },
      { status: 400 }
    );
  }

  const server = createDeviceMcpServer(env, deviceId);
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
