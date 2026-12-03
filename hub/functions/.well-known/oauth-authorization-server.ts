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

export const onRequestGet: PagesFunction<HubEnv> = async ({ request }) => {
  const origin = resolvePublicOrigin(request);
  return Response.json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/api/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "client_credentials", "refresh_token"],
      token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic", "none"],
      code_challenge_methods_supported: ["S256", "plain"],
      scopes_supported: ["mcp:tools"],
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=300",
      },
    }
  );
};
