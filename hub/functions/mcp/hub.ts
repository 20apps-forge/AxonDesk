import { getHubStub, handleUnifiedHubMcpRequest } from "../_lib/mcpHubServer";

export const onRequest: PagesFunction<HubEnv> = async ({ request, env, data }) => {
  let userId = data?.mcpHubUserId || "";

  if (!userId) {
    const url = new URL(request.url);
    const auth = request.headers.get("Authorization") || "";
    const bearerToken = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
    const apiKey = (request.headers.get("X-API-Key") || "").trim();
    const queryToken = (url.searchParams.get("token") || "").trim();

    const verifyRes = await getHubStub(env).fetch("https://do/internal/mcp/authenticate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bearerToken, apiKey, queryToken }),
    });

    const verifyBody = (await verifyRes.json().catch(() => ({
      ok: false,
      message: "MCP authentication failed.",
    }))) as { ok?: boolean; userId?: string; message?: string };

    if (!verifyRes.ok || !verifyBody.ok || !verifyBody.userId) {
      const headers = new Headers({ "Content-Type": "application/json" });
      if ((verifyRes.status || 401) === 401) {
        headers.set(
          "WWW-Authenticate",
          `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource"`
        );
      }
      return new Response(
        JSON.stringify({ ok: false, message: verifyBody.message || "MCP authentication required." }),
        { status: verifyRes.status || 401, headers }
      );
    }
    userId = verifyBody.userId;
  }

  return await handleUnifiedHubMcpRequest(request, env, userId);
};
