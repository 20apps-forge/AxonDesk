/**
 * Pure Multi-Auth MCP Client validation, OAuth 2.0 redirect URI/PKCE helpers,
 * endpoint URL formatting, and ready-to-paste client config snippet builders.
 */

export const MCP_AUTH_MODES = ["no_auth", "auth"];
export const MCP_AUTH_TYPES = ["none", "bearer", "oauth2", "api_key", "query_token"];

export const AUTH_TYPE_OPTIONS = [
  { value: "bearer", label: "Bearer Authentication" },
  { value: "oauth2", label: "OAuth 2.0" },
  { value: "api_key", label: "API Key" },
  { value: "query_token", label: "Query Token" },
];

export const DEFAULT_OAUTH_REDIRECT_URIS = [
  "https://chatgpt.com/connector_platform_oauth_redirect",
  "https://chat.openai.com/aip/oauth/callback",
  "https://claude.ai/api/mcp/auth_callback",
  "http://localhost:6274/oauth/callback",
];

/**
 * Validate a single OAuth 2.0 redirect URI.
 * Permits HTTPS URLs and local loopback HTTP URLs (localhost / 127.0.0.1).
 * Rejects javascript:, data:, relative, or non-local HTTP URLs.
 * @param {string} raw
 * @returns {boolean}
 */
export function isValidOAuthRedirectUri(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.hash) return false;
    if (parsed.protocol === "https:") return Boolean(parsed.hostname);
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Normalize and validate an array or comma/newline-separated string of redirect URIs.
 * @param {unknown} input
 * @returns {{ ok: true, uris: string[] } | { ok: false, message: string }}
 */
export function parseRedirectUris(input) {
  if (input === undefined || input === null || input === "") {
    return { ok: true, uris: [...DEFAULT_OAUTH_REDIRECT_URIS] };
  }
  const rawList = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : null;

  if (!rawList) {
    return { ok: false, message: "redirect_uris must be an array or list of URLs." };
  }
  if (rawList.length === 0) {
    return { ok: true, uris: [...DEFAULT_OAUTH_REDIRECT_URIS] };
  }
  if (rawList.length > 20) {
    return { ok: false, message: "Maximum 20 redirect URIs allowed per OAuth client." };
  }
  const out = [];
  for (const item of rawList) {
    const clean = String(item || "").trim();
    if (!isValidOAuthRedirectUri(clean)) {
      return {
        ok: false,
        message: `Invalid redirect URI '${clean}'. Must use https:// or http://localhost.`,
      };
    }
    if (!out.includes(clean)) out.push(clean);
  }
  return { ok: true, uris: out };
}

/**
 * Validate MCP client creation input.
 * @param {{ name?: unknown, authMode?: unknown, authType?: unknown, redirectUris?: unknown }} payload
 * @returns {{ ok: true, data: { name: string, authMode: string, authType: string, redirectUris: string[] } } | { ok: false, message: string }}
 */
export function validateMcpClientInput(payload = {}) {
  const name = String(payload.name ?? "").trim();
  if (name.length < 2 || name.length > 64) {
    return { ok: false, message: "Client name must be between 2 and 64 characters." };
  }

  const rawMode = String(payload.authMode ?? payload.auth_mode ?? "no_auth").trim();
  if (!MCP_AUTH_MODES.includes(rawMode)) {
    return { ok: false, message: "authMode must be 'no_auth' or 'auth'." };
  }

  let authType = String(payload.authType ?? payload.auth_type ?? "").trim();
  if (rawMode === "no_auth") {
    authType = "none";
  } else {
    if (!authType || authType === "none") {
      authType = "bearer";
    }
    if (!["bearer", "oauth2", "api_key", "query_token"].includes(authType)) {
      return {
        ok: false,
        message: "authType must be one of: bearer, oauth2, api_key, query_token.",
      };
    }
  }

  let redirectUris = [];
  if (authType === "oauth2") {
    const parsedUris = parseRedirectUris(payload.redirectUris ?? payload.redirect_uris);
    if (!parsedUris.ok) return parsedUris;
    redirectUris = parsedUris.uris;
  }

  return {
    ok: true,
    data: {
      name,
      authMode: rawMode,
      authType,
      redirectUris,
    },
  };
}

/**
 * Human-readable label for Auth Mode badge/column.
 * @param {string} authMode
 * @param {string} authType
 * @returns {string}
 */
export function formatAuthModeLabel(authMode, authType) {
  if (authMode === "no_auth" || authType === "none") return "No Auth";
  if (authType === "bearer") return "Bearer";
  if (authType === "oauth2") return "OAuth 2.0";
  if (authType === "api_key") return "API Key";
  if (authType === "query_token") return "Query Token";
  return authType || authMode || "Auth";
}

/**
 * Construct the endpoint URL for an MCP client.
 * When rawSecret is omitted, returns the safe display path/URL.
 * @param {{ origin: string, clientId: string, authMode: string, authType: string, rawSecret?: string, secretPrefix?: string }} opts
 * @returns {string}
 */
export function buildClientEndpointUrl({
  origin,
  clientId,
  authMode,
  authType,
  rawSecret = "",
  secretPrefix = "",
}) {
  const base = String(origin || "").replace(/\/+$/, "");
  if (authMode === "no_auth" || authType === "none") {
    const seg = rawSecret
      ? encodeURIComponent(rawSecret)
      : `${secretPrefix || "secret"}...`;
    return `${base}/mcp/c/${encodeURIComponent(clientId)}/${seg}`;
  }
  if (authType === "query_token") {
    if (rawSecret) {
      return `${base}/mcp/hub?token=${encodeURIComponent(rawSecret)}`;
    }
    return `${base}/mcp/hub?token=${secretPrefix || "axm_q"}...`;
  }
  return `${base}/mcp/hub`;
}

/**
 * Build ready-to-paste client configuration snippets for Claude/Cursor/VS Code and ChatGPT.
 * @param {{ origin: string, client: { id: string, name: string, auth_mode: string, auth_type: string, oauth_client_id?: string | null }, rawSecret: string, endpointUrl?: string }} opts
 * @returns {{ mcpJson: string, chatgptText: string }}
 */
export function buildClientConfigSnippets({ origin, client, rawSecret, endpointUrl }) {
  const base = String(origin || "").replace(/\/+$/, "");
  const authMode = client.auth_mode || "no_auth";
  const authType = client.auth_type || "none";
  const resolvedUrl =
    endpointUrl ||
    buildClientEndpointUrl({
      origin: base,
      clientId: client.id,
      authMode,
      authType,
      rawSecret,
    });

  let serverEntry;
  if (authMode === "no_auth" || authType === "none" || authType === "query_token") {
    serverEntry = { url: resolvedUrl };
  } else if (authType === "bearer") {
    serverEntry = {
      url: `${base}/mcp/hub`,
      headers: {
        Authorization: `Bearer ${rawSecret}`,
      },
    };
  } else if (authType === "api_key") {
    serverEntry = {
      url: `${base}/mcp/hub`,
      headers: {
        "X-API-Key": rawSecret,
      },
    };
  } else {
    serverEntry = {
      url: `${base}/mcp/hub`,
      auth: {
        type: "oauth2",
        client_id: client.oauth_client_id || "",
        client_secret: rawSecret,
        authorization_url: `${base}/api/oauth/authorize`,
        token_url: `${base}/api/oauth/token`,
      },
    };
  }

  const mcpJson = JSON.stringify(
    {
      mcpServers: {
        axondesk: serverEntry,
      },
    },
    null,
    2
  );

  let chatgptLines;
  if (authMode === "no_auth" || authType === "none") {
    chatgptLines = [
      `MCP Server URL: ${resolvedUrl}`,
      `Authentication: No authentication`,
    ];
  } else if (authType === "oauth2") {
    chatgptLines = [
      `MCP Server URL: ${base}/mcp/hub`,
      `Authentication: OAuth`,
      `Client ID: ${client.oauth_client_id || ""}`,
      `Client Secret: ${rawSecret}`,
      `Authorization URL: ${base}/api/oauth/authorize`,
      `Token URL: ${base}/api/oauth/token`,
    ];
  } else if (authType === "bearer") {
    chatgptLines = [
      `MCP Server URL: ${base}/mcp/hub`,
      `Authentication: Custom Header (Bearer)`,
      `Authorization: Bearer ${rawSecret}`,
    ];
  } else if (authType === "api_key") {
    chatgptLines = [
      `MCP Server URL: ${base}/mcp/hub`,
      `Authentication: API Key Header`,
      `X-API-Key: ${rawSecret}`,
    ];
  } else {
    chatgptLines = [
      `MCP Server URL: ${resolvedUrl}`,
      `Authentication: Query Token (?token=)`,
    ];
  }

  return {
    mcpJson,
    chatgptText: chatgptLines.join("\n"),
  };
}

/**
 * Validate a relative safe post-login redirect target (prevents open redirects).
 * Allows only /users/* and /api/oauth/authorize* paths.
 * @param {string | null | undefined} nextParam
 * @returns {string | null}
 */
export function sanitizePostLoginRedirect(nextParam) {
  if (typeof nextParam !== "string") return null;
  const trimmed = nextParam.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return null;
  }
  if (
    trimmed.startsWith("/api/oauth/authorize") ||
    trimmed.startsWith("/users/")
  ) {
    return trimmed;
  }
  return null;
}

/**
 * Encode raw bytes to base64url (no padding).
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Verify an OAuth 2.0 PKCE code_verifier against a stored code_challenge.
 * Supports S256 and plain.
 * @param {string} codeVerifier
 * @param {string} codeChallenge
 * @param {string} method
 * @returns {Promise<boolean>}
 */
export async function verifyPkceChallenge(codeVerifier, codeChallenge, method = "S256") {
  const verifier = String(codeVerifier || "").trim();
  const challenge = String(codeChallenge || "").trim();
  if (!verifier || !challenge) return false;
  const normalizedMethod = String(method || "S256").toUpperCase();
  if (normalizedMethod === "PLAIN") {
    return verifier === challenge;
  }
  if (normalizedMethod === "S256") {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(verifier)
    );
    const expected = bytesToBase64Url(new Uint8Array(digest));
    return expected === challenge;
  }
  return false;
}
