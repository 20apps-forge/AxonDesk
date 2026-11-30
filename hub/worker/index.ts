import { Hono } from "hono";
import { cors } from "hono/cors";
import { AxonHubDO } from "./hub-do";
import { MCP_TOOLS } from "./mcp-tools";

export { AxonHubDO };

export interface Env {
  HUB_DO: DurableObjectNamespace;
}

/**
 * AxonDesk edge hub.
 * Routes:
 *   POST /mcp/:deviceId   — MCP JSON-RPC tool calls (ChatGPT/Claude)
 *   GET  /mcp             — capability/tool discovery
 *   GET  /ws/agent        — agent WSS upgrade (handled inside DO)
 *   GET  /api/devices     — device registry for the dashboard
 *   POST /api/commands    — run a command on a device
 *   POST /api/files/push  — push file(s) to a device
 */

const app = new Hono<{ Bindings: Env }>();

app.use("*", cors());

function hubStub(env: Env, deviceId = "default") {
  const id = env.HUB_DO.idFromName(deviceId);
  return env.HUB_DO.get(id);
}

app.get("/", (c) => c.json({ name: "AxonDesk Hub", status: "ok" }));

// --- MCP discovery -----------------------------------------------------------
app.get("/mcp", (c) =>
  c.json({
    name: "axondesk",
    protocolVersion: "2025-06-18",
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  })
);

// --- MCP JSON-RPC ------------------------------------------------------------
app.post("/mcp/:deviceId", async (c) => {
  const deviceId = c.req.param("deviceId");
  const body = await c.req.json().catch(() => null);
  if (!body || body.jsonrpc !== "2.0") {
    return c.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }, 400);
  }
  const result = await hubStub(c.env, deviceId).fetch(
    new Request("https://do/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  return result;
});

// --- Agent WSS ---------------------------------------------------------------
app.get("/ws/agent", (c) => {
  const deviceId = c.req.query("deviceId") || "default";
  return hubStub(c.env, deviceId).fetch(
    new Request(`https://do/ws?deviceId=${deviceId}`, c.req.raw)
  );
});

// --- Dashboard REST API -------------------------------------------------------
app.get("/api/devices", async (c) => {
  const res = await hubStub(c.env).fetch(new Request("https://do/api/devices"));
  return res;
});

app.post("/api/commands", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.deviceId || !body?.command) {
    return c.json({ ok: false, message: "deviceId and command are required." }, 400);
  }
  const res = await hubStub(c.env, body.deviceId).fetch(
    new Request("https://do/api/commands", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  return res;
});

app.post("/api/files/push", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.deviceId || !body?.files?.length) {
    return c.json({ ok: false, message: "deviceId and files[] are required." }, 400);
  }
  const res = await hubStub(c.env, body.deviceId).fetch(
    new Request("https://do/api/files/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  return res;
});

export default app;
