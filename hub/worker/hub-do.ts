import { MCP_TOOLS, runTool } from "./mcp-tools";

interface Env {
  HUB_DO: DurableObjectNamespace;
}

/**
 * HubDurableObject — one instance per device scope.
 * Holds the agent WebSocket (Hibernation API), device registry, pending
 * request map, and SQLite-backed command/file logs.
 *
 * Spec: project/ARCHITECTURE.md §3–§6.
 */
export class AxonHubDO {
  private state: DurableObjectState;
  private env: Env;
  private sockets = new Map<string, WebSocket>(); // deviceId -> agent socket

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.state.blockConcurrencyWhile(async () => {
      this.state.storage.sql.exec(
        `CREATE TABLE IF NOT EXISTS logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          time TEXT NOT NULL,
          deviceId TEXT NOT NULL,
          kind TEXT NOT NULL,
          command TEXT,
          ok INTEGER NOT NULL,
          message TEXT NOT NULL,
          output TEXT
        )`
      );
      this.state.storage.sql.exec(
        `CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          name TEXT,
          status TEXT NOT NULL DEFAULT 'offline',
          lastSeen TEXT
        )`
      );
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // --- WSS upgrade -------------------------------------------------------
    if (url.pathname === "/ws") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server);
      const deviceId = url.searchParams.get("deviceId") || "default";
      this.sockets.set(deviceId, server as unknown as WebSocket);
      this.upsertDevice(deviceId, "online");
      return new Response(null, { status: 101, webSocket: client });
    }

    // --- MCP JSON-RPC --------------------------------------------------------
    if (url.pathname === "/mcp") {
      const msg = await request.json().catch(() => null);
      return this.handleMcp(msg);
    }

    // --- Dashboard API -------------------------------------------------------
    if (url.pathname === "/api/devices") return this.listDevices();
    if (url.pathname === "/api/commands" && request.method === "POST") {
      const body = await request.json();
      return this.runCommand(body);
    }
    if (url.pathname === "/api/files/push" && request.method === "POST") {
      const body = await request.json();
      return this.pushFiles(body);
    }

    return new Response("not found", { status: 404 });
  }

  // --- WebSocket Hibernation handlers ----------------------------------------
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    try {
      const msg = JSON.parse(message as string);
      if (msg.type === "heartbeat") {
        this.upsertDevice(msg.deviceId, "online");
        return;
      }
      if (msg.type === "result" && msg.requestId) {
        // Resolve pending request — implementation continues in mcp-tools/runTool.
        await this.state.storage.put(`pending:${msg.requestId}`, msg);
      }
    } catch {
      /* malformed frame — ignore */
    }
  }

  async webSocketClose(ws: WebSocket) {
    for (const [id, sock] of this.sockets) {
      if (sock === ws) {
        this.sockets.delete(id);
        this.upsertDevice(id, "offline");
      }
    }
  }

  // --- MCP -------------------------------------------------------------------
  private async handleMcp(msg: any): Promise<Response> {
    if (!msg || msg.jsonrpc !== "2.0") {
      return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }, { status: 400 });
    }
    const { id, method, params } = msg;
    if (method === "tools/list") {
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) },
      });
    }
    if (method === "tools/call") {
      const result = await runTool(this, params?.name, params?.arguments || {});
      return Response.json({ jsonrpc: "2.0", id, result });
    }
    return Response.json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  }

  // --- Device registry ---------------------------------------------------------
  private upsertDevice(id: string, status: string) {
    this.state.storage.sql.exec(
      `INSERT INTO devices (id, status, lastSeen) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, lastSeen = excluded.lastSeen`,
      id, status, new Date().toISOString()
    );
  }

  listDevices() {
    const rows = this.state.storage.sql
      .exec(`SELECT id, name, status, lastSeen FROM devices ORDER BY lastSeen DESC`)
      .toArray();
    return Response.json({ ok: true, message: `${rows.length} device(s).`, devices: rows });
  }

  // --- Commands / files ---------------------------------------------------------
  private async sendToAgent(deviceId: string, payload: any): Promise<any> {
    const ws = this.sockets.get(deviceId);
    if (!ws) return { ok: false, message: `Device ${deviceId} is offline.` };
    const requestId = crypto.randomUUID();
    ws.send(JSON.stringify({ requestId, ...payload }));
    // Await matching result frame (with timeout) — see webSocketMessage.
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const stored = await this.state.storage.get(`pending:${requestId}`);
      if (stored) {
        await this.state.storage.delete(`pending:${requestId}`);
        return stored;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return { ok: false, message: `Timed out waiting for device ${deviceId}.` };
  }

  async runCommand(body: any) {
    const result = await this.sendToAgent(body.deviceId, {
      type: "command",
      command: body.command,
    });
    this.log(body.deviceId, "command", body.command, result.ok, result.message, result.output);
    return Response.json(result);
  }

  async pushFiles(body: any) {
    const results = [];
    for (const file of body.files) {
      const result = await this.sendToAgent(body.deviceId, {
        type: "file.push",
        remotePath: body.remotePath || file.name,
        name: file.name,
        data: file.data, // base64 chunk
      });
      this.log(body.deviceId, "file", file.name, result.ok, result.message);
      results.push({ name: file.name, ...result });
    }
    const failed = results.filter((r) => !r.ok);
    return Response.json({
      ok: failed.length === 0,
      message: failed.length === 0
        ? `All ${results.length} file(s) transferred.`
        : `${failed.length}/${results.length} file(s) failed. First error: ${failed[0].message}`,
      results,
    });
  }

  private log(deviceId: string, kind: string, command: string | null, ok: boolean, message: string, output?: string) {
    this.state.storage.sql.exec(
      `INSERT INTO logs (time, deviceId, kind, command, ok, message, output)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      new Date().toISOString(), deviceId, kind, command, ok ? 1 : 0, message, output ?? null
    );
  }
}
