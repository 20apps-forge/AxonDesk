import { Hono } from "hono";

const SESSION_COOKIE = "axondesk_session";

export function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

export function extractBearer(c) {
  const authHeader = c.req.header("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return "";
}

export function extractToken(c) {
  const bearer = extractBearer(c);
  if (bearer) return bearer;
  const cookies = parseCookies(c.req.header("cookie"));
  return cookies[SESSION_COOKIE] || null;
}

function isHttpsRequest(c) {
  const proto = (c.req.header("x-forwarded-proto") || "").toLowerCase();
  return proto === "https" || c.req.url.startsWith("https://");
}

function setSessionCookie(c, token) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "Max-Age=604800",
  ];
  if (isHttpsRequest(c)) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  c.header("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(c) {
  const parts = [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
  ];
  if (isHttpsRequest(c)) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  c.header("Set-Cookie", parts.join("; "));
}

export function getAllowedOrigin(c, allowedOriginsRaw = process.env.ALLOWED_ORIGINS || "") {
  const origin = c.req.header("origin");
  if (!origin) return null;
  const allowlist = String(allowedOriginsRaw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowlist.length > 0) {
    return allowlist.includes(origin) ? origin : null;
  }
  const host = c.req.header("x-forwarded-host") || c.req.header("host");
  if (!host) return null;
  try {
    return new URL(origin).host === host ? origin : null;
  } catch {
    return null;
  }
}

export function verifySameOriginOrHeader(c, allowedOriginsRaw = process.env.ALLOWED_ORIGINS || "") {
  if (c.req.header("authorization") || c.req.header("x-admin-key")) {
    return true;
  }

  const customHeader = c.req.header("x-requested-with");
  const origin = c.req.header("origin");

  if (origin && !getAllowedOrigin(c, allowedOriginsRaw)) {
    return false;
  }
  if (!origin && !customHeader) {
    return false;
  }
  return true;
}

export function createAuthRoutes(
  authDb,
  {
    hasLiveSocket = () => false,
    getAllowedOrigins = () => process.env.ALLOWED_ORIGINS || "",
    skipCsrfGuard = false,
    closeDeviceSockets = null,
  } = {}
) {
  const router = new Hono();

  router.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (
      !skipCsrfGuard &&
      c.req.method !== "GET" &&
      c.req.method !== "HEAD" &&
      c.req.method !== "OPTIONS"
    ) {
      if (!verifySameOriginOrHeader(c, getAllowedOrigins())) {
        return c.json({ ok: false, message: "Cross-origin state mutation blocked." }, 403);
      }
    }
    await next();
  });

  router.get("/setup-status", (c) => {
    const status = authDb.getSetupStatus();
    return c.json({ ok: true, initialized: status.initialized });
  });

  router.post("/setup", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const result = authDb.completeInitialSetup({
      email: body.email,
      password: body.password,
    });
    if (!result.ok) {
      return c.json({ ok: false, message: result.message }, result.status);
    }
    setSessionCookie(c, result.token);
    return c.json(
      {
        ok: true,
        message: result.message,
        user: result.user,
        sessionToken: result.sessionToken,
        token: result.token,
      },
      result.status
    );
  });

  router.get("/public-status", (c) => {
    return c.json(authDb.getPublicStatus(hasLiveSocket));
  });

  router.get("/status", (c) => {
    const token = extractToken(c);
    const user = token ? authDb.verifySession(token) : null;
    return c.json({ ok: true, ...authDb.getStatus(), authenticated: Boolean(user), user });
  });

  router.post("/bootstrap", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const result = authDb.bootstrapAdmin({
      name: body.name,
      email: body.email,
      password: body.password,
      adminKey: body.adminKey,
    });
    if (!result.ok) {
      return c.json({ ok: false, message: result.message }, result.status);
    }
    setSessionCookie(c, result.token);
    return c.json(
      { ok: true, message: result.message, user: result.user, token: result.token },
      result.status
    );
  });

  router.post("/login", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const result = authDb.login({ email: body.email, password: body.password });
    if (!result.ok) {
      return c.json({ ok: false, message: result.message }, result.status);
    }
    setSessionCookie(c, result.token);
    return c.json(
      { ok: true, message: result.message, user: result.user, token: result.token },
      200
    );
  });

  router.post("/admin/login", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const result = authDb.loginAdmin({
      adminKey: body.adminKey,
      email: body.email,
      password: body.password,
    });
    if (!result.ok) {
      return c.json({ ok: false, message: result.message }, result.status);
    }
    setSessionCookie(c, result.token);
    return c.json(
      { ok: true, message: result.message, user: result.user, token: result.token },
      200
    );
  });

  router.post("/register", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const result = authDb.registerUser({
      name: body.name,
      email: body.email,
      password: body.password,
    });
    if (!result.ok) {
      return c.json({ ok: false, message: result.message }, result.status);
    }
    setSessionCookie(c, result.token);
    return c.json(
      { ok: true, message: result.message, user: result.user, token: result.token },
      result.status
    );
  });

  router.post("/logout", (c) => {
    const token = extractToken(c);
    if (token) {
      authDb.revokeSession(token);
    }
    clearSessionCookie(c);
    return c.json({ ok: true, message: "Signed out." });
  });

  router.get("/me", (c) => {
    const token = extractToken(c);
    const user = authDb.verifySession(token);
    if (!user) {
      return c.json({ ok: false, message: "Authentication required." }, 401);
    }
    return c.json({ ok: true, user });
  });

  router.post("/password", async (c) => {
    const token = extractToken(c);
    const user = authDb.verifySession(token);
    if (!user) {
      return c.json({ ok: false, message: "Authentication required." }, 401);
    }
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const result = authDb.changeOwnPassword(user.id, {
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });
    return c.json({ ok: result.ok, message: result.message }, result.status);
  });

  router.post("/profile", async (c) => {
    const token = extractToken(c);
    const user = authDb.verifySession(token);
    if (!user) {
      return c.json({ ok: false, message: "Authentication required." }, 401);
    }
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const result = authDb.updateProfile(user.id, {
      name: body.name,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });
    return c.json(
      result.ok
        ? { ok: true, message: result.message, user: result.user }
        : { ok: false, message: result.message },
      result.status
    );
  });

  router.get("/users", (c) => {
    const token = extractToken(c);
    const actor = authDb.verifySession(token);
    if (!actor) return c.json({ ok: false, message: "Authentication required." }, 401);
    if (actor.role !== "admin") {
      return c.json({ ok: false, message: "Admin privileges required." }, 403);
    }
    return c.json({ ok: true, users: authDb.listUsers() });
  });

  router.post("/users", async (c) => {
    const token = extractToken(c);
    const actor = authDb.verifySession(token);
    if (!actor) return c.json({ ok: false, message: "Authentication required." }, 401);
    if (actor.role !== "admin") {
      return c.json({ ok: false, message: "Admin privileges required." }, 403);
    }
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
    if (!result.ok) {
      return c.json({ ok: false, message: result.message }, result.status);
    }
    return c.json({ ok: true, message: result.message, user: result.user }, result.status);
  });

  router.patch("/users/:id", async (c) => {
    const token = extractToken(c);
    const actor = authDb.verifySession(token);
    if (!actor) return c.json({ ok: false, message: "Authentication required." }, 401);
    if (actor.role !== "admin") {
      return c.json({ ok: false, message: "Admin privileges required." }, 403);
    }
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json({ ok: false, message: "Invalid JSON request body." }, 400);
    }
    const targetId = decodeURIComponent(c.req.param("id"));
    const result = authDb.adminUpdateUser(actor, targetId, body);
    if (!result.ok) {
      return c.json({ ok: false, message: result.message }, result.status);
    }
    if (typeof closeDeviceSockets === "function" && result.user?.status === "suspended") {
      const owned = authDb.listUserDevices(targetId, () => false);
      for (const d of owned) {
        closeDeviceSockets(d.id, 4003, "User suspended by administrator");
      }
    }
    return c.json({ ok: true, message: result.message, user: result.user }, result.status);
  });

  router.delete("/users/:id", (c) => {
    const token = extractToken(c);
    const actor = authDb.verifySession(token);
    if (!actor) return c.json({ ok: false, message: "Authentication required." }, 401);
    if (actor.role !== "admin") {
      return c.json({ ok: false, message: "Admin privileges required." }, 403);
    }
    const targetId = decodeURIComponent(c.req.param("id"));
    const owned =
      typeof closeDeviceSockets === "function" ? authDb.listUserDevices(targetId, () => false) : [];
    const result = authDb.adminDeleteUser(actor, targetId);
    if (result.ok && typeof closeDeviceSockets === "function") {
      for (const d of owned) {
        closeDeviceSockets(d.id, 4003, "User deleted by administrator");
      }
    }
    return c.json({ ok: result.ok, message: result.message }, result.status);
  });

  return router;
}
