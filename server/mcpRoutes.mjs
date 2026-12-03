import { Hono } from "hono";
import { createRequire } from "node:module";
import { invokeDeviceTool } from "./workspaceRoutes.mjs";
import { extractBearer, parseCookies, resolvePublicOrigin } from "./authRoutes.mjs";

const hubRequire = createRequire(new URL("../hub/package.json", import.meta.url));
const { McpServer } = hubRequire("@modelcontextprotocol/sdk/server/mcp.js");
const { WebStandardStreamableHTTPServerTransport } = hubRequire(
  "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
);
const { z } = hubRequire("zod");

const DEVICE_PARAM_DESCRIPTION =
  'Optional target device nickname or ID (e.g. "Home-PC", "Office-Laptop"). If omitted and only one device is online, it is selected automatically; otherwise call list_devices first.';

function buildHubInstructions(devices) {
  if (!devices || devices.length === 0) {
    return (
      "Connected to AxonDesk Unified Multi-Device Hub. No desktop devices are registered yet. " +
      "Ask the user to add a device in the AxonDesk dashboard and start AxonDesk.exe."
    );
  }
  const summary = devices
    .map((d) => `"${d.nickname || d.name || d.id}" (id: ${d.id}, status: ${d.status})`)
    .join(", ");
  return (
    `Connected to AxonDesk Unified Multi-Device Hub. Available user devices: ${summary}. ` +
    `Users refer to their computers by nickname (e.g. "check RAM on ${devices[0].nickname || devices[0].id}"). ` +
    `Pass the nickname or device ID in the optional "device" parameter of any tool, or call "list_devices" first to inspect live status.`
  );
}

async function callResolvedHubDeviceTool(
  authDb,
  broker,
  userId,
  deviceQuery,
  tool,
  args
) {
  let target;
  try {
    target = authDb.resolveUserDevice(userId, deviceQuery, (devId) =>
      broker.hasLiveSocket(devId)
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const liveDevices = authDb.listUserDevices(userId, (devId) =>
      broker.hasLiveSocket(devId)
    );
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            ok: false,
            message,
            devices: liveDevices.map((d) => ({
              id: d.id,
              nickname: d.nickname || d.name || d.id,
              status: d.status,
              os: d.os,
            })),
          }),
        },
      ],
      isError: true,
    };
  }

  const rpc = await invokeDeviceTool(authDb, broker, {
    userId,
    deviceId: target.id,
    tool,
    args,
    skipOwnershipCheck: false,
  });

  const payload = rpc.body || { ok: false, message: "Empty tool response" };
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({
          ok: Boolean(payload.ok),
          device: target.nickname || target.name || target.id,
          device_id: target.id,
          message: payload.message,
          ...(payload.data !== undefined ? { data: payload.data } : {}),
        }),
      },
    ],
    isError: !payload.ok,
  };
}

async function callDirectDeviceTool(authDb, broker, userId, deviceId, tool, args) {
  const rpc = await invokeDeviceTool(authDb, broker, {
    userId,
    deviceId,
    tool,
    args,
    skipOwnershipCheck: true,
  });
  const payload = rpc.body || { ok: false, message: "Empty tool response" };
  return {
    content: [
      {
        type: "text",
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

function createUnifiedHubMcpServer(authDb, broker, userId, devices) {
  const server = new McpServer(
    {
      name: "axondesk-unified-hub",
      version: "1.1.0",
    },
    {
      instructions: buildHubInstructions(devices),
    }
  );

  server.registerTool(
    "list_devices",
    {
      description:
        "List all desktop computers registered to this user account with their friendly nickname, device ID, online/paused/offline status, OS, CPU%, and RAM%.",
      inputSchema: {},
    },
    async () => {
      const liveDevices = authDb.listUserDevices(userId, (devId) => broker.hasLiveSocket(devId));
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: true,
              count: liveDevices.length,
              devices: liveDevices.map((d) => ({
                id: d.id,
                nickname: d.nickname || d.name || d.id,
                status: d.status,
                paused: d.paused,
                os: d.os,
                cpu_percent: d.cpu_percent,
                ram_percent: d.ram_percent,
                last_seen: d.last_seen,
              })),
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
      description:
        "Get live OS, CPU, and RAM telemetry for a target device by nickname or device ID.",
      inputSchema: {
        device: z.string().optional().describe(DEVICE_PARAM_DESCRIPTION),
      },
    },
    async ({ device }) =>
      callResolvedHubDeviceTool(authDb, broker, userId, device, "get_system_info", {})
  );

  server.registerTool(
    "execute_command",
    {
      description:
        "Execute a shell command on the target device (BELOW_NORMAL priority, max 30s timeout).",
      inputSchema: {
        device: z.string().optional().describe(DEVICE_PARAM_DESCRIPTION),
        command: z.string().min(1),
        timeout_sec: z.number().min(1).max(30).optional(),
        shell: z.enum(["auto", "powershell"]).optional(),
      },
    },
    async ({ device, command, timeout_sec, shell }) =>
      callResolvedHubDeviceTool(authDb, broker, userId, device, "execute_command", {
        command,
        ...(timeout_sec !== undefined ? { timeout_sec } : {}),
        ...(shell !== undefined ? { shell } : {}),
      })
  );

  server.registerTool(
    "read_file",
    {
      description:
        "Read a file from the target device (capped at 100 KB / 500 lines).",
      inputSchema: {
        device: z.string().optional().describe(DEVICE_PARAM_DESCRIPTION),
        path: z.string().min(1),
        offset: z.number().int().min(0).optional(),
        length: z.number().int().min(1).max(500).optional(),
      },
    },
    async ({ device, path, offset, length }) =>
      callResolvedHubDeviceTool(authDb, broker, userId, device, "read_file", {
        path,
        ...(offset !== undefined ? { offset } : {}),
        ...(length !== undefined ? { length } : {}),
      })
  );

  server.registerTool(
    "write_file",
    {
      description:
        "Write UTF-8 text or base64-encoded content to a file on the target device.",
      inputSchema: {
        device: z.string().optional().describe(DEVICE_PARAM_DESCRIPTION),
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
              type: "text",
              text: JSON.stringify({
                ok: false,
                message: "Either 'content' or 'content_base64' is required.",
              }),
            },
          ],
          isError: true,
        };
      }
      return callResolvedHubDeviceTool(authDb, broker, userId, device, "write_file", {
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
        device: z.string().optional().describe(DEVICE_PARAM_DESCRIPTION),
        path: z.string().min(1),
        depth: z.number().int().min(1).max(5).optional(),
      },
    },
    async ({ device, path, depth }) =>
      callResolvedHubDeviceTool(authDb, broker, userId, device, "list_directory", {
        path,
        ...(depth !== undefined ? { depth } : {}),
      })
  );

  server.registerTool(
    "delete_path",
    {
      description: "Delete a file or target path on the target device.",
      inputSchema: {
        device: z.string().optional().describe(DEVICE_PARAM_DESCRIPTION),
        path: z.string().min(1),
      },
    },
    async ({ device, path }) =>
      callResolvedHubDeviceTool(authDb, broker, userId, device, "delete_path", { path })
  );

  return server;
}

function createDirectDeviceMcpServer(authDb, broker, userId, deviceId) {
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
    async () => callDirectDeviceTool(authDb, broker, userId, deviceId, "get_system_info", {})
  );

  server.registerTool(
    "execute_command",
    {
      description:
        "Execute a shell command on the device (BELOW_NORMAL priority, max 30s timeout).",
      inputSchema: {
        command: z.string().min(1),
        timeout_sec: z.number().min(1).max(30).optional(),
        shell: z.enum(["auto", "powershell"]).optional(),
      },
    },
    async ({ command, timeout_sec, shell }) =>
      callDirectDeviceTool(authDb, broker, userId, deviceId, "execute_command", {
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
      callDirectDeviceTool(authDb, broker, userId, deviceId, "read_file", {
        path,
        ...(offset !== undefined ? { offset } : {}),
        ...(length !== undefined ? { length } : {}),
      })
  );

  server.registerTool(
    "write_file",
    {
      description:
        "Write UTF-8 text or base64-encoded content to a file on the device.",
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
              type: "text",
              text: JSON.stringify({
                ok: false,
                message: "Either 'content' or 'content_base64' is required.",
              }),
            },
          ],
          isError: true,
        };
      }
      return callDirectDeviceTool(authDb, broker, userId, deviceId, "write_file", {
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
      callDirectDeviceTool(authDb, broker, userId, deviceId, "list_directory", {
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
    async ({ path }) =>
      callDirectDeviceTool(authDb, broker, userId, deviceId, "delete_path", { path })
  );

  return server;
}

function normalizeJsonRpcMessage(msg) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return msg;
  if (msg.method === "initialize") {
    const existingParams =
      msg.params && typeof msg.params === "object" && !Array.isArray(msg.params)
        ? msg.params
        : {};
    return {
      ...msg,
      params: {
        protocolVersion: existingParams.protocolVersion || "2024-11-05",
        capabilities:
          existingParams.capabilities && typeof existingParams.capabilities === "object"
            ? existingParams.capabilities
            : {},
        clientInfo:
          existingParams.clientInfo && typeof existingParams.clientInfo === "object"
            ? existingParams.clientInfo
            : { name: "mcp-client", version: "1.0.0" },
        ...existingParams,
      },
    };
  }
  return msg;
}

async function handleStreamableMcpRequest(c, server) {
  const rawReq = c.req.raw;
  const headers = new Headers(rawReq.headers);
  const accept = headers.get("accept") || "";
  if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
    headers.set("accept", "application/json, text/event-stream");
  }
  if (rawReq.method === "POST" && !headers.get("content-type")) {
    headers.set("content-type", "application/json");
  }

  let parsedBody = undefined;
  if (rawReq.method === "POST") {
    const bodyJson = await rawReq.clone().json().catch(() => null);
    if (!bodyJson || typeof bodyJson !== "object") {
      return c.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error: invalid JSON-RPC payload." },
        },
        400
      );
    }
    parsedBody = Array.isArray(bodyJson)
      ? bodyJson.map(normalizeJsonRpcMessage)
      : normalizeJsonRpcMessage(bodyJson);
  }

  const normalizedReq = new Request(rawReq.url, {
    method: rawReq.method,
    headers,
    body:
      rawReq.method === "POST" && parsedBody !== undefined
        ? JSON.stringify(parsedBody)
        : undefined,
  });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(
      normalizedReq,
      parsedBody !== undefined ? { parsedBody } : undefined
    );
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

export function createMcpRoutes(authDb, broker) {
  const router = new Hono();

  const resolveHubAuth = (c) => {
    const bearer = extractBearer(c);
    const apiKeyHeader = (
      c.req.header("x-api-key") ||
      c.req.header("X-API-Key") ||
      ""
    ).trim();
    const queryToken = (c.req.query("token") || "").trim();

    if (bearer || apiKeyHeader || queryToken) {
      const multi = authDb.authenticateMcpRequest({
        bearerToken: bearer,
        apiKey: apiKeyHeader,
        queryToken,
      });
      if (multi.ok) return { userId: multi.userId };
    }

    const cookies = parseCookies(c.req.header("cookie"));
    const sessionToken = bearer || cookies.axondesk_session || "";
    if (sessionToken) {
      const user = authDb.verifySession(sessionToken);
      if (user) return { userId: user.id };
    }

    return null;
  };

  const unauthorizedHubResponse = (c) => {
    const origin = resolvePublicOrigin(c);
    const resourceMetadataUrl = `${origin}/.well-known/oauth-protected-resource`;
    return c.json(
      {
        ok: false,
        error: "unauthorized",
        message:
          "Missing or invalid MCP credentials. Provide Authorization: Bearer <token>, X-API-Key: <key>, ?token=<token>, or complete OAuth 2.0 discovery.",
      },
      401,
      {
        "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl}"`,
      }
    );
  };

  // Mode 1: Zero-Header No-Auth isolated endpoint (/mcp/c/:clientId/:secretSlug)
  router.all("/c/:clientId/:secretSlug", async (c) => {
    const clientId = decodeURIComponent(c.req.param("clientId") || "").trim();
    const secretSlug = decodeURIComponent(c.req.param("secretSlug") || "").trim();
    const verified = authDb.authenticateMcpRequest({ clientId, secretSlug });
    if (!verified.ok) {
      return c.json(
        { ok: false, message: verified.message || "Invalid or revoked No-Auth MCP endpoint URL." },
        verified.status || 401
      );
    }

    const devices = authDb.listUserDevices(verified.userId, (devId) =>
      broker.hasLiveSocket(devId)
    );
    if (c.req.method === "GET") {
      const accept = c.req.header("accept") || "";
      if (!accept.includes("text/event-stream")) {
        return c.json({
          ok: true,
          protocol: "mcp-streamable-http",
          mode: "unified-hub-no-auth",
          client_id: verified.clientId,
          devices: devices.map((d) => ({
            id: d.id,
            nickname: d.nickname || d.name || d.id,
            status: d.status,
          })),
        });
      }
    }

    const server = createUnifiedHubMcpServer(authDb, broker, verified.userId, devices);
    return handleStreamableMcpRequest(c, server);
  });

  // Unified Multi-Device MCP Hub (/mcp/hub)
  router.all("/hub", async (c) => {
    const auth = resolveHubAuth(c);
    if (!auth) {
      return unauthorizedHubResponse(c);
    }

    const devices = authDb.listUserDevices(auth.userId, (devId) =>
      broker.hasLiveSocket(devId)
    );
    if (c.req.method === "GET") {
      const accept = c.req.header("accept") || "";
      if (!accept.includes("text/event-stream")) {
        return c.json({
          ok: true,
          protocol: "mcp-streamable-http",
          mode: "unified-hub",
          devices: devices.map((d) => ({
            id: d.id,
            nickname: d.nickname || d.name || d.id,
            status: d.status,
          })),
        });
      }
    }

    const server = createUnifiedHubMcpServer(authDb, broker, auth.userId, devices);
    return handleStreamableMcpRequest(c, server);
  });

  // Per-Device MCP Endpoint (/mcp/:deviceId)
  router.all("/:deviceId", async (c) => {
    const deviceId = decodeURIComponent(c.req.param("deviceId") || "").trim();
    if (!deviceId) {
      return c.json({ ok: false, message: "Missing deviceId route parameter." }, 400);
    }

    const bearer = extractBearer(c);
    const queryToken = (c.req.query("token") || "").trim();
    const candidateDeviceToken = bearer || queryToken;

    let verifiedDevice = candidateDeviceToken
      ? authDb.verifyMcpAccess(deviceId, candidateDeviceToken)
      : null;

    let deviceRow = verifiedDevice?.ok ? authDb.findDevice(deviceId) : null;
    if (!verifiedDevice || (!verifiedDevice.ok && verifiedDevice.status === 401)) {
      const cookies = parseCookies(c.req.header("cookie"));
      const sessionTok = bearer || cookies.axondesk_session || "";
      const sessionUser = sessionTok ? authDb.verifySession(sessionTok) : null;
      if (!sessionUser) {
        return c.json(
          { ok: false, message: "Invalid or missing MCP device token." },
          401
        );
      }
      const row = authDb.findDevice(deviceId);
      if (!row || (row.user_id !== sessionUser.id && sessionUser.role !== "admin")) {
        return c.json({ ok: false, message: `Device '${deviceId}' not found.` }, 404);
      }
      if (row.paused === 1) {
        return c.json({ ok: false, message: `Device '${deviceId}' is paused.` }, 423);
      }
      deviceRow = row;
    } else if (!verifiedDevice.ok) {
      return c.json(
        { ok: false, message: verifiedDevice.message },
        verifiedDevice.status || 423
      );
    }

    if (c.req.method === "GET") {
      const accept = c.req.header("accept") || "";
      if (!accept.includes("text/event-stream")) {
        return c.json({
          ok: true,
          protocol: "mcp-streamable-http",
          deviceId,
          nickname: deviceRow?.nickname || deviceRow?.name || deviceId,
          status: broker.hasLiveSocket(deviceId) ? "online" : "offline",
        });
      }
    }

    const server = createDirectDeviceMcpServer(
      authDb,
      broker,
      deviceRow?.user_id || verifiedDevice?.userId || "system",
      deviceId
    );
    return handleStreamableMcpRequest(c, server);
  });

  return router;
}
