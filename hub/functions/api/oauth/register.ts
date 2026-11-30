import { getHubStub } from "../../_lib/mcpHubServer";

export const onRequestPost: PagesFunction<HubEnv> = async ({ request, env, data }) => {
  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") {
    return Response.json(
      { error: "invalid_client_metadata", error_description: "JSON body is required." },
      { status: 400 }
    );
  }

  const clientIp =
    (request.headers.get("CF-Connecting-IP") || "").trim() ||
    (request.headers.get("X-Forwarded-For") || "").split(",")[0]?.trim() ||
    "unknown";

  const res = await getHubStub(env).fetch("https://do/internal/oauth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: raw.client_name,
      redirect_uris: raw.redirect_uris,
      token_endpoint_auth_method: raw.token_endpoint_auth_method,
      userId: data?.sessionUser?.id || "",
      clientIp,
    }),
  });

  return new Response(await res.text(), {
    status: res.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
};
