import { Hono } from "hono";
import { handle } from "hono/cloudflare-pages";
import { z } from "zod";

type UserBindings = HubEnv & {
  eventContext: PagesEventContext<HubEnv>;
};

const app = new Hono<{ Bindings: UserBindings }>().basePath("/api/users");

function getStub(env: UserBindings): DurableObjectStub {
  return env.HUB_DO.get(env.HUB_DO.idFromName("default"));
}

function getUserId(env: UserBindings): string {
  const user = env.eventContext?.data?.sessionUser;
  if (!user?.id) throw new Error("User authentication required.");
  return user.id;
}

function resolvePublicOrigin(request: Request): string {
  const url = new URL(request.url);
  const rawProto = (request.headers.get("X-Forwarded-Proto") || "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  const proto = rawProto === "https" || rawProto === "http" ? rawProto : url.protocol.replace(":", "");
  const rawHost = (request.headers.get("X-Forwarded-Host") || request.headers.get("Host") || "")
    .split(",")[0]
    ?.trim();
  if (rawHost && /^[a-zA-Z0-9._:-]+$/.test(rawHost)) {
    return `${proto}://${rawHost}`;
  }
  return `${proto}://${url.host}`;
}

async function forwardJson(res: Response): Promise<Response> {
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
}

app.get("/devices", async (c) => {
  const userId = getUserId(c.env);
  return forwardJson(
    await getStub(c.env).fetch(
      `https://do/internal/users/devices?userId=${encodeURIComponent(userId)}`
    )
  );
});

const registerSchema = z.object({
  id: z.string().trim().min(2).max(64).optional(),
  name: z.string().trim().min(1).max(128).optional(),
  nickname: z.string().trim().min(1).max(64).optional(),
});

app.post("/devices", async (c) => {
  const userId = getUserId(c.env);
  const raw = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "Invalid device payload." },
      400
    );
  }
  return forwardJson(
    await getStub(c.env).fetch("https://do/internal/users/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...parsed.data }),
    })
  );
});

app.get("/devices/:id", async (c) => {
  const userId = getUserId(c.env);
  const id = encodeURIComponent(c.req.param("id"));
  return forwardJson(
    await getStub(c.env).fetch(
      `https://do/internal/users/devices/${id}?userId=${encodeURIComponent(userId)}`
    )
  );
});

const updateDeviceSchema = z.object({
  nickname: z.string().optional(),
  paused: z.boolean().optional(),
});

app.patch("/devices/:id", async (c) => {
  const userId = getUserId(c.env);
  const id = encodeURIComponent(c.req.param("id"));
  const raw = await c.req.json().catch(() => null);
  const parsed = updateDeviceSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "Invalid device update payload." },
      400
    );
  }
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/users/devices/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...parsed.data }),
    })
  );
});

app.post("/devices/:id/rotate-token", async (c) => {
  const userId = getUserId(c.env);
  const id = encodeURIComponent(c.req.param("id"));
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/users/devices/${id}/rotate-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    })
  );
});

app.post("/devices/:id/pause", async (c) => {
  const userId = getUserId(c.env);
  const id = encodeURIComponent(c.req.param("id"));
  const body = (await c.req.json().catch(() => ({}))) as { paused?: boolean };
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/users/devices/${id}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, paused: body.paused }),
    })
  );
});

app.delete("/devices/:id", async (c) => {
  const userId = getUserId(c.env);
  const id = encodeURIComponent(c.req.param("id"));
  return forwardJson(
    await getStub(c.env).fetch(
      `https://do/internal/users/devices/${id}?userId=${encodeURIComponent(userId)}`,
      { method: "DELETE" }
    )
  );
});

app.get("/mcp-hub", async (c) => {
  const userId = getUserId(c.env);
  const res = await getStub(c.env).fetch(
    `https://do/internal/users/mcp-hub?userId=${encodeURIComponent(userId)}`
  );
  const body = (await res.json().catch(() => ({
    ok: false,
    message: `HUB_DO returned HTTP ${res.status}`,
  }))) as { ok?: boolean; token?: string; path?: string; message?: string };
  if (!res.ok || !body.ok || !body.token) {
    return c.json(body, res.status as 200);
  }
  const origin = resolvePublicOrigin(c.req.raw);
  const mcpUrl = `${origin}/mcp/hub?token=${encodeURIComponent(body.token)}`;
  return c.json({
    ok: true,
    message: body.message || "Unified MCP hub endpoint loaded.",
    token: body.token,
    mcp_url: mcpUrl,
    url: mcpUrl,
  });
});

app.post("/mcp-hub/rotate", async (c) => {
  const userId = getUserId(c.env);
  const res = await getStub(c.env).fetch("https://do/internal/users/mcp-hub/rotate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId }),
  });
  const body = (await res.json().catch(() => ({
    ok: false,
    message: `HUB_DO returned HTTP ${res.status}`,
  }))) as { ok?: boolean; token?: string; path?: string; message?: string };
  if (!res.ok || !body.ok || !body.token) {
    return c.json(body, res.status as 200);
  }
  const origin = resolvePublicOrigin(c.req.raw);
  const mcpUrl = `${origin}/mcp/hub?token=${encodeURIComponent(body.token)}`;
  return c.json({
    ok: true,
    message: body.message || "Unified MCP hub token rotated.",
    token: body.token,
    mcp_url: mcpUrl,
    url: mcpUrl,
  });
});

app.get("/mcp-clients", async (c) => {
  const userId = getUserId(c.env);
  return forwardJson(
    await getStub(c.env).fetch(
      `https://do/internal/users/mcp-clients?userId=${encodeURIComponent(userId)}`
    )
  );
});

const createMcpClientSchema = z.object({
  name: z.string().trim().min(2).max(64),
  auth_mode: z.enum(["no_auth", "auth"]),
  auth_type: z.enum(["none", "bearer", "oauth2", "api_key", "query_token"]).optional(),
  redirect_uris: z.union([z.array(z.string()), z.string()]).optional(),
});

app.post("/mcp-clients", async (c) => {
  const userId = getUserId(c.env);
  const raw = await c.req.json().catch(() => null);
  const parsed = createMcpClientSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "Invalid MCP client payload." },
      400
    );
  }
  const origin = resolvePublicOrigin(c.req.raw);
  return forwardJson(
    await getStub(c.env).fetch("https://do/internal/users/mcp-clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, origin, ...parsed.data }),
    })
  );
});

const updateMcpClientSchema = z.object({
  status: z.enum(["active", "revoked"]).optional(),
  name: z.string().trim().min(2).max(64).optional(),
});

app.patch("/mcp-clients/:id", async (c) => {
  const userId = getUserId(c.env);
  const id = encodeURIComponent(c.req.param("id"));
  const raw = await c.req.json().catch(() => ({}));
  const parsed = updateMcpClientSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "Invalid MCP client update payload." },
      400
    );
  }
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/users/mcp-clients/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...parsed.data }),
    })
  );
});

app.post("/mcp-clients/:id/rotate", async (c) => {
  const userId = getUserId(c.env);
  const id = encodeURIComponent(c.req.param("id"));
  const origin = resolvePublicOrigin(c.req.raw);
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/users/mcp-clients/${id}/rotate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, origin }),
    })
  );
});

app.delete("/mcp-clients/:id", async (c) => {
  const userId = getUserId(c.env);
  const id = encodeURIComponent(c.req.param("id"));
  return forwardJson(
    await getStub(c.env).fetch(
      `https://do/internal/users/mcp-clients/${id}?userId=${encodeURIComponent(userId)}`,
      { method: "DELETE" }
    )
  );
});

app.get("/logs", async (c) => {
  const userId = getUserId(c.env);
  const params = new URLSearchParams({ userId });
  const deviceId = c.req.query("deviceId");
  const limit = c.req.query("limit");
  if (deviceId) params.set("deviceId", deviceId);
  if (limit) params.set("limit", limit);
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/users/logs?${params.toString()}`)
  );
});

const commandSchema = z.object({
  deviceId: z.string().trim().min(1),
  command: z.string().trim().min(1),
  timeout_sec: z.number().min(1).max(30).optional(),
  shell: z.enum(["auto", "powershell"]).optional(),
});

app.post("/commands", async (c) => {
  const userId = getUserId(c.env);
  const raw = await c.req.json().catch(() => null);
  const parsed = commandSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "deviceId and command are required." },
      400
    );
  }
  return forwardJson(
    await getStub(c.env).fetch("https://do/internal/users/tool", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        deviceId: parsed.data.deviceId,
        tool: "execute_command",
        args: {
          command: parsed.data.command,
          timeout_sec: parsed.data.timeout_sec,
          ...(parsed.data.shell ? { shell: parsed.data.shell } : {}),
        },
      }),
    })
  );
});

const ALLOWED_USER_TOOLS = [
  "get_system_info",
  "execute_command",
  "read_file",
  "write_file",
  "list_directory",
  "delete_path",
] as const;

const toolArgsSchemas: Record<(typeof ALLOWED_USER_TOOLS)[number], z.ZodTypeAny> = {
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

const toolEnvelopeSchema = z.object({
  deviceId: z.string().trim().min(1, "deviceId and tool are required."),
  tool: z.enum(ALLOWED_USER_TOOLS, {
    errorMap: () => ({
      message: `Unsupported tool. Allowed tools: ${ALLOWED_USER_TOOLS.join(", ")}.`,
    }),
  }),
  args: z.record(z.unknown()).optional(),
});

app.post("/tools", async (c) => {
  const userId = getUserId(c.env);
  const raw = await c.req.json().catch(() => null);
  const parsed = toolEnvelopeSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "deviceId and tool are required." },
      400
    );
  }
  const argsParsed = toolArgsSchemas[parsed.data.tool].safeParse(parsed.data.args ?? {});
  if (!argsParsed.success) {
    return c.json(
      { ok: false, message: argsParsed.error.issues[0]?.message || `Invalid arguments for ${parsed.data.tool}.` },
      400
    );
  }
  return forwardJson(
    await getStub(c.env).fetch("https://do/internal/users/tool", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        deviceId: parsed.data.deviceId,
        tool: parsed.data.tool,
        args: argsParsed.data || {},
      }),
    })
  );
});

const MAX_FILES_PER_BATCH = 20;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BATCH_BYTES = 10 * 1024 * 1024;
const MAX_FILE_B64_CHARS = Math.ceil(MAX_FILE_BYTES / 3) * 4;
const MAX_BATCH_B64_CHARS = Math.ceil(MAX_BATCH_BYTES / 3) * 4;

const filesSchema = z.object({
  deviceId: z.string().trim().min(1),
  remotePath: z.string().optional(),
  files: z
    .array(
      z.object({
        name: z.string().min(1),
        data: z.string().max(MAX_FILE_B64_CHARS, "File exceeds the 5 MB transfer limit."),
      })
    )
    .min(1)
    .max(MAX_FILES_PER_BATCH, `Max ${MAX_FILES_PER_BATCH} files allowed per batch.`),
});

app.post("/files", async (c) => {
  const userId = getUserId(c.env);
  const raw = await c.req.json().catch(() => null);
  const parsed = filesSchema.safeParse(raw);
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message || "Invalid file transfer payload.";
    const status = firstMsg.includes("5 MB") ? 413 : 400;
    return c.json({ ok: false, message: firstMsg }, status);
  }
  const totalChars = parsed.data.files.reduce((sum, f) => sum + f.data.length, 0);
  if (totalChars > MAX_BATCH_B64_CHARS) {
    return c.json(
      { ok: false, message: "Total upload batch exceeds the 10 MB transfer limit." },
      413
    );
  }
  return forwardJson(
    await getStub(c.env).fetch("https://do/internal/users/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...parsed.data }),
    })
  );
});

const pullFileSchema = z.object({
  deviceId: z.string().trim().min(1, "deviceId is required."),
  remotePath: z.string().trim().min(1, "remotePath is required."),
});

app.post("/files/pull", async (c) => {
  const userId = getUserId(c.env);
  const raw = await c.req.json().catch(() => null);
  const parsed = pullFileSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "deviceId and remotePath are required." },
      400
    );
  }
  return forwardJson(
    await getStub(c.env).fetch("https://do/internal/users/files/pull", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...parsed.data }),
    })
  );
});

app.onError((err, c) => {
  const message = err instanceof Error ? err.message : String(err);
  return c.json({ ok: false, message }, 500);
});

export const onRequest = handle(app);
