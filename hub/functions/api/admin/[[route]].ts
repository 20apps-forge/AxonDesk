import { Hono } from "hono";
import { handle } from "hono/cloudflare-pages";

type AdminBindings = HubEnv & {
  eventContext: PagesEventContext<HubEnv>;
};

const app = new Hono<{ Bindings: AdminBindings }>().basePath("/api/admin");

function getStub(env: AdminBindings): DurableObjectStub {
  return env.HUB_DO.get(env.HUB_DO.idFromName("default"));
}

async function forwardJson(res: Response): Promise<Response> {
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
}

app.get("/stats", async (c) => {
  return forwardJson(await getStub(c.env).fetch("https://do/internal/admin/stats"));
});

app.get("/users", async (c) => {
  return forwardJson(await getStub(c.env).fetch("https://do/internal/admin/users"));
});

app.post("/users", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  return forwardJson(
    await getStub(c.env).fetch("https://do/internal/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
});

app.patch("/users/:id", async (c) => {
  const id = encodeURIComponent(c.req.param("id"));
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const actorId =
    c.env.eventContext?.data?.sessionUser?.id ||
    (c.env.eventContext?.data?.adminKeyValid ? "admin-key" : "");
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, actorId }),
    })
  );
});

app.delete("/users/:id", async (c) => {
  const id = encodeURIComponent(c.req.param("id"));
  const actorId =
    c.env.eventContext?.data?.sessionUser?.id ||
    (c.env.eventContext?.data?.adminKeyValid ? "admin-key" : "");
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/admin/users/${id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actorId }),
    })
  );
});

app.get("/devices", async (c) => {
  return forwardJson(await getStub(c.env).fetch("https://do/internal/admin/devices"));
});

app.post("/devices/:id/kill", async (c) => {
  const id = encodeURIComponent(c.req.param("id"));
  const body = await c.req.json().catch(() => ({}));
  return forwardJson(
    await getStub(c.env).fetch(`https://do/internal/admin/devices/${id}/kill`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
});

app.get("/logs", async (c) => {
  const limit = c.req.query("limit") || "150";
  return forwardJson(
    await getStub(c.env).fetch(
      `https://do/internal/admin/logs?limit=${encodeURIComponent(limit)}`
    )
  );
});

app.get("/settings", async (c) => {
  return forwardJson(await getStub(c.env).fetch("https://do/internal/admin/settings"));
});

app.put("/settings", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return forwardJson(
    await getStub(c.env).fetch("https://do/internal/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
});

app.onError((err, c) => {
  const message = err instanceof Error ? err.message : String(err);
  return c.json({ ok: false, message }, 500);
});

export const onRequest = handle(app);
