import { Hono } from "hono";
import { handle } from "hono/cloudflare-pages";

type AuthBindings = HubEnv & {
  eventContext: PagesEventContext<HubEnv>;
};

const app = new Hono<{ Bindings: AuthBindings }>().basePath("/api/auth");
const SESSION_COOKIE = "axondesk_session";

function getHubStub(env: AuthBindings): DurableObjectStub {
  return env.HUB_DO.get(env.HUB_DO.idFromName("default"));
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return new Uint8Array(buf);
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < da.length; i++) {
    diff |= da[i] ^ db[i];
  }
  return diff === 0;
}

function getClientIp(request: Request): string {
  return (
    (request.headers.get("CF-Connecting-IP") || "").trim() ||
    (request.headers.get("X-Forwarded-For") || "").split(",")[0]?.trim() ||
    "unknown"
  );
}

function isHttpsRequest(request: Request): boolean {
  const proto = (request.headers.get("X-Forwarded-Proto") || "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (proto === "https") return true;
  if (proto === "http") return false;
  return request.url.startsWith("https://");
}

function buildSessionCookie(token: string, request: Request, maxAgeSec = 604800): string {
  const isHttps = isHttpsRequest(request);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${maxAgeSec}`,
    isHttps ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax",
  ];
  return parts.join("; ");
}

app.get("/setup-status", async (c) => {
  const stub = getHubStub(c.env);
  const res = await stub.fetch("https://do/internal/auth/setup-status");
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
});

app.post("/setup", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const stub = getHubStub(c.env);
  const res = await stub.fetch("https://do/internal/auth/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, clientIp: getClientIp(c.req.raw) }),
  });
  const payload = (await res.json().catch(() => ({
    ok: false,
    message: "Initial admin setup failed.",
  }))) as { ok?: boolean; sessionToken?: string; token?: string };

  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  const retryAfter = res.headers.get("Retry-After");
  if (retryAfter) headers.set("Retry-After", retryAfter);
  const issued = payload.sessionToken || payload.token;
  if (res.ok && payload.ok && issued) {
    headers.set("Set-Cookie", buildSessionCookie(issued, c.req.raw));
  }
  return new Response(JSON.stringify(payload), { status: res.status, headers });
});

app.get("/public-status", async (c) => {
  const stub = getHubStub(c.env);
  const res = await stub.fetch("https://do/internal/public/status");
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
});

app.get("/status", (c) => {
  const user = c.env.eventContext?.data?.sessionUser ?? null;
  return c.json({
    ok: true,
    mode: "production",
    authenticated: Boolean(user),
    user,
    adminKeyConfigured: Boolean((c.env.ADMIN_KEY || "").trim()),
  });
});

app.get("/me", (c) => {
  const user = c.env.eventContext?.data?.sessionUser ?? null;
  if (!user) {
    return c.json({ ok: false, message: "Authentication required." }, 401);
  }
  return c.json({ ok: true, user });
});

app.post("/register", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const stub = getHubStub(c.env);
  const res = await stub.fetch("https://do/internal/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, clientIp: getClientIp(c.req.raw) }),
  });
  const payload = (await res.json().catch(() => ({
    ok: false,
    message: "Registration failed.",
  }))) as { ok?: boolean; token?: string };

  const headers = new Headers({ "Content-Type": "application/json" });
  const retryAfter = res.headers.get("Retry-After");
  if (retryAfter) headers.set("Retry-After", retryAfter);
  if (res.ok && payload.ok && payload.token) {
    headers.set("Set-Cookie", buildSessionCookie(payload.token, c.req.raw));
  }
  return new Response(JSON.stringify(payload), { status: res.status, headers });
});

app.post("/login", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const stub = getHubStub(c.env);
  const res = await stub.fetch("https://do/internal/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, clientIp: getClientIp(c.req.raw) }),
  });
  const payload = (await res.json().catch(() => ({
    ok: false,
    message: "Login failed.",
  }))) as { ok?: boolean; token?: string };

  const headers = new Headers({ "Content-Type": "application/json" });
  const retryAfter = res.headers.get("Retry-After");
  if (retryAfter) headers.set("Retry-After", retryAfter);
  if (res.ok && payload.ok && payload.token) {
    headers.set("Set-Cookie", buildSessionCookie(payload.token, c.req.raw));
  }
  return new Response(JSON.stringify(payload), { status: res.status, headers });
});

app.post("/admin/login", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    adminKey?: string;
    email?: string;
    password?: string;
  };
  const stub = getHubStub(c.env);
  const clientIp = getClientIp(c.req.raw);

  let res: Response;
  if (typeof body.adminKey === "string" && body.adminKey.trim()) {
    const preCheck = await stub.fetch("https://do/internal/auth/rate-limit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "check", scope: "admin_key", clientIp }),
    });
    if (preCheck.status === 429) {
      const headers = new Headers({ "Content-Type": "application/json" });
      const retryAfter = preCheck.headers.get("Retry-After");
      if (retryAfter) headers.set("Retry-After", retryAfter);
      return new Response(await preCheck.text(), { status: 429, headers });
    }

    const configured = (c.env.ADMIN_KEY || "").trim();
    if (!configured) {
      return c.json({ ok: false, message: "Server ADMIN_KEY is not configured." }, 503);
    }
    if (!(await constantTimeEqual(body.adminKey.trim(), configured))) {
      await stub.fetch("https://do/internal/auth/rate-limit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "hit", scope: "admin_key", clientIp }),
      });
      return c.json({ ok: false, message: "Invalid administrator key." }, 401);
    }
    await stub.fetch("https://do/internal/auth/rate-limit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear", scope: "admin_key", clientIp }),
    });
    res = await stub.fetch("https://do/internal/auth/admin/session", { method: "POST" });
  } else {
    res = await stub.fetch("https://do/internal/auth/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: body.email, password: body.password, clientIp }),
    });
  }

  const payload = (await res.json().catch(() => ({
    ok: false,
    message: "Admin login failed.",
  }))) as { ok?: boolean; token?: string };

  const headers = new Headers({ "Content-Type": "application/json" });
  const retryAfter = res.headers.get("Retry-After");
  if (retryAfter) headers.set("Retry-After", retryAfter);
  if (res.ok && payload.ok && payload.token) {
    headers.set("Set-Cookie", buildSessionCookie(payload.token, c.req.raw));
  }
  return new Response(JSON.stringify(payload), { status: res.status, headers });
});

app.post("/logout", async (c) => {
  const token = c.env.eventContext?.data?.sessionToken || "";
  const stub = getHubStub(c.env);
  const res = await stub.fetch("https://do/internal/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const headers = new Headers({
    "Content-Type": "application/json",
    "Set-Cookie": buildSessionCookie("", c.req.raw, 0),
  });
  return new Response(await res.text(), { status: res.status, headers });
});

app.post("/profile", async (c) => {
  const user = c.env.eventContext?.data?.sessionUser ?? null;
  if (!user) {
    return c.json({ ok: false, message: "Authentication required." }, 401);
  }
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const stub = getHubStub(c.env);
  const res = await stub.fetch("https://do/internal/auth/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, userId: user.id }),
  });
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
});

app.onError((err, c) => {
  const message = err instanceof Error ? err.message : String(err);
  return c.json({ ok: false, message }, 500);
});

export const onRequest = handle(app);
