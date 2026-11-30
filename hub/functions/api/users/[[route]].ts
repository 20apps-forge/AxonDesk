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
        },
      }),
    })
  );
});

const toolSchema = z.object({
  deviceId: z.string().trim().min(1),
  tool: z.string().trim().min(1),
  args: z.record(z.unknown()).optional(),
});

app.post("/tools", async (c) => {
  const userId = getUserId(c.env);
  const raw = await c.req.json().catch(() => null);
  const parsed = toolSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "deviceId and tool are required." },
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
        args: parsed.data.args || {},
      }),
    })
  );
});

const filesSchema = z.object({
  deviceId: z.string().trim().min(1),
  remotePath: z.string().optional(),
  files: z
    .array(
      z.object({
        name: z.string().min(1),
        data: z.string(),
      })
    )
    .min(1),
});

app.post("/files", async (c) => {
  const userId = getUserId(c.env);
  const raw = await c.req.json().catch(() => null);
  const parsed = filesSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { ok: false, message: parsed.error.issues[0]?.message || "Invalid file transfer payload." },
      400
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

app.onError((err, c) => {
  const message = err instanceof Error ? err.message : String(err);
  return c.json({ ok: false, message }, 500);
});

export const onRequest = handle(app);
