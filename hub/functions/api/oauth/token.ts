import { getHubStub } from "../../_lib/mcpHubServer";

function parseBasicAuth(header: string | null): { clientId?: string; clientSecret?: string } {
  if (!header || !header.toLowerCase().startsWith("basic ")) return {};
  try {
    const decoded = atob(header.slice(6).trim());
    const idx = decoded.indexOf(":");
    if (idx === -1) return {};
    return {
      clientId: decodeURIComponent(decoded.slice(0, idx)),
      clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
    };
  } catch {
    return {};
  }
}

export const onRequestPost: PagesFunction<HubEnv> = async ({ request, env }) => {
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  const payload: Record<string, string> = {};

  if (contentType.includes("application/json")) {
    const json = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (json && typeof json === "object") {
      for (const [k, v] of Object.entries(json)) {
        if (typeof v === "string") payload[k] = v;
      }
    }
  } else {
    const text = await request.text().catch(() => "");
    const params = new URLSearchParams(text);
    params.forEach((v, k) => {
      payload[k] = v;
    });
  }

  const basic = parseBasicAuth(request.headers.get("Authorization"));
  if (!payload.client_id && basic.clientId) payload.client_id = basic.clientId;
  if (!payload.client_secret && basic.clientSecret) payload.client_secret = basic.clientSecret;

  const res = await getHubStub(env).fetch("https://do/internal/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  return new Response(await res.text(), {
    status: res.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Pragma: "no-cache",
    },
  });
};
