const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS =
  "Content-Type, Authorization, X-Admin-Key, X-API-Key, X-Requested-With, Mcp-Session-Id";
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
    const forwardedHost = (request.headers.get("X-Forwarded-Host") || request.headers.get("Host") || "")
      .split(",")[0]
      ?.trim();
    if (forwardedHost && parsedOrigin.host === forwardedHost) return origin;
  } catch {
    return null;
  }
  return null;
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

function verifyCsrfRequest(request: Request, env: HubEnv, pathname: string): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  // Server-to-server OAuth 2.0 registration/token exchange endpoints do not rely on session cookies
  if (pathname === "/api/oauth/register" || pathname === "/api/oauth/token") {
    return true;
  }
  const origin = request.headers.get("Origin");
  if (pathname === "/api/oauth/authorize") {
    // Consent <form method="POST"> enforces its own double-submit CSRF cookie+field and cannot attach X-Requested-With
    if (origin && !getCorsOrigin(request, env)) {
      return false;
    }
    return true;
  }
  // Explicit machine / token headers are immune to browser cookie CSRF
  if (
    request.headers.get("Authorization") ||
    request.headers.get("X-Admin-Key") ||
    request.headers.get("X-API-Key")
  ) {
    return true;
  }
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
    if (url.pathname.startsWith("/api/") && !verifyCsrfRequest(request, env, url.pathname)) {
      const res = Response.json(
        { ok: false, message: "Cross-origin state mutation blocked." },
        { status: 403 }
      );
      applyCorsHeaders(res.headers, request, env);
      return res;
    }

    if (
      !env.HUB_DO &&
      (url.pathname.startsWith("/api/") ||
        url.pathname.startsWith("/mcp/") ||
        url.pathname.startsWith("/ws/"))
    ) {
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

    const needsWebSession =
      url.pathname.startsWith("/api/") &&
      url.pathname !== "/api/oauth/token" &&
      url.pathname !== "/api/auth/setup-status" &&
      url.pathname !== "/api/auth/public-status";

    if (needsWebSession && sessionToken && env.HUB_DO) {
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

    // Protect /api/users/* routes (registered user or email-authenticated admin only — block virtual admin-key)
    if (url.pathname.startsWith("/api/users")) {
      if (!context.data.sessionUser) {
        const res = Response.json(
          { ok: false, message: "User authentication required." },
          { status: 401 }
        );
        applyCorsHeaders(res.headers, request, env);
        return res;
      }
      if (context.data.sessionUser.id === "admin-key") {
        const res = Response.json(
          { ok: false, message: "Workspace requires a registered user or admin email account." },
          { status: 403 }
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

    // Protect /mcp/hub (multi-auth), /mcp/c/:clientId/:secretSlug (no-auth isolated path), and /mcp/:deviceId (legacy per-device token)
    if (url.pathname.startsWith("/mcp/")) {
      const parts = url.pathname.split("/").filter(Boolean);
      const target = parts[1] ? decodeURIComponent(parts[1]) : "";
      const stub = env.HUB_DO.get(env.HUB_DO.idFromName("default"));

      if (target === "hub") {
        const bearerToken = extractBearer(request);
        const apiKey = (request.headers.get("X-API-Key") || "").trim();
        const queryToken = (url.searchParams.get("token") || "").trim();

        const verifyRes = await stub.fetch("https://do/internal/mcp/authenticate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bearerToken, apiKey, queryToken }),
        });
        const verifyBody = (await verifyRes.json().catch(() => ({
          ok: false,
          message: "MCP authentication failed.",
        }))) as {
          ok?: boolean;
          userId?: string;
          clientName?: string;
          authType?: string;
          message?: string;
        };

        if (!verifyRes.ok || !verifyBody.ok || !verifyBody.userId) {
          const status = verifyRes.status || 401;
          const res = Response.json(
            { ok: false, message: verifyBody.message || "MCP authentication required." },
            { status }
          );
          if (status === 401) {
            const publicOrigin = resolvePublicOrigin(request);
            res.headers.set(
              "WWW-Authenticate",
              `Bearer resource_metadata="${publicOrigin}/.well-known/oauth-protected-resource"`
            );
          }
          applyCorsHeaders(res.headers, request, env);
          return res;
        }
        context.data.mcpHubUserId = verifyBody.userId;
        context.data.mcpClientName = verifyBody.clientName;
        context.data.mcpAuthType = verifyBody.authType;
      } else if (target === "c") {
        const clientId = parts[2] ? decodeURIComponent(parts[2]) : "";
        const secretSlug = parts[3] ? decodeURIComponent(parts[3]) : "";

        const verifyRes = await stub.fetch("https://do/internal/mcp/authenticate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId, secretSlug }),
        });
        const verifyBody = (await verifyRes.json().catch(() => ({
          ok: false,
          message: "Invalid No-Auth MCP client URL.",
        }))) as {
          ok?: boolean;
          userId?: string;
          clientName?: string;
          authType?: string;
          message?: string;
        };

        if (!verifyRes.ok || !verifyBody.ok || !verifyBody.userId) {
          const res = Response.json(
            { ok: false, message: verifyBody.message || "Invalid No-Auth MCP client URL." },
            { status: verifyRes.status || 401 }
          );
          applyCorsHeaders(res.headers, request, env);
          return res;
        }
        context.data.mcpHubUserId = verifyBody.userId;
        context.data.mcpClientName = verifyBody.clientName;
        context.data.mcpAuthType = verifyBody.authType;
      } else {
        const token = (url.searchParams.get("token") || extractBearer(request)).trim();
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
    if (
      response.status === 101 ||
      Boolean((response as unknown as { webSocket?: unknown }).webSocket)
    ) {
      return response;
    }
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
