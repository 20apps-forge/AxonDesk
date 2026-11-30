import { getHubStub, handleUnifiedHubMcpRequest } from "../../../_lib/mcpHubServer";

export const onRequest: PagesFunction<HubEnv> = async ({ request, env, params, data }) => {
  let userId = data?.mcpHubUserId || "";

  if (!userId) {
    const clientId = typeof params.clientId === "string" ? decodeURIComponent(params.clientId) : "";
    const secretSlug =
      typeof params.secretSlug === "string" ? decodeURIComponent(params.secretSlug) : "";

    const verifyRes = await getHubStub(env).fetch("https://do/internal/mcp/authenticate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, secretSlug }),
    });

    const verifyBody = (await verifyRes.json().catch(() => ({
      ok: false,
      message: "Invalid No-Auth MCP client URL.",
    }))) as { ok?: boolean; userId?: string; message?: string };

    if (!verifyRes.ok || !verifyBody.ok || !verifyBody.userId) {
      return Response.json(
        { ok: false, message: verifyBody.message || "Invalid No-Auth MCP client URL." },
        { status: verifyRes.status || 401 }
      );
    }
    userId = verifyBody.userId;
  }

  return await handleUnifiedHubMcpRequest(request, env, userId);
};
