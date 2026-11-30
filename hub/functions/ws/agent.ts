/**
 * WebSocket Upgrade Forwarder (/ws/agent -> AxonHubDO /ws)
 * Authenticates device_id + token via DO before upgrading.
 */
export const onRequestGet: PagesFunction<HubEnv> = async ({ request, env }) => {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return Response.json(
      { ok: false, message: "Expected Upgrade: websocket header." },
      { status: 426 }
    );
  }

  if (!env.HUB_DO) {
    return Response.json(
      { ok: false, message: "HUB_DO Durable Object binding is not configured." },
      { status: 503 }
    );
  }

  const incoming = new URL(request.url);
  const doUrl = new URL("https://do/ws");
  doUrl.search = incoming.search;

  const stub = env.HUB_DO.get(env.HUB_DO.idFromName("default"));
  return stub.fetch(new Request(doUrl.toString(), request));
};
