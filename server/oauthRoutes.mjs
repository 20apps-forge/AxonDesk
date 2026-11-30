import crypto from "node:crypto";
import { Hono } from "hono";

const OAUTH_CSRF_COOKIE = "axondesk_oauth_csrf";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseCookieValue(cookieHeader, name) {
  if (!cookieHeader) return "";
  for (const part of String(cookieHeader).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      const v = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return "";
}

function safeEqualToken(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function buildCsrfCookie(token, reqUrl, maxAgeSec) {
  const isHttps = String(reqUrl || "").startsWith("https://");
  const attrs = [
    `${OAUTH_CSRF_COOKIE}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/api/oauth/authorize",
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

function parseBasicAuth(header) {
  if (!header || !header.toLowerCase().startsWith("basic ")) return {};
  try {
    const decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    if (idx === -1) return {};
    return {
      clientId: decodeURIComponent(decoded.slice(0, idx)),
      clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
    };
  } catch {
    return {};
  }
}

function renderConsentHtml({
  clientName,
  userEmail,
  clientId,
  redirectUri,
  state,
  scope,
  codeChallenge,
  codeChallengeMethod,
  csrfToken,
}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize MCP Client — AxonDesk</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: #f8f9fa;
      color: #111827;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      font-size: 13px;
      font-weight: 400;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: #ffffff;
      border: 1px solid #d1d5db;
      border-radius: 4px;
      padding: 16px;
    }
    .title { margin: 0 0 12px 0; font-size: 15px; font-weight: 500; }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      border-top: 1px solid #e5e7eb;
    }
    .label { color: #6b7280; }
    .val { font-weight: 500; text-align: right; word-break: break-all; }
    .actions {
      display: flex;
      gap: 8px;
      margin-top: 16px;
      padding-top: 12px;
      border-top: 1px solid #e5e7eb;
    }
    button {
      flex: 1;
      height: 32px;
      border-radius: 2px;
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
    }
    .approve { background: #2563eb; color: #ffffff; border: 1px solid #2563eb; }
    .deny { background: #ffffff; color: #111827; border: 1px solid #d1d5db; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">Authorize MCP Client</h1>
    <div class="row"><span class="label">Client</span><span class="val">${escapeHtml(clientName)}</span></div>
    <div class="row"><span class="label">Account</span><span class="val">${escapeHtml(userEmail)}</span></div>
    <div class="row"><span class="label">Scope</span><span class="val">${escapeHtml(scope || "mcp:tools")}</span></div>
    <div class="row"><span class="label">Redirect</span><span class="val">${escapeHtml(redirectUri)}</span></div>
    <form method="POST" action="/api/oauth/authorize">
      <input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}" />
      <input type="hidden" name="client_id" value="${escapeHtml(clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
      <input type="hidden" name="state" value="${escapeHtml(state)}" />
      <input type="hidden" name="scope" value="${escapeHtml(scope || "mcp:tools")}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod || "S256")}" />
      <div class="actions">
        <button class="deny" type="submit" name="action" value="deny">Deny</button>
        <button class="approve" type="submit" name="action" value="approve">Authorize</button>
      </div>
    </form>
  </div>
</body>
</html>`;
}

export function createWellKnownRoutes() {
  const router = new Hono();

  router.get("/oauth-protected-resource", (c) => {
    const origin = new URL(c.req.url).origin;
    c.header("Cache-Control", "public, max-age=300");
    return c.json({
      resource: `${origin}/mcp/hub`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:tools"],
      resource_name: "AxonDesk Unified MCP Hub",
    });
  });

  router.get("/oauth-authorization-server", (c) => {
    const origin = new URL(c.req.url).origin;
    c.header("Cache-Control", "public, max-age=300");
    return c.json({
      issuer: origin,
      authorization_endpoint: `${origin}/api/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "client_credentials", "refresh_token"],
      token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic", "none"],
      code_challenge_methods_supported: ["S256", "plain"],
      scopes_supported: ["mcp:tools"],
    });
  });

  return router;
}

export function createOAuthRoutes(authDb) {
  const router = new Hono();
  const dcrRateLimit = new Map();

  function checkDcrRateLimit(clientIp) {
    const key = String(clientIp || "unknown").slice(0, 64);
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const maxPerWindow = 20;
    const timestamps = (dcrRateLimit.get(key) || []).filter((ts) => now - ts < windowMs);
    if (timestamps.length >= maxPerWindow) {
      dcrRateLimit.set(key, timestamps);
      return false;
    }
    timestamps.push(now);
    dcrRateLimit.set(key, timestamps);
    if (dcrRateLimit.size > 500) {
      for (const [ip, list] of dcrRateLimit.entries()) {
        if (!list.some((ts) => now - ts < windowMs)) {
          dcrRateLimit.delete(ip);
        }
      }
    }
    return true;
  }

  router.post("/register", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return c.json(
        { error: "invalid_client_metadata", error_description: "JSON body is required." },
        400
      );
    }
    const user = c.get("sessionUser");
    if (!user) {
      const clientIp =
        (c.req.header("cf-connecting-ip") || "").trim() ||
        (c.req.header("x-forwarded-for") || "").split(",")[0]?.trim() ||
        "unknown";
      if (!checkDcrRateLimit(clientIp)) {
        return c.json(
          {
            error: "too_many_requests",
            error_description: "Too many dynamic client registration requests. Try again later.",
          },
          429
        );
      }
    }
    const res = authDb.oauthDynamicRegister({
      client_name: body.client_name,
      redirect_uris: body.redirect_uris,
      token_endpoint_auth_method: body.token_endpoint_auth_method,
      userId: user?.id || "",
    });
    c.header("Cache-Control", "no-store");
    return c.json(res.body, res.status);
  });

  router.get("/authorize", (c) => {
    const url = new URL(c.req.url);
    const clientId = (url.searchParams.get("client_id") || "").trim();
    const redirectUri = (url.searchParams.get("redirect_uri") || "").trim();
    const responseType = (url.searchParams.get("response_type") || "code").trim();
    const state = (url.searchParams.get("state") || "").trim();
    const scope = (url.searchParams.get("scope") || "mcp:tools").trim();
    const codeChallenge = (url.searchParams.get("code_challenge") || "").trim();
    const codeChallengeMethod = (url.searchParams.get("code_challenge_method") || "S256").trim();

    if (responseType !== "code") {
      return c.json(
        { error: "unsupported_response_type", error_description: "Only response_type=code is supported." },
        400
      );
    }
    if (!clientId || !redirectUri) {
      return c.json(
        { error: "invalid_request", error_description: "client_id and redirect_uri are required." },
        400
      );
    }
    if (codeChallenge && codeChallengeMethod !== "S256" && codeChallengeMethod !== "plain") {
      return c.json(
        {
          error: "invalid_request",
          error_description: "Unsupported code_challenge_method. Expected 'S256' or 'plain'.",
        },
        400
      );
    }

    const user = c.get("sessionUser");
    if (!user) {
      const nextPath = `${url.pathname}${url.search}`;
      return c.redirect(`${url.origin}/users/login?next=${encodeURIComponent(nextPath)}`, 302);
    }

    const lookup = authDb.oauthClientLookup({ client_id: clientId, redirect_uri: redirectUri });
    if (!lookup.ok) {
      return c.json(
        { error: lookup.error || "invalid_client", error_description: lookup.message },
        lookup.status || 400
      );
    }

    const csrfToken = crypto.randomBytes(32).toString("hex");
    c.header("Cache-Control", "no-store");
    c.header("Set-Cookie", buildCsrfCookie(csrfToken, c.req.url, 600), { append: true });
    return c.html(
      renderConsentHtml({
        clientName: lookup.client.name,
        userEmail: user.email,
        clientId,
        redirectUri,
        state,
        scope,
        codeChallenge,
        codeChallengeMethod,
        csrfToken,
      }),
      200
    );
  });

  router.post("/authorize", async (c) => {
    const user = c.get("sessionUser");
    if (!user) {
      return c.json(
        { error: "access_denied", error_description: "User authentication required." },
        401
      );
    }

    const ct = (c.req.header("content-type") || "").toLowerCase();
    const fields = {};
    if (ct.includes("application/json")) {
      const json = await c.req.json().catch(() => ({}));
      for (const [k, v] of Object.entries(json || {})) {
        if (typeof v === "string") fields[k] = v;
      }
    } else {
      const text = await c.req.text().catch(() => "");
      for (const [k, v] of new URLSearchParams(text).entries()) {
        fields[k] = v;
      }
    }

    const action = (fields.action || "approve").trim().toLowerCase();
    const clientId = (fields.client_id || "").trim();
    const redirectUri = (fields.redirect_uri || "").trim();
    const state = (fields.state || "").trim();
    const codeChallenge = (fields.code_challenge || "").trim();
    const codeChallengeMethod = (fields.code_challenge_method || "S256").trim();
    const formCsrf = (fields.csrf_token || "").trim();
    const cookieCsrf = parseCookieValue(c.req.header("cookie"), OAUTH_CSRF_COOKIE);

    if (!formCsrf || !cookieCsrf || !safeEqualToken(formCsrf, cookieCsrf)) {
      return c.json(
        {
          error: "invalid_request",
          error_description: "Invalid or expired authorization consent CSRF token.",
        },
        403
      );
    }

    if (!clientId || !redirectUri) {
      return c.json(
        { error: "invalid_request", error_description: "client_id and redirect_uri are required." },
        400
      );
    }
    if (codeChallenge && codeChallengeMethod !== "S256" && codeChallengeMethod !== "plain") {
      return c.json(
        {
          error: "invalid_request",
          error_description: "Unsupported code_challenge_method. Expected 'S256' or 'plain'.",
        },
        400
      );
    }

    const lookup = authDb.oauthClientLookup({ client_id: clientId, redirect_uri: redirectUri });
    if (!lookup.ok) {
      return c.json(
        { error: lookup.error || "invalid_client", error_description: lookup.message },
        lookup.status || 400
      );
    }

    c.header("Cache-Control", "no-store");
    c.header("Set-Cookie", buildCsrfCookie("", c.req.url, 0), { append: true });

    const target = new URL(redirectUri);
    if (action === "deny") {
      target.searchParams.set("error", "access_denied");
      target.searchParams.set("error_description", "User denied authorization.");
      if (state) target.searchParams.set("state", state);
      return c.redirect(target.toString(), 302);
    }

    const issued = authDb.oauthIssueCode({
      userId: user.id,
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallengeMethod,
    });
    if (!issued.ok) {
      target.searchParams.set("error", issued.error || "server_error");
      target.searchParams.set("error_description", issued.message || "Authorization failed.");
      if (state) target.searchParams.set("state", state);
      return c.redirect(target.toString(), 302);
    }

    target.searchParams.set("code", issued.code);
    if (state) target.searchParams.set("state", state);
    return c.redirect(target.toString(), 302);
  });

  router.post("/token", async (c) => {
    const ct = (c.req.header("content-type") || "").toLowerCase();
    const payload = {};
    if (ct.includes("application/json")) {
      const json = await c.req.json().catch(() => ({}));
      for (const [k, v] of Object.entries(json || {})) {
        if (typeof v === "string") payload[k] = v;
      }
    } else {
      const text = await c.req.text().catch(() => "");
      for (const [k, v] of new URLSearchParams(text).entries()) {
        payload[k] = v;
      }
    }

    const basic = parseBasicAuth(c.req.header("authorization"));
    if (!payload.client_id && basic.clientId) payload.client_id = basic.clientId;
    if (!payload.client_secret && basic.clientSecret) payload.client_secret = basic.clientSecret;

    const res = authDb.oauthTokenExchange(payload);
    c.header("Cache-Control", "no-store");
    c.header("Pragma", "no-cache");
    return c.json(res.body, res.status);
  });

  return router;
}
