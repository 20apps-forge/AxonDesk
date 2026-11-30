const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS = "Content-Type, Authorization, X-Admin-Key, X-Requested-With, Mcp-Session-Id";
const SESSION_COOKIE = "axondesk_session";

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

function getCorsOrigin(request: Request, env: HubEnv): string | null {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  const allowlist = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowlist.length > 0) {
    return allowlist.includes(origin) ? origin : null;
  }
  try {
    const reqUrl = new URL(request.url);
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.origin === reqUrl.origin) return origin;
    const forwardedHost = request.headers.get("X-Forwarded-Host") || request.headers.get("Host");
    if (forwardedHost && parsedOrigin.host === forwardedHost) return origin;
  } catch {
    return null;
  }
  return null;
}

function verifyCsrfRequest(request: Request, env: HubEnv): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  // Explicit machine / token headers are immune to browser cookie CSRF
  if (request.headers.get("Authorization") || request.headers.get("X-Admin-Key")) {
    return true;
  }
  const origin = request.headers.get("Origin");
  if (origin && !getCorsOrigin(request, env)) {
    return false;
  }
  const customHeader = request.headers.get("X-Requested-With");
  if (!origin && !customHeader) {
    return false;
  }
  return true;
}

function applyCorsHeaders(headers: Headers, request: Request, env: HubEnv): void {
  const allowedOrigin = getCorsOrigin(request, env);
  if (allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
    headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
    headers.set("Vary", "Origin");
  }
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const map: Record<string, string> = {};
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

function extractBearer(request: Request): string {
  const auth = request.headers.get("Authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

function extractSessionToken(request: Request): string {
  const bearer = extractBearer(request);
  if (bearer) return bearer;
  const cookies = parseCookies(request.headers.get("Cookie"));
  return cookies[SESSION_COOKIE] || "";
}

export const onRequest: PagesFunction<HubEnv> = async (context) => {
  const { request, env, next } = context;
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    const headers = new Headers();
    applyCorsHeaders(headers, request, env);
    return new Response(null, { status: 204, headers });
  }

  try {
    if (url.pathname.startsWith("/api/") && !verifyCsrfRequest(request, env)) {
      const res = Response.json(
        { ok: false, message: "Cross-origin state mutation blocked." },
        { status: 403 }
      );
      applyCorsHeaders(res.headers, request, env);
      return res;
    }

    if (!env.HUB_DO && (url.pathname.startsWith("/api/") || url.pathname.startsWith("/mcp/") || url.pathname.startsWith("/ws/"))) {
      const res = Response.json(
        { ok: false, message: "HUB_DO Durable Object binding is not configured." },
        { status: 503 }
      );
      applyCorsHeaders(res.headers, request, env);
      return res;
    }

    const sessionToken = extractSessionToken(request);
    context.data.sessionToken = sessionToken;
    context.data.sessionUser = null;
    context.data.adminKeyValid = false;

    const configuredAdminKey = (env.ADMIN_KEY || "").trim();
    const providedAdminKey =
      (request.headers.get("X-Admin-Key") || "").trim() || extractBearer(request);

    if (configuredAdminKey && providedAdminKey) {
      context.data.adminKeyValid = await constantTimeEqual(providedAdminKey, configuredAdminKey);
    }

    if (sessionToken && env.HUB_DO) {
      const stub = env.HUB_DO.get(env.HUB_DO.idFromName("default"));
      const verifyRes = await stub.fetch("https://do/internal/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: sessionToken }),
      });
      if (verifyRes.ok) {
        const body = (await verifyRes.json().catch(() => null)) as {
          ok?: boolean;
          user?: SessionUserData;
        } | null;
        if (body?.ok && body.user) {
          context.data.sessionUser = body.user;
        }
      }
    }

    // Protect /api/users/* routes (active authenticated user or admin)
    if (url.pathname.startsWith("/api/users")) {
      if (!context.data.sessionUser) {
        const res = Response.json(
          { ok: false, message: "User authentication required." },
          { status: 401 }
        );
        applyCorsHeaders(res.headers, request, env);
        return res;
      }
    }

    // Protect /api/admin/* routes (admin session OR valid ADMIN_KEY)
    if (url.pathname.startsWith("/api/admin")) {
      const isAdminSession = context.data.sessionUser?.role === "admin";
      if (!isAdminSession && !context.data.adminKeyValid) {
        const res = Response.json(
          { ok: false, message: "Administrator authentication required." },
          { status: 403 }
        );
        applyCorsHeaders(res.headers, request, env);
        return res;
      }
    }

    // Protect /mcp/hub (user unified MCP token) and /mcp/:deviceId (per-device token)
    if (url.pathname.startsWith("/mcp/")) {
      const parts = url.pathname.split("/").filter(Boolean);
      const target = parts[1] ? decodeURIComponent(parts[1]) : "";
      const token = (url.searchParams.get("token") || extractBearer(request)).trim();
      const stub = env.HUB_DO.get(env.HUB_DO.idFromName("default"));

      if (target === "hub") {
        if (!token) {
          const res = Response.json(
            { ok: false, message: "Unified MCP hub token (?token= or Bearer) is required." },
            { status: 401 }
          );
          applyCorsHeaders(res.headers, request, env);
          return res;
        }
        const verifyRes = await stub.fetch("https://do/internal/verify-mcp-hub", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const verifyBody = (await verifyRes.json().catch(() => ({
          ok: false,
          message: "Invalid unified MCP hub token.",
        }))) as { ok?: boolean; userId?: string; message?: string };

        if (!verifyRes.ok || !verifyBody.ok || !verifyBody.userId) {
          const res = Response.json(
            { ok: false, message: verifyBody.message || "Invalid unified MCP hub token." },
            { status: verifyRes.status || 401 }
          );
          applyCorsHeaders(res.headers, request, env);
          return res;
        }
        context.data.mcpHubUserId = verifyBody.userId;
      } else {
        if (!target || !token) {
          const res = Response.json(
            { ok: false, message: "Device ID and device token (?token= or Bearer) are required." },
            { status: 401 }
          );
          applyCorsHeaders(res.headers, request, env);
          return res;
        }

        const verifyRes = await stub.fetch("https://do/internal/verify-mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: target, token }),
        });

        if (!verifyRes.ok) {
          const errBody = await verifyRes.json().catch(() => ({
            ok: false,
            message: "Invalid device token.",
          }));
          const res = Response.json(errBody, { status: verifyRes.status });
          applyCorsHeaders(res.headers, request, env);
          return res;
        }
      }
    }

    const response = await next();
    const cloned = new Response(response.body, response);
    applyCorsHeaders(cloned.headers, request, env);
    return cloned;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const res = Response.json({ ok: false, message }, { status: 500 });
    applyCorsHeaders(res.headers, request, env);
    return res;
  }
};
