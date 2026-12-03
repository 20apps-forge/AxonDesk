import test from "node:test";
import assert from "node:assert/strict";
import {
  buildClientConfigSnippets,
  buildClientEndpointUrl,
  formatAuthModeLabel,
  isValidOAuthRedirectUri,
  sanitizePostLoginRedirect,
  validateMcpClientInput,
  verifyPkceChallenge,
  bytesToBase64Url,
} from "./mcpClients.js";

test("validateMcpClientInput validates client name, auth modes, auth types, and redirect URIs", () => {
  assert.equal(validateMcpClientInput({ name: "A" }).ok, false);

  const noAuth = validateMcpClientInput({
    name: "  ChatGPT Web  ",
    authMode: "no_auth",
    authType: "bearer",
  });
  assert.equal(noAuth.ok, true);
  assert.equal(noAuth.data.name, "ChatGPT Web");
  assert.equal(noAuth.data.authMode, "no_auth");
  assert.equal(noAuth.data.authType, "none");

  const oauth = validateMcpClientInput({
    name: "Claude Web",
    authMode: "auth",
    authType: "oauth2",
    redirectUris: "https://claude.ai/api/mcp/auth_callback, http://localhost:6274/oauth/callback",
  });
  assert.equal(oauth.ok, true);
  assert.deepEqual(oauth.data.redirectUris, [
    "https://claude.ai/api/mcp/auth_callback",
    "http://localhost:6274/oauth/callback",
  ]);

  const badRedirect = validateMcpClientInput({
    name: "Bad Client",
    authMode: "auth",
    authType: "oauth2",
    redirectUris: ["http://evil.example/cb"],
  });
  assert.equal(badRedirect.ok, false);

  assert.equal(isValidOAuthRedirectUri("javascript:alert(1)"), false);
  assert.equal(isValidOAuthRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect"), true);
});

test("formatAuthModeLabel, buildClientEndpointUrl, and config snippets produce exact formats", () => {
  assert.equal(formatAuthModeLabel("no_auth", "none"), "No Auth");
  assert.equal(formatAuthModeLabel("auth", "bearer"), "Bearer");
  assert.equal(formatAuthModeLabel("auth", "oauth2"), "OAuth 2.0");
  assert.equal(formatAuthModeLabel("auth", "api_key"), "API Key");
  assert.equal(formatAuthModeLabel("auth", "query_token"), "Query Token");

  const noAuthUrl = buildClientEndpointUrl({
    origin: "https://hub.example.com/",
    clientId: "cli_1234",
    authMode: "no_auth",
    authType: "none",
    rawSecret: "sec_abcd",
  });
  assert.equal(noAuthUrl, "https://hub.example.com/mcp/c/cli_1234/sec_abcd");

  const maskedNoAuthUrl = buildClientEndpointUrl({
    origin: "https://hub.example.com/",
    clientId: "cli_1234",
    authMode: "no_auth",
    authType: "none",
    secretPrefix: "s_123456",
  });
  assert.equal(maskedNoAuthUrl, "https://hub.example.com/mcp/c/cli_1234/s_123456...");

  const queryTokenUrl = buildClientEndpointUrl({
    origin: "https://hub.example.com/",
    clientId: "cli_5678",
    authMode: "auth",
    authType: "query_token",
    rawSecret: "axm_q_999",
  });
  assert.equal(queryTokenUrl, "https://hub.example.com/mcp/hub?token=axm_q_999");

  const bearerSnippets = buildClientConfigSnippets({
    origin: "https://hub.example.com",
    client: { id: "cli_2", name: "Cursor", auth_mode: "auth", auth_type: "bearer" },
    rawSecret: "axm_b_secret",
  });
  assert.ok(bearerSnippets.mcpJson.includes("Bearer axm_b_secret"));
  assert.ok(bearerSnippets.chatgptText.includes("https://hub.example.com/mcp/hub"));

  const oauthSnippets = buildClientConfigSnippets({
    origin: "https://hub.example.com",
    client: {
      id: "cli_3",
      name: "ChatGPT",
      auth_mode: "auth",
      auth_type: "oauth2",
      oauth_client_id: "axc_999",
    },
    rawSecret: "axs_secret",
  });
  assert.ok(oauthSnippets.chatgptText.includes("Client ID: axc_999"));
  assert.ok(oauthSnippets.chatgptText.includes("Authorization URL: https://hub.example.com/api/oauth/authorize"));
});

test("verifyPkceChallenge verifies S256 and plain PKCE challenges", async () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = bytesToBase64Url(new Uint8Array(digest));

  assert.equal(await verifyPkceChallenge(verifier, challenge, "S256"), true);
  assert.equal(await verifyPkceChallenge("wrong-verifier", challenge, "S256"), false);
  assert.equal(await verifyPkceChallenge("plain-code", "plain-code", "plain"), true);
  assert.equal(await verifyPkceChallenge("plain-code", "other-code", "plain"), false);
});

test("sanitizePostLoginRedirect allows only safe internal OAuth/user paths", () => {
  assert.equal(sanitizePostLoginRedirect("/api/oauth/authorize?client_id=abc"), "/api/oauth/authorize?client_id=abc");
  assert.equal(sanitizePostLoginRedirect("/users/mcp-settings"), "/users/mcp-settings");
  assert.equal(sanitizePostLoginRedirect("https://evil.com"), null);
  assert.equal(sanitizePostLoginRedirect("//evil.com/phish"), null);
  assert.equal(sanitizePostLoginRedirect("/admin/dashboard"), null);
});
