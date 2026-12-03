import { Hono } from "hono";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { resolvePublicOrigin } from "./authRoutes.mjs";

const hubRequire = createRequire(new URL("../hub/package.json", import.meta.url));
const { z } = hubRequire("zod");

const MAX_TIMEOUT_MS = 30_000;
const CHUNK_CHAR_SIZE = 65_536;
const MAX_FILES_PER_BATCH = 20;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BATCH_BYTES = 10 * 1024 * 1024;
const MAX_FILE_B64_CHARS = Math.ceil(MAX_FILE_BYTES / 3) * 4;
const MAX_BATCH_B64_CHARS = Math.ceil(MAX_BATCH_BYTES / 3) * 4;

const ALLOWED_USER_TOOLS = [
  "get_system_info",
  "execute_command",
  "read_file",
  "write_file",
  "list_directory",
  "delete_path",
];

const USER_TOOL_ARGS_SCHEMAS = {
  get_system_info: z.record(z.unknown()).optional().default({}),
  execute_command: z.object({
    command: z.string().trim().min(1, "command is required."),
    timeout_sec: z.number().min(1).max(30).optional(),
    shell: z.enum(["auto", "powershell"]).optional(),
  }),
  read_file: z.object({
    path: z.string().trim().min(1, "path is required."),
    offset: z.number().int().min(0).optional(),
    length: z.number().int().min(1).max(500).optional(),
  }),
  write_file: z
    .object({
      path: z.string().trim().min(1, "path is required."),
      content: z.string().optional(),
      content_base64: z.string().optional(),
      mode: z.enum(["rewrite", "append"]).optional(),
    })
    .refine((a) => a.content !== undefined || a.content_base64 !== undefined, {
      message: "Either 'content' or 'content_base64' is required.",
    }),
  list_directory: z.object({
    path: z.string().trim().min(1, "path is required."),
    depth: z.number().int().min(1).max(5).optional(),
  }),
  delete_path: z.object({
    path: z.string().trim().min(1, "path is required."),
  }),
};

const USER_TOOL_ENVELOPE_SCHEMA = z.object({
  deviceId: z.string().trim().min(1, "deviceId and tool are required."),
  tool: z.enum(ALLOWED_USER_TOOLS, {
    errorMap: () => ({
      message: `Unsupported tool. Allowed tools: ${ALLOWED_USER_TOOLS.join(", ")}.`,
    }),
  }),
  args: z.record(z.unknown()).optional(),
});

function formatToolOutput(result) {
  if (!result || typeof result !== "object") return null;
  if (typeof result.output === "string" && result.output.length > 0) {
    return result.output.slice(0, 32768);
  }
  const parts = [];
  if (typeof result.stdout === "string" && result.stdout) parts.push(result.stdout);
  if (typeof result.stderr === "string" && result.stderr) parts.push(`[stderr]\n${result.stderr}`);
  if (parts.length > 0) return parts.join("\n").slice(0, 32768);
  if (typeof result.content === "string") return result.content.slice(0, 32768);
  return JSON.stringify(result).slice(0, 32768);
}

export async function invokeDeviceTool(authDb, broker, { userId, deviceId, tool, args = {}, skipOwnershipCheck = false }) {
  const started = Date.now();
  const cleanDeviceId = String(deviceId || "").trim();
  const cleanTool = String(tool || "").trim();
  if (!cleanDeviceId || !cleanTool) {
    return { status: 400, body: { ok: false, message: "deviceId and tool are required." } };
  }
  if (
    cleanTool === "write_file" &&
    args.content === undefined &&
    args.content_base64 === undefined
  ) {
    return {
      status: 400,
      body: { ok: false, message: "Either 'content' or 'content_base64' is required." },
    };
  }

  const row = authDb.findDevice(cleanDeviceId);
  if (!row || (!skipOwnershipCheck && row.user_id !== userId)) {
    return { status: 404, body: { ok: false, message: `Device '${cleanDeviceId}' not found.` } };
  }

  const logUserId = row.user_id;
  const deviceNickname = String(row.nickname || row.name || row.id).trim();
  const summary =
    cleanTool === "execute_command"
      ? String(args.command || "")
      : `${cleanTool} ${JSON.stringify(args)}`.slice(0, 180);

  if (row.paused === 1) {
    const msg = `Device '${deviceNickname}' is paused.`;
    authDb.writeLog(
      logUserId,
      cleanDeviceId,
      cleanTool,
      summary,
      "rejected",
      Date.now() - started,
      msg,
      msg,
      deviceNickname
    );
    return {
      status: 423,
      body: {
        ok: false,
        message: msg,
        device_id: cleanDeviceId,
        device_nickname: deviceNickname,
      },
    };
  }

  if (cleanTool === "get_system_info" && !broker.hasLiveSocket(cleanDeviceId)) {
    const hasTelemetry = row.last_seen !== null;
    const msg = hasTelemetry
      ? `Device '${cleanDeviceId}' is offline; returning last recorded telemetry.`
      : `Device '${cleanDeviceId}' is offline.`;
    const offlineData = {
      os_info: row.os_info,
      hostname: row.hostname ?? null,
      cpu_percent: row.cpu_percent,
      cpu_count: row.cpu_count ?? null,
      ram_percent: row.ram_percent,
      ram_used_mb: row.ram_used_mb,
      ram_total_mb: row.ram_total_mb,
      disk_total_gb: row.disk_total_gb ?? null,
      disk_free_gb: row.disk_free_gb ?? null,
      uptime_sec: row.uptime_sec ?? null,
      agent_state: "offline",
    };
    authDb.writeLog(
      logUserId,
      cleanDeviceId,
      cleanTool,
      summary,
      hasTelemetry ? "ok" : "error",
      Date.now() - started,
      hasTelemetry ? null : msg,
      hasTelemetry ? JSON.stringify(offlineData) : msg,
      deviceNickname
    );
    return {
      status: hasTelemetry ? 200 : 503,
      body: {
        ok: hasTelemetry,
        message: msg,
        device_id: cleanDeviceId,
        device_nickname: deviceNickname,
        data: offlineData,
      },
    };
  }

  const settings = authDb.readSettings();
  const defaultTimeoutSec = Number(settings.default_timeout_sec || "15");
  const reqTimeout = Number(args.timeout_sec);
  const effectiveTimeoutSec =
    Number.isFinite(reqTimeout) && reqTimeout > 0
      ? Math.min(Math.max(Math.round(reqTimeout), 1), 30)
      : Math.min(Math.max(Math.round(defaultTimeoutSec), 1), 30);

  const requestId = crypto.randomUUID();
  const forwardedArgs =
    cleanTool === "execute_command"
      ? { ...args, timeout_sec: effectiveTimeoutSec }
      : args;

  const res = await broker.dispatchToAgent(
    cleanDeviceId,
    requestId,
    {
      type: "tool_request",
      request_id: requestId,
      tool: cleanTool,
      args: forwardedArgs,
    },
    Math.min(effectiveTimeoutSec * 1000 + 3000, MAX_TIMEOUT_MS + 3000)
  );

  if (
    cleanTool === "get_system_info" &&
    res.ok &&
    res.result &&
    typeof res.result === "object"
  ) {
    authDb.recordDeviceHeartbeat(cleanDeviceId, res.result);
  }

  const logStatus = res.ok ? "ok" : res.timedOut ? "timeout" : "error";
  const outputText = formatToolOutput(res.result) ?? (res.ok ? null : res.message);

  authDb.writeLog(
    logUserId,
    cleanDeviceId,
    cleanTool,
    summary,
    logStatus,
    Date.now() - started,
    res.ok ? null : res.message,
    outputText,
    deviceNickname
  );

  const httpStatus = res.ok ? 200 : res.timedOut ? 504 : 502;
  return {
    status: httpStatus,
    body: {
      ok: res.ok,
      message: res.message,
      device_id: cleanDeviceId,
      device_nickname: deviceNickname,
      data:
        res.result ??
        (res.output !== undefined
          ? { output: res.output }
          : outputText !== null
            ? { output: outputText }
            : undefined),
    },
  };
}

export function createUserWorkspaceRoutes(authDb, broker) {
  const router = new Hono();

  router.get("/devices", (c) => {
    const user = c.get("sessionUser");
    const devices = authDb.listUserDevices(user.id, (id) => broker.hasLiveSocket(id));
    return c.json({ ok: true, message: `${devices.length} device(s) loaded.`, devices });
  });

  router.post("/devices", async (c) => {
    const user = c.get("sessionUser");
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid device payload." }, 400);
    }
    const result = authDb.registerUserDevice({
      userId: user.id,
      id: typeof body.id === "string" ? body.id.trim() : undefined,
      name: typeof body.name === "string" ? body.name.trim() : undefined,
      nickname: typeof body.nickname === "string" ? body.nickname.trim() : undefined,
    });
    return c.json(result.body, result.status);
  });

  router.get("/devices/:id", (c) => {
    const user = c.get("sessionUser");
    const id = decodeURIComponent(c.req.param("id"));
    const result = authDb.getUserDevice(user.id, id, (devId) => broker.hasLiveSocket(devId));
    return c.json(result.body, result.status);
  });

  router.patch("/devices/:id", async (c) => {
    const user = c.get("sessionUser");
    const id = decodeURIComponent(c.req.param("id"));
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid device update payload." }, 400);
    }
    const hasSocket = broker.hasLiveSocket(id);
    const result = authDb.updateUserDevice(
      user.id,
      id,
      {
        ...(body.nickname !== undefined ? { nickname: body.nickname } : {}),
        ...(typeof body.paused === "boolean" ? { paused: body.paused } : {}),
      },
      hasSocket
    );
    if (result.ok && result.pausedChanged) {
      broker.sendControlToDevice(id, {
        type: "control",
        action: result.paused ? "pause" : "resume",
      });
    }
    return c.json(result.body, result.status);
  });

  router.post("/devices/:id/rotate-token", (c) => {
    const user = c.get("sessionUser");
    const id = decodeURIComponent(c.req.param("id"));
    const result = authDb.rotateDeviceToken(user.id, id);
    if (result.ok) {
      broker.closeDeviceSockets(id, 4003, "Device token rotated");
    }
    return c.json(result.body, result.status);
  });

  router.post("/devices/:id/pause", async (c) => {
    const user = c.get("sessionUser");
    const id = decodeURIComponent(c.req.param("id"));
    const body = await c.req.json().catch(() => ({}));
    const hasSocket = broker.hasLiveSocket(id);
    const result = authDb.toggleUserDevicePause(user.id, id, body?.paused, hasSocket);
    if (result.ok) {
      broker.sendControlToDevice(id, {
        type: "control",
        action: result.body.device.paused ? "pause" : "resume",
      });
    }
    return c.json(result.body, result.status);
  });

  router.delete("/devices/:id", (c) => {
    const user = c.get("sessionUser");
    const id = decodeURIComponent(c.req.param("id"));
    const result = authDb.deleteUserDevice(user.id, id);
    if (result.ok) {
      broker.closeDeviceSockets(id, 4001, "Device removed by owner");
    }
    return c.json(result.body, result.status);
  });

  router.get("/mcp-hub", (c) => {
    const user = c.get("sessionUser");
    const res = authDb.getUserMcpHubToken(user.id);
    if (!res.ok) {
      return c.json({ ok: false, message: res.message }, res.status || 400);
    }
    const origin = resolvePublicOrigin(c);
    const mcpUrl = `${origin}/mcp/hub?token=${encodeURIComponent(res.token)}`;
    return c.json({
      ok: true,
      message: "Unified MCP hub endpoint loaded.",
      token: res.token,
      mcp_token: res.token,
      mcp_url: mcpUrl,
      url: mcpUrl,
    });
  });

  router.post("/mcp-hub/rotate", (c) => {
    const user = c.get("sessionUser");
    const res = authDb.rotateUserMcpHubToken(user.id);
    if (!res.ok) {
      return c.json({ ok: false, message: res.message }, res.status || 400);
    }
    const origin = resolvePublicOrigin(c);
    const mcpUrl = `${origin}/mcp/hub?token=${encodeURIComponent(res.token)}`;
    return c.json({
      ok: true,
      message: "Unified MCP hub token rotated.",
      token: res.token,
      mcp_token: res.token,
      mcp_url: mcpUrl,
      url: mcpUrl,
    });
  });

  router.get("/mcp-clients", (c) => {
    const user = c.get("sessionUser");
    const result = authDb.listMcpClients(user.id);
    return c.json(result.body, result.status);
  });

  router.post("/mcp-clients", async (c) => {
    const user = c.get("sessionUser");
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid MCP client payload." }, 400);
    }
    const origin = resolvePublicOrigin(c);
    const result = authDb.createMcpClient({
      userId: user.id,
      name: body.name,
      auth_mode: body.auth_mode,
      auth_type: body.auth_type,
      redirect_uris: body.redirect_uris,
      origin,
    });
    return c.json(result.body, result.status);
  });

  router.patch("/mcp-clients/:id", async (c) => {
    const user = c.get("sessionUser");
    const id = decodeURIComponent(c.req.param("id"));
    const body = await c.req.json().catch(() => ({}));
    const result = authDb.toggleMcpClientStatus({
      userId: user.id,
      clientId: id,
      status: body?.status,
      name: body?.name,
    });
    return c.json(result.body, result.status);
  });

  router.post("/mcp-clients/:id/rotate", (c) => {
    const user = c.get("sessionUser");
    const id = decodeURIComponent(c.req.param("id"));
    const origin = resolvePublicOrigin(c);
    const result = authDb.rotateMcpClientSecret({
      userId: user.id,
      clientId: id,
      origin,
    });
    return c.json(result.body, result.status);
  });

  router.delete("/mcp-clients/:id", (c) => {
    const user = c.get("sessionUser");
    const id = decodeURIComponent(c.req.param("id"));
    const result = authDb.deleteMcpClient({
      userId: user.id,
      clientId: id,
    });
    return c.json(result.body, result.status);
  });

  router.get("/logs", (c) => {
    const user = c.get("sessionUser");
    const deviceId = c.req.query("deviceId") || "";
    const limit = c.req.query("limit") || "100";
    const result = authDb.listUserLogs(user.id, deviceId, limit);
    return c.json(result);
  });

  router.post("/commands", async (c) => {
    const user = c.get("sessionUser");
    const body = await c.req.json().catch(() => null);
    const deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
    const command = typeof body?.command === "string" ? body.command.trim() : "";
    if (!deviceId || !command) {
      return c.json({ ok: false, message: "deviceId and command are required." }, 400);
    }
    const res = await invokeDeviceTool(authDb, broker, {
      userId: user.id,
      deviceId,
      tool: "execute_command",
      args: {
        command,
        ...(body?.timeout_sec !== undefined ? { timeout_sec: body.timeout_sec } : {}),
        ...(body?.shell === "auto" || body?.shell === "powershell" ? { shell: body.shell } : {}),
      },
    });
    return c.json(res.body, res.status);
  });

  router.post("/tools", async (c) => {
    const user = c.get("sessionUser");
    const raw = await c.req.json().catch(() => null);
    const parsed = USER_TOOL_ENVELOPE_SCHEMA.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { ok: false, message: parsed.error.issues[0]?.message || "deviceId and tool are required." },
        400
      );
    }
    const argsSchema = USER_TOOL_ARGS_SCHEMAS[parsed.data.tool];
    const argsParsed = argsSchema.safeParse(parsed.data.args ?? {});
    if (!argsParsed.success) {
      return c.json(
        { ok: false, message: argsParsed.error.issues[0]?.message || `Invalid arguments for ${parsed.data.tool}.` },
        400
      );
    }
    const res = await invokeDeviceTool(authDb, broker, {
      userId: user.id,
      deviceId: parsed.data.deviceId,
      tool: parsed.data.tool,
      args: argsParsed.data || {},
    });
    return c.json(res.body, res.status);
  });

  router.post("/files", async (c) => {
    const user = c.get("sessionUser");
    const body = await c.req.json().catch(() => null);
    const deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
    const remotePath = typeof body?.remotePath === "string" ? body.remotePath : "";
    const files = Array.isArray(body?.files) ? body.files : [];

    if (!deviceId || files.length === 0) {
      return c.json({ ok: false, message: "deviceId and at least one file are required." }, 400);
    }
    if (files.length > MAX_FILES_PER_BATCH) {
      return c.json({ ok: false, message: `Max ${MAX_FILES_PER_BATCH} files allowed per batch.` }, 400);
    }
    let totalChars = 0;
    for (const f of files) {
      if (!f || typeof f.name !== "string" || !f.name.trim() || typeof f.data !== "string") {
        return c.json({ ok: false, message: "Invalid file transfer payload." }, 400);
      }
      if (f.data.length > MAX_FILE_B64_CHARS) {
        return c.json({ ok: false, message: `File '${f.name}' exceeds the 5 MB transfer limit.` }, 413);
      }
      totalChars += f.data.length;
    }
    if (totalChars > MAX_BATCH_B64_CHARS) {
      return c.json({ ok: false, message: "Total upload batch exceeds the 10 MB transfer limit." }, 413);
    }

    const row = authDb.findDevice(deviceId);
    if (!row || row.user_id !== user.id) {
      return c.json({ ok: false, message: `Device '${deviceId}' not found.` }, 404);
    }
    if (row.paused === 1) {
      const msg = `Device '${deviceId}' is paused.`;
      authDb.writeLog(user.id, deviceId, "file_chunk", `${files.length} file(s)`, "rejected", 0, msg, msg);
      return c.json({ ok: false, message: msg }, 423);
    }
    if (!broker.hasLiveSocket(deviceId)) {
      const msg = `Device '${deviceId}' is offline.`;
      authDb.writeLog(user.id, deviceId, "file_chunk", `${files.length} file(s)`, "error", 0, msg, msg);
      return c.json({ ok: false, message: msg }, 503);
    }

    const results = [];
    for (const file of files) {
      const started = Date.now();
      const b64 = String(file.data || "");
      let fileSha256 = "";
      try {
        const rawBuf = Buffer.from(b64, "base64");
        if (rawBuf.byteLength > 5 * 1024 * 1024) {
          return c.json({ ok: false, message: `File '${file.name}' exceeds the 5 MB transfer limit.` }, 413);
        }
        fileSha256 = crypto.createHash("sha256").update(rawBuf).digest("hex");
      } catch {
        return c.json({ ok: false, message: `Invalid base64 payload for '${file.name}'.` }, 400);
      }

      const totalChunks = Math.max(1, Math.ceil(b64.length / CHUNK_CHAR_SIZE));
      const transferId = crypto.randomUUID();
      let fileOk = true;
      let fileMsg = `Transferred ${file.name}.`;

      for (let seq = 0; seq < totalChunks; seq++) {
        const chunkData = b64.slice(seq * CHUNK_CHAR_SIZE, (seq + 1) * CHUNK_CHAR_SIZE);
        const ackId = `${transferId}:${seq}`;
        const res = await broker.dispatchToAgent(
          deviceId,
          ackId,
          {
            type: "file_chunk",
            transfer_id: transferId,
            request_id: ackId,
            seq,
            total: totalChunks,
            name: file.name,
            remote_path: remotePath || file.name,
            multi_file: files.length > 1,
            op: "push",
            data: chunkData,
            ...(seq === totalChunks - 1 ? { sha256: fileSha256 } : {}),
          },
          15_000
        );
        if (!res.ok) {
          fileOk = false;
          fileMsg = res.message;
          break;
        }
        if (seq === totalChunks - 1 && res.message) {
          fileMsg = res.message;
        }
      }

      authDb.writeLog(
        user.id,
        deviceId,
        "file_chunk",
        `${file.name} -> ${remotePath || file.name}`,
        fileOk ? "ok" : "error",
        Date.now() - started,
        fileOk ? null : fileMsg,
        fileMsg
      );
      results.push({ name: file.name, ok: fileOk, message: fileMsg, sha256: fileSha256 });
    }

    const failed = results.filter((r) => !r.ok);
    return c.json(
      {
        ok: failed.length === 0,
        message:
          failed.length === 0
            ? `All ${results.length} file(s) transferred.`
            : `${failed.length}/${results.length} file(s) failed: ${failed[0].message}`,
        results,
      },
      failed.length === 0 ? 200 : 502
    );
  });

  router.post("/files/pull", async (c) => {
    const started = Date.now();
    const user = c.get("sessionUser");
    const body = await c.req.json().catch(() => null);
    const deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
    const remotePath = typeof body?.remotePath === "string" ? body.remotePath.trim() : "";

    if (!deviceId || !remotePath) {
      return c.json({ ok: false, message: "deviceId and remotePath are required." }, 400);
    }

    const row = authDb.findDevice(deviceId);
    if (!row || row.user_id !== user.id) {
      return c.json({ ok: false, message: `Device '${deviceId}' not found.` }, 404);
    }
    if (row.paused === 1 || row.status === "paused") {
      const msg = `Device '${deviceId}' is paused.`;
      authDb.writeLog(user.id, deviceId, "file_pull", remotePath, "rejected", 0, msg, msg);
      return c.json({ ok: false, message: msg }, 423);
    }
    if (!broker.hasLiveSocket(deviceId)) {
      const msg = `Device '${deviceId}' is offline.`;
      authDb.writeLog(user.id, deviceId, "file_pull", remotePath, "error", 0, msg, msg);
      return c.json({ ok: false, message: msg }, 503);
    }

    const transferId = crypto.randomUUID();
    const firstAckId = `${transferId}:0`;
    const firstRes = await broker.dispatchToAgent(
      deviceId,
      firstAckId,
      {
        type: "file_chunk",
        op: "pull",
        transfer_id: transferId,
        request_id: firstAckId,
        seq: 0,
        remote_path: remotePath,
        chunk_size: CHUNK_CHAR_SIZE,
      },
      15_000
    );

    if (!firstRes.ok) {
      const status = firstRes.timedOut ? 504 : 502;
      authDb.writeLog(
        user.id,
        deviceId,
        "file_pull",
        remotePath,
        firstRes.timedOut ? "timeout" : "error",
        Date.now() - started,
        firstRes.message,
        firstRes.message
      );
      return c.json({ ok: false, message: firstRes.message }, status);
    }

    const firstMeta =
      firstRes.result && typeof firstRes.result === "object" ? firstRes.result : {};
    const totalChunks = Math.max(1, Number(firstMeta.total || 1));
    const chunks = [String(firstMeta.data || "")];

    for (let seq = 1; seq < totalChunks; seq++) {
      const ackId = `${transferId}:${seq}`;
      const chunkRes = await broker.dispatchToAgent(
        deviceId,
        ackId,
        {
          type: "file_chunk",
          op: "pull",
          transfer_id: transferId,
          request_id: ackId,
          seq,
          remote_path: remotePath,
          chunk_size: CHUNK_CHAR_SIZE,
        },
        15_000
      );
      if (!chunkRes.ok) {
        const status = chunkRes.timedOut ? 504 : 502;
        authDb.writeLog(
          user.id,
          deviceId,
          "file_pull",
          remotePath,
          chunkRes.timedOut ? "timeout" : "error",
          Date.now() - started,
          chunkRes.message,
          chunkRes.message
        );
        return c.json({ ok: false, message: chunkRes.message }, status);
      }
      const chunkMeta =
        chunkRes.result && typeof chunkRes.result === "object" ? chunkRes.result : {};
      chunks.push(String(chunkMeta.data || ""));
    }

    const fullB64 = chunks.join("");
    const rawBuf = Buffer.from(fullB64, "base64");
    if (rawBuf.byteLength > 5 * 1024 * 1024) {
      const msg = `File exceeds the 5 MB pull limit (${rawBuf.byteLength} bytes).`;
      authDb.writeLog(user.id, deviceId, "file_pull", remotePath, "error", Date.now() - started, msg, msg);
      return c.json({ ok: false, message: msg }, 413);
    }

    const actualSha256 = crypto.createHash("sha256").update(rawBuf).digest("hex").toLowerCase();
    const expectedSha256 = String(firstMeta.sha256 || "").trim().toLowerCase();
    if (expectedSha256 && actualSha256 !== expectedSha256) {
      const msg = `FileCorruptError: SHA-256 checksum mismatch (expected ${expectedSha256}, got ${actualSha256}).`;
      authDb.writeLog(user.id, deviceId, "file_pull", remotePath, "error", Date.now() - started, msg, msg);
      return c.json({ ok: false, message: msg }, 502);
    }

    const fileName =
      String(firstMeta.name || "").trim() ||
      remotePath.split(/[\\/]/).filter(Boolean).pop() ||
      "download.bin";
    const resolvedPath = String(firstMeta.path || remotePath);
    const okMessage = firstRes.message || `Pulled ${fileName} (${rawBuf.byteLength} bytes).`;

    authDb.writeLog(
      user.id,
      deviceId,
      "file_pull",
      `${resolvedPath} (${rawBuf.byteLength} B)`,
      "ok",
      Date.now() - started,
      null,
      okMessage
    );

    return c.json({
      ok: true,
      message: okMessage,
      name: fileName,
      path: resolvedPath,
      size: rawBuf.byteLength,
      sha256: actualSha256,
      data: fullB64,
    });
  });

  return router;
}

export function createAdminWorkspaceRoutes(authDb, broker) {
  const router = new Hono();

  router.get("/stats", (c) => {
    return c.json(authDb.listAdminStats((id) => broker.hasLiveSocket(id)));
  });

  router.get("/users", (c) => {
    const users = authDb.listUsers();
    return c.json({ ok: true, message: `${users.length} user(s) loaded.`, users });
  });

  router.post("/users", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const result = authDb.adminCreateUser({
      name: body.name,
      email: body.email,
      password: body.password,
      role: body.role || "user",
      max_devices: body.max_devices,
    });
    return c.json(
      result.ok
        ? { ok: true, message: result.message, user: result.user }
        : { ok: false, message: result.message },
      result.status
    );
  });

  router.patch("/users/:id", async (c) => {
    const actor = c.get("sessionUser") || { id: "admin-key", role: "admin" };
    const id = decodeURIComponent(c.req.param("id"));
    const body = await c.req.json().catch(() => ({}));
    const result = authDb.adminUpdateUser(actor, id, body);
    if (result.ok && result.user?.status === "suspended") {
      const owned = authDb.listUserDevices(id, () => false);
      for (const d of owned) {
        broker.closeDeviceSockets(d.id, 4003, "User suspended by administrator");
      }
    }
    return c.json(
      result.ok
        ? { ok: true, message: result.message, user: result.user }
        : { ok: false, message: result.message },
      result.status
    );
  });

  router.delete("/users/:id", (c) => {
    const actor = c.get("sessionUser") || { id: "admin-key", role: "admin" };
    const id = decodeURIComponent(c.req.param("id"));
    const owned = authDb.listUserDevices(id, () => false);
    const result = authDb.adminDeleteUser(actor, id);
    if (result.ok) {
      for (const d of owned) {
        broker.closeDeviceSockets(d.id, 4003, "User deleted by administrator");
      }
    }
    return c.json({ ok: result.ok, message: result.message }, result.status);
  });

  router.get("/devices", (c) => {
    return c.json(authDb.listAdminDevices((id) => broker.hasLiveSocket(id)));
  });

  router.post("/devices/:id/kill", async (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const body = await c.req.json().catch(() => ({}));
    const nextPaused = typeof body?.paused === "boolean" ? body.paused : true;
    if (nextPaused) {
      broker.closeDeviceSockets(id, 4002, "Force disconnected by administrator", {
        type: "control",
        action: "pause",
        reason: "Force disconnected by administrator",
      });
    } else {
      broker.sendControlToDevice(id, {
        type: "control",
        action: "resume",
        reason: "Resumed by administrator",
      });
    }
    const hasLive = !nextPaused && broker.hasLiveSocket(id);
    const result = authDb.adminKillDevice(id, nextPaused, hasLive);
    return c.json(result.body, result.status);
  });

  router.get("/logs", (c) => {
    const limit = c.req.query("limit") || "150";
    return c.json(authDb.listAdminLogs(limit));
  });

  router.get("/settings", (c) => {
    return c.json({ ok: true, settings: authDb.readSettings() });
  });

  router.put("/settings", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const updated = authDb.updateAdminSettings(body);
    const settings = updated.settings;
    const devRes = authDb.listAdminDevices((id) => broker.hasLiveSocket(id));
    for (const dev of devRes.devices || []) {
      broker.sendControlToDevice(dev.id, {
        type: "control",
        action: "update_guardrails",
        guardrails: {
          max_ram_percent: Number(settings.default_max_ram || 85),
          max_cpu_percent: Number(settings.default_max_cpu || 90),
          default_timeout_sec: Number(settings.default_timeout_sec || 15),
        },
      });
    }
    return c.json(updated);
  });

  return router;
}
