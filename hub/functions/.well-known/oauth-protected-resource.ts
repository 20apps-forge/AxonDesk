export const onRequestGet: PagesFunction<HubEnv> = async ({ request }) => {
  const origin = new URL(request.url).origin;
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
