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
      resource: `${origin}/mcp/hub`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:tools"],
      resource_name: "AxonDesk Unified MCP Hub",
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=300",
      },
    }
  );
};
