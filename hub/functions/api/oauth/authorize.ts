import { getHubStub } from "../../_lib/mcpHubServer";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const OAUTH_CSRF_COOKIE = "axondesk_oauth_csrf";

function generateCsrfToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function parseCookieValue(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  for (const part of cookieHeader.split(";")) {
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

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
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

function buildCsrfCookie(token: string, request: Request, maxAgeSec: number): string {
  const isHttps = isHttpsRequest(request);
  const attrs = [
    `${OAUTH_CSRF_COOKIE}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/api/oauth/authorize",
    `Max-Age=${maxAgeSec}`,
    isHttps ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax",
  ];
  return attrs.join("; ");
}

function buildErrorRedirect(
  redirectUri: string,
  error: string,
  description: string,
  state: string,
  clearCookie?: string
): Response {
  const target = new URL(redirectUri);
  target.searchParams.set("error", error);
  target.searchParams.set("error_description", description);
  if (state) target.searchParams.set("state", state);
  const headers = new Headers({ Location: target.toString(), "Cache-Control": "no-store" });
  if (clearCookie) headers.append("Set-Cookie", clearCookie);
  return new Response(null, { status: 302, headers });
}

function renderConsentHtml(params: {
  clientName: string;
  userEmail: string;
  clientId: string;
  redirectUri: string;
  state: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  csrfToken: string;
}): string {
  const clientName = escapeHtml(params.clientName);
  const userEmail = escapeHtml(params.userEmail);
  const clientId = escapeHtml(params.clientId);
  const redirectUri = escapeHtml(params.redirectUri);
  const state = escapeHtml(params.state);
  const scope = escapeHtml(params.scope || "mcp:tools");
  const codeChallenge = escapeHtml(params.codeChallenge);
  const codeChallengeMethod = escapeHtml(params.codeChallengeMethod || "S256");
  const csrfToken = escapeHtml(params.csrfToken);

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
    .title {
      margin: 0 0 12px 0;
      font-size: 15px;
      font-weight: 500;
    }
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
    .approve {
      background: #2563eb;
      color: #ffffff;
      border: 1px solid #2563eb;
    }
    .deny {
      background: #ffffff;
      color: #111827;
      border: 1px solid #d1d5db;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">Authorize MCP Client</h1>
    <div class="row"><span class="label">Client</span><span class="val">${clientName}</span></div>
    <div class="row"><span class="label">Account</span><span class="val">${userEmail}</span></div>
    <div class="row"><span class="label">Scope</span><span class="val">${scope}</span></div>
    <div class="row"><span class="label">Redirect</span><span class="val">${redirectUri}</span></div>
    <form method="POST" action="/api/oauth/authorize">
      <input type="hidden" name="csrf_token" value="${csrfToken}" />
      <input type="hidden" name="client_id" value="${clientId}" />
      <input type="hidden" name="redirect_uri" value="${redirectUri}" />
      <input type="hidden" name="state" value="${state}" />
      <input type="hidden" name="scope" value="${scope}" />
      <input type="hidden" name="code_challenge" value="${codeChallenge}" />
      <input type="hidden" name="code_challenge_method" value="${codeChallengeMethod}" />
      <div class="actions">
        <button class="deny" type="submit" name="action" value="deny">Deny</button>
        <button class="approve" type="submit" name="action" value="approve">Authorize</button>
      </div>
    </form>
  </div>
</body>
</html>`;
}

export const onRequestGet: PagesFunction<HubEnv> = async ({ request, env, data }) => {
  const url = new URL(request.url);
  const clientId = (url.searchParams.get("client_id") || "").trim();
  const redirectUri = (url.searchParams.get("redirect_uri") || "").trim();
  const responseType = (url.searchParams.get("response_type") || "code").trim();
  const state = (url.searchParams.get("state") || "").trim();
  const scope = (url.searchParams.get("scope") || "mcp:tools").trim();
  const codeChallenge = (url.searchParams.get("code_challenge") || "").trim();
  const codeChallengeMethod = (url.searchParams.get("code_challenge_method") || "S256").trim();

  if (responseType !== "code") {
    return Response.json(
      { error: "unsupported_response_type", error_description: "Only response_type=code is supported." },
      { status: 400 }
    );
  }
  if (!clientId || !redirectUri) {
    return Response.json(
      { error: "invalid_request", error_description: "client_id and redirect_uri are required." },
      { status: 400 }
    );
  }
  if (!codeChallenge) {
    return Response.json(
      { error: "invalid_request", error_description: "PKCE code_challenge is required." },
      { status: 400 }
    );
  }
  if (codeChallengeMethod !== "S256" && codeChallengeMethod !== "plain") {
    return Response.json(
      {
        error: "invalid_request",
        error_description: "Unsupported code_challenge_method. Expected 'S256' or 'plain'.",
      },
      { status: 400 }
    );
  }

  // Require logged-in AxonDesk user; otherwise redirect to /users/login?next=...
  const sessionUser = data?.sessionUser;
  if (!sessionUser) {
    const nextPath = `${url.pathname}${url.search}`;
    const publicOrigin = resolvePublicOrigin(request);
    const loginUrl = `${publicOrigin}/users/login?next=${encodeURIComponent(nextPath)}`;
    return Response.redirect(loginUrl, 302);
  }

  const lookupRes = await getHubStub(env).fetch("https://do/internal/oauth/client-lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, redirect_uri: redirectUri }),
  });

  const lookupBody = (await lookupRes.json().catch(() => ({
    ok: false,
    error: "invalid_client",
    message: "Failed to verify OAuth client.",
  }))) as {
    ok?: boolean;
    error?: string;
    message?: string;
    client?: { name: string };
  };

  if (!lookupRes.ok || !lookupBody.ok || !lookupBody.client) {
    return Response.json(
      {
        error: lookupBody.error || "invalid_client",
        error_description: lookupBody.message || "Invalid OAuth client or redirect_uri.",
      },
      { status: lookupRes.status || 400 }
    );
  }

  const csrfToken = generateCsrfToken();
  const html = renderConsentHtml({
    clientName: lookupBody.client.name,
    userEmail: sessionUser.email,
    clientId,
    redirectUri,
    state,
    scope,
    codeChallenge,
    codeChallengeMethod,
    csrfToken,
  });

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Set-Cookie": buildCsrfCookie(csrfToken, request, 600),
    },
  });
};

export const onRequestPost: PagesFunction<HubEnv> = async ({ request, env, data }) => {
  const sessionUser = data?.sessionUser;
  if (!sessionUser) {
    return Response.json(
      { error: "access_denied", error_description: "User authentication required." },
      { status: 401 }
    );
  }

  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  let fields: Record<string, string> = {};

  if (contentType.includes("application/json")) {
    const json = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    for (const [k, v] of Object.entries(json || {})) {
      if (typeof v === "string") fields[k] = v;
    }
  } else {
    const form = await request.formData().catch(() => null);
    if (form) {
      form.forEach((v, k) => {
        if (typeof v === "string") fields[k] = v;
      });
    }
  }

  const action = (fields.action || "approve").trim().toLowerCase();
  const clientId = (fields.client_id || "").trim();
  const redirectUri = (fields.redirect_uri || "").trim();
  const state = (fields.state || "").trim();
  const codeChallenge = (fields.code_challenge || "").trim();
  const codeChallengeMethod = (fields.code_challenge_method || "S256").trim();
  const formCsrf = (fields.csrf_token || "").trim();
  const cookieCsrf = parseCookieValue(request.headers.get("Cookie"), OAUTH_CSRF_COOKIE);

  if (!formCsrf || !cookieCsrf || !constantTimeEqual(formCsrf, cookieCsrf)) {
    return Response.json(
      {
        error: "invalid_request",
        error_description: "Invalid or expired authorization consent CSRF token.",
      },
      { status: 403 }
    );
  }

  if (!clientId || !redirectUri) {
    return Response.json(
      { error: "invalid_request", error_description: "client_id and redirect_uri are required." },
      { status: 400 }
    );
  }
  if (action !== "deny" && !codeChallenge) {
    return Response.json(
      { error: "invalid_request", error_description: "PKCE code_challenge is required." },
      { status: 400 }
    );
  }
  if (codeChallenge && codeChallengeMethod !== "S256" && codeChallengeMethod !== "plain") {
    return Response.json(
      {
        error: "invalid_request",
        error_description: "Unsupported code_challenge_method. Expected 'S256' or 'plain'.",
      },
      { status: 400 }
    );
  }

  // Validate redirect_uri before redirecting even on deny
  const lookupRes = await getHubStub(env).fetch("https://do/internal/oauth/client-lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, redirect_uri: redirectUri }),
  });
  const lookupBody = (await lookupRes.json().catch(() => ({
    ok: false,
    message: "Invalid OAuth client.",
  }))) as { ok?: boolean; error?: string; message?: string };

  if (!lookupRes.ok || !lookupBody.ok) {
    return Response.json(
      {
        error: lookupBody.error || "invalid_client",
        error_description: lookupBody.message || "Invalid OAuth client or redirect_uri.",
      },
      { status: lookupRes.status || 400 }
    );
  }

  const clearCookie = buildCsrfCookie("", request, 0);

  if (action === "deny") {
    return buildErrorRedirect(
      redirectUri,
      "access_denied",
      "User denied authorization.",
      state,
      clearCookie
    );
  }

  const issueRes = await getHubStub(env).fetch("https://do/internal/oauth/authorize-code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId: sessionUser.id,
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallengeMethod,
    }),
  });
  const issueBody = (await issueRes.json().catch(() => ({
    ok: false,
    error: "server_error",
    message: "Failed to issue authorization code.",
  }))) as { ok?: boolean; code?: string; error?: string; message?: string };

  if (!issueRes.ok || !issueBody.ok || !issueBody.code) {
    return buildErrorRedirect(
      redirectUri,
      issueBody.error || "server_error",
      issueBody.message || "Authorization failed.",
      state,
      clearCookie
    );
  }

  const target = new URL(redirectUri);
  target.searchParams.set("code", issueBody.code);
  if (state) target.searchParams.set("state", state);
  const headers = new Headers({ Location: target.toString(), "Cache-Control": "no-store" });
  headers.append("Set-Cookie", clearCookie);
  return new Response(null, { status: 302, headers });
};
