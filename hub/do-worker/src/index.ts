/**
 * AxonDesk Companion Durable Object Worker (`axondesk-hub-do`)
 *
 * Exports `AxonHubDO` (WebSocket Hibernation API + Multi-User SQLite)
 * bound as `HUB_DO` by Cloudflare Pages Functions.
 *
 * Tables: users, sessions, devices, command_logs, system_settings
 * Contract: project/ARCHITECTURE.md
 */

export interface Env {
  HUB_DO: DurableObjectNamespace;
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: "user" | "admin";
  status: "active" | "suspended";
  max_devices: number;
  created_at: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  status: "active" | "suspended";
  active: boolean;
  max_devices: number;
  created_at: string;
  device_count?: number;
}

export interface SessionRow {
  token_hash: string;
  user_id: string;
  role: "user" | "admin";
  expires_at: string;
  created_at: string;
}

export interface DeviceRow {
  id: string;
  user_id: string;
  name: string | null;
  token_hash: string;
  status: string;
  os_info: string | null;
  cpu_percent: number | null;
  ram_percent: number | null;
  ram_used_mb: number | null;
  ram_total_mb: number | null;
  last_seen: string | null;
  paused: number;
  created_at: string;
}

export interface PublicDevice {
  id: string;
  user_id: string;
  owner_email?: string;
  name: string | null;
  hostname: string;
  status: string;
  os: string | null;
  os_info: string | null;
  cpu_percent: number | null;
  ram_percent: number | null;
  ram_used_mb: number | null;
  ram_total_mb: number | null;
  lastSeen: string | null;
  last_seen: string | null;
  paused: boolean;
  created_at: string;
}

export interface CommandLogRow {
  id: number;
  user_id: string;
  device_id: string;
  tool_name: string;
  summary: string | null;
  status: string;
  duration_ms: number | null;
  error_message: string | null;
  created_at: string;
}

interface WsAttachment {
  deviceId: string;
  userId: string;
  authenticated: boolean;
}

interface PendingResult {
  ok: boolean;
  message: string;
  result?: unknown;
  error?: string | null;
  output?: string;
}

const CHUNK_CHAR_SIZE = 256 * 1024;
const HEARTBEAT_STALE_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 30_000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(hex.length / 2);
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function randomHex(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERS, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return `pbkdf2$${PBKDF2_ITERS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 10_000) return false;

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return timingSafeEqualHex(bytesToHex(new Uint8Array(bits)), expectedHex);
}

function toPublicUser(row: UserRow, deviceCount?: number): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    active: row.status === "active",
    max_devices: row.max_devices,
    created_at: row.created_at,
    ...(deviceCount !== undefined ? { device_count: deviceCount } : {}),
  };
}

function toPublicDevice(
  row: DeviceRow,
  hasLiveSocket: boolean,
  ownerEmail?: string
): PublicDevice {
  let effectiveStatus = row.status;
  if (row.paused === 1) {
    effectiveStatus = "paused";
  } else if (!hasLiveSocket) {
    effectiveStatus = "offline";
  } else if (row.last_seen) {
    const ageMs = Date.now() - Date.parse(row.last_seen);
    if (!Number.isNaN(ageMs) && ageMs > HEARTBEAT_STALE_MS) {
      effectiveStatus = "offline";
    }
  }

  return {
    id: row.id,
    user_id: row.user_id,
    ...(ownerEmail ? { owner_email: ownerEmail } : {}),
    name: row.name || row.id,
    hostname: row.name || row.id,
    status: effectiveStatus,
    os: row.os_info,
    os_info: row.os_info,
    cpu_percent: row.cpu_percent,
    ram_percent: row.ram_percent,
    ram_used_mb: row.ram_used_mb,
    ram_total_mb: row.ram_total_mb,
    lastSeen: row.last_seen,
    last_seen: row.last_seen,
    paused: row.paused === 1,
    created_at: row.created_at,
  };
}

export class AxonHubDO {
  private ctx: DurableObjectState;
  private env: Env;
  private pending = new Map<string, (res: PendingResult) => void>();

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;

    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id            TEXT PRIMARY KEY,
          name          TEXT NOT NULL,
          email         TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          role          TEXT NOT NULL DEFAULT 'user',
          status        TEXT NOT NULL DEFAULT 'active',
          max_devices   INTEGER NOT NULL DEFAULT 5,
          created_at    TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL,
          role       TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS devices (
          id           TEXT PRIMARY KEY,
          user_id      TEXT NOT NULL DEFAULT 'system',
          name         TEXT,
          token_hash   TEXT NOT NULL,
          status       TEXT NOT NULL DEFAULT 'offline',
          os_info      TEXT,
          cpu_percent  REAL,
          ram_percent  REAL,
          ram_used_mb  REAL,
          ram_total_mb REAL,
          last_seen    TEXT,
          paused       INTEGER NOT NULL DEFAULT 0,
          created_at   TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS command_logs (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id       TEXT NOT NULL DEFAULT 'system',
          device_id     TEXT NOT NULL,
          tool_name     TEXT NOT NULL,
          summary       TEXT,
          status        TEXT NOT NULL,
          duration_ms   INTEGER,
          error_message TEXT,
          created_at    TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS system_settings (
          key   TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      `);

      // Safe column upgrades if migrating from an earlier table version
      for (const alter of [
        `ALTER TABLE devices ADD COLUMN user_id TEXT NOT NULL DEFAULT 'system'`,
        `ALTER TABLE command_logs ADD COLUMN user_id TEXT NOT NULL DEFAULT 'system'`,
      ]) {
        try {
          this.ctx.storage.sql.exec(alter);
        } catch {
          /* column already exists */
        }
      }

      const defaults: Array<[string, string]> = [
        ["setup_completed", "false"],
        ["registration_enabled", "true"],
        ["default_max_ram", "85"],
        ["default_max_cpu", "90"],
        ["default_timeout_sec", "15"],
      ];
      for (const [k, v] of defaults) {
        this.ctx.storage.sql.exec(
          `INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)`,
          k,
          v
        );
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // --- Public Health / Capabilities Status ---
      if (path === "/internal/public/status" && request.method === "GET") {
        return this.handlePublicStatus();
      }

      // --- Agent WebSocket Upgrade ---
      if (path === "/ws") {
        return await this.handleWsUpgrade(request, url);
      }

      // --- MCP Verification ---
      if (path === "/internal/verify-mcp" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as {
          deviceId?: string;
          token?: string;
        };
        const check = await this.verifyMcpAccess(body.deviceId || "", body.token || "");
        return Response.json(check, { status: check.ok ? 200 : check.status || 401 });
      }

      // --- Auth & Initial Setup Routes ---
      if (path === "/internal/auth/setup-status" && request.method === "GET") {
        return this.handleSetupStatus();
      }
      if (path === "/internal/auth/setup" && request.method === "POST") {
        return await this.handleCompleteInitialSetup(await request.json().catch(() => ({})));
      }
      if (path === "/internal/auth/register" && request.method === "POST") {
        return await this.handleAuthRegister(await request.json().catch(() => ({})));
      }
      if (path === "/internal/auth/login" && request.method === "POST") {
        return await this.handleAuthLogin(await request.json().catch(() => ({})));
      }
      if (path === "/internal/auth/admin/login" && request.method === "POST") {
        return await this.handleAdminLogin(await request.json().catch(() => ({})));
      }
      if (path === "/internal/auth/admin/session" && request.method === "POST") {
        return await this.handleAdminKeySession();
      }
      if (path === "/internal/auth/verify" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as { token?: string };
        return await this.handleAuthVerify(body.token || "");
      }
      if (path === "/internal/auth/logout" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as { token?: string };
        return await this.handleAuthLogout(body.token || "");
      }
      if (path === "/internal/auth/profile" && request.method === "POST") {
        return await this.handleUpdateProfile(await request.json().catch(() => ({})));
      }

      // --- User-Scoped Device / File / Log / Tool Routes ---
      if (path === "/internal/users/devices" && request.method === "GET") {
        const userId = url.searchParams.get("userId") || "";
        return this.handleUserListDevices(userId);
      }
      if (path === "/internal/users/devices" && request.method === "POST") {
        return await this.handleUserRegisterDevice(await request.json().catch(() => ({})));
      }

      const userDeviceMatch = path.match(/^\/internal\/users\/devices\/([^/]+)$/);
      if (userDeviceMatch) {
        const deviceId = decodeURIComponent(userDeviceMatch[1]);
        const userId = url.searchParams.get("userId") || "";
        if (request.method === "GET") return this.handleUserGetDevice(userId, deviceId);
        if (request.method === "DELETE") return this.handleUserDeleteDevice(userId, deviceId);
      }

      const userRotateMatch = path.match(/^\/internal\/users\/devices\/([^/]+)\/rotate-token$/);
      if (userRotateMatch && request.method === "POST") {
        const deviceId = decodeURIComponent(userRotateMatch[1]);
        const body = (await request.json().catch(() => ({}))) as { userId?: string };
        return await this.handleUserRotateToken(body.userId || "", deviceId);
      }

      const userPauseMatch = path.match(/^\/internal\/users\/devices\/([^/]+)\/pause$/);
      if (userPauseMatch && request.method === "POST") {
        const deviceId = decodeURIComponent(userPauseMatch[1]);
        const body = (await request.json().catch(() => ({}))) as {
          userId?: string;
          paused?: boolean;
        };
        return this.handleUserTogglePause(body.userId || "", deviceId, body.paused);
      }

      if (path === "/internal/users/logs" && request.method === "GET") {
        const userId = url.searchParams.get("userId") || "";
        const deviceId = url.searchParams.get("deviceId") || "";
        const limit = this.parseLimit(url.searchParams.get("limit"));
        return this.handleUserListLogs(userId, deviceId, limit);
      }

      if (path === "/internal/users/tool" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as {
          userId?: string;
          deviceId?: string;
          tool?: string;
          args?: Record<string, unknown>;
          skipOwnershipCheck?: boolean;
        };
        return await this.handleToolCall(
          body.userId || "",
          body.deviceId || "",
          body.tool || "",
          body.args || {},
          Boolean(body.skipOwnershipCheck)
        );
      }

      if (path === "/internal/users/files" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as {
          userId?: string;
          deviceId?: string;
          remotePath?: string;
          files?: Array<{ name: string; data: string }>;
        };
        return await this.handlePushFiles(body);
      }

      // --- Admin Routes ---
      if (path === "/internal/admin/stats" && request.method === "GET") {
        return this.handleAdminStats();
      }
      if (path === "/internal/admin/users" && request.method === "GET") {
        return this.handleAdminListUsers();
      }
      const adminUserMatch = path.match(/^\/internal\/admin\/users\/([^/]+)$/);
      if (adminUserMatch && request.method === "PATCH") {
        const targetId = decodeURIComponent(adminUserMatch[1]);
        return this.handleAdminUpdateUser(targetId, await request.json().catch(() => ({})));
      }
      if (path === "/internal/admin/devices" && request.method === "GET") {
        return this.handleAdminListDevices();
      }
      const adminKillMatch = path.match(/^\/internal\/admin\/devices\/([^/]+)\/kill$/);
      if (adminKillMatch && request.method === "POST") {
        const deviceId = decodeURIComponent(adminKillMatch[1]);
        const body = (await request.json().catch(() => ({}))) as { paused?: boolean };
        return this.handleAdminKillDevice(deviceId, body.paused);
      }
      if (path === "/internal/admin/logs" && request.method === "GET") {
        const limit = this.parseLimit(url.searchParams.get("limit"));
        return this.handleAdminListLogs(limit);
      }
      if (path === "/internal/admin/settings" && request.method === "GET") {
        return Response.json({ ok: true, settings: this.readSettings() });
      }
      if (path === "/internal/admin/settings" && request.method === "PUT") {
        return this.handleAdminUpdateSettings(await request.json().catch(() => ({})));
      }

      return Response.json({ ok: false, message: `Unknown DO route: ${path}` }, { status: 404 });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return Response.json({ ok: false, message }, { status: 500 });
    }
  }

  // ---------------------------------------------------------------------------
  // WebSocket Hibernation Handlers
  // ---------------------------------------------------------------------------

  private async handleWsUpgrade(request: Request, url: URL): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return Response.json(
        { ok: false, message: "Expected Upgrade: websocket header." },
        { status: 426 }
      );
    }

    const deviceId = (url.searchParams.get("device_id") || url.searchParams.get("deviceId") || "").trim();
    const token = (url.searchParams.get("token") || "").trim();

    if (!deviceId) {
      return Response.json(
        { ok: false, message: "Missing device_id query parameter." },
        { status: 400 }
      );
    }

    let authenticated = false;
    let userId = "";
    if (token) {
      const check = await this.verifyDeviceCredentials(deviceId, token);
      if (!check.ok) {
        return Response.json({ ok: false, message: check.message }, { status: check.status || 401 });
      }
      authenticated = true;
      userId = check.userId!;
    }

    for (const existing of this.getDeviceSockets(deviceId)) {
      try {
        existing.close(1000, "Superseded by new connection");
      } catch {
        /* ignore */
      }
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server, [deviceId]);
    const cws = server as unknown as CloudflareWebSocket;
    cws.serializeAttachment?.({ deviceId, userId, authenticated } satisfies WsAttachment);

    if (authenticated) {
      const now = new Date().toISOString();
      const row = this.findDevice(deviceId);
      const nextStatus = row?.paused === 1 ? "paused" : "online";
      this.ctx.storage.sql.exec(
        `UPDATE devices SET status = ?, last_seen = ? WHERE id = ?`,
        nextStatus,
        now,
        deviceId
      );
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const cws = ws as unknown as CloudflareWebSocket;
    const attachment = (cws.deserializeAttachment?.() as WsAttachment | undefined) ?? {
      deviceId: "",
      userId: "",
      authenticated: false,
    };

    const type = String(msg.type || "");

    if (type === "auth") {
      const deviceId = String(msg.device_id || msg.deviceId || attachment.deviceId || "").trim();
      const token = String(msg.token || "").trim();
      const check = await this.verifyDeviceCredentials(deviceId, token);
      if (!check.ok) {
        try {
          ws.send(JSON.stringify({ type: "auth_failed", message: check.message }));
          ws.close(1008, check.message);
        } catch {
          /* ignore */
        }
        return;
      }

      cws.serializeAttachment?.({
        deviceId,
        userId: check.userId!,
        authenticated: true,
      } satisfies WsAttachment);

      const now = new Date().toISOString();
      const name = typeof msg.name === "string" && msg.name.trim() ? msg.name.trim() : null;
      const osInfo = typeof msg.os_info === "string" && msg.os_info.trim() ? msg.os_info.trim() : null;
      const row = this.findDevice(deviceId);
      const nextStatus = row?.paused === 1 ? "paused" : "online";

      this.ctx.storage.sql.exec(
        `UPDATE devices
         SET status = ?,
             name = COALESCE(?, name),
             os_info = COALESCE(?, os_info),
             last_seen = ?
         WHERE id = ?`,
        nextStatus,
        name,
        osInfo,
        now,
        deviceId
      );

      ws.send(JSON.stringify({ type: "auth_ok", device_id: deviceId }));
      return;
    }

    if (!attachment.authenticated || !attachment.deviceId) {
      try {
        ws.send(JSON.stringify({ type: "auth_failed", message: "Unauthenticated socket." }));
        ws.close(1008, "Unauthenticated");
      } catch {
        /* ignore */
      }
      return;
    }

    const deviceId = attachment.deviceId;

    if (type === "heartbeat") {
      const now = new Date().toISOString();
      const row = this.findDevice(deviceId);
      const rawState = String(msg.agent_state || msg.state || "online").toLowerCase();
      const normalizedState =
        row?.paused === 1
          ? "paused"
          : rawState === "degraded"
            ? "degraded"
            : "online";

      const cpu = typeof msg.cpu_percent === "number" ? msg.cpu_percent : null;
      const ram =
        typeof msg.ram_percent === "number"
          ? msg.ram_percent
          : typeof msg.mem_percent === "number"
            ? msg.mem_percent
            : null;
      const ramUsed = typeof msg.ram_used_mb === "number" ? msg.ram_used_mb : null;
      const ramTotal = typeof msg.ram_total_mb === "number" ? msg.ram_total_mb : null;

      this.ctx.storage.sql.exec(
        `UPDATE devices
         SET status = ?,
             cpu_percent = COALESCE(?, cpu_percent),
             ram_percent = COALESCE(?, ram_percent),
             ram_used_mb = COALESCE(?, ram_used_mb),
             ram_total_mb = COALESCE(?, ram_total_mb),
             last_seen = ?
         WHERE id = ?`,
        normalizedState,
        cpu,
        ram,
        ramUsed,
        ramTotal,
        now,
        deviceId
      );
      return;
    }

    if (type === "tool_response" || type === "result" || type === "file_chunk_ack") {
      const requestId = String(msg.request_id || msg.requestId || msg.transfer_id || "");
      if (!requestId) return;

      const ok = Boolean(msg.ok);
      const errText =
        typeof msg.error === "string" && msg.error
          ? msg.error
          : typeof msg.message === "string" && msg.message
            ? msg.message
            : ok
              ? "Completed."
              : "Tool execution failed.";

      const resolved: PendingResult = {
        ok,
        message: ok
          ? typeof msg.message === "string" && msg.message
            ? msg.message
            : "Completed."
          : errText,
        result: msg.result ?? (msg.output !== undefined ? { output: msg.output } : undefined),
        error: ok ? null : errText,
        output: typeof msg.output === "string" ? msg.output : undefined,
      };

      const resolver = this.pending.get(requestId);
      if (resolver) {
        this.pending.delete(requestId);
        resolver(resolved);
      } else {
        await this.ctx.storage.put(`pending:${requestId}`, resolved);
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const cws = ws as unknown as CloudflareWebSocket;
    const attachment = cws.deserializeAttachment?.() as WsAttachment | undefined;
    const deviceId = attachment?.deviceId;
    if (!deviceId) return;

    const remaining = this.getDeviceSockets(deviceId).filter((s) => s !== ws);
    if (remaining.length === 0) {
      const row = this.findDevice(deviceId);
      if (row && row.paused !== 1) {
        this.ctx.storage.sql.exec(`UPDATE devices SET status = 'offline' WHERE id = ?`, deviceId);
      }
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  // ---------------------------------------------------------------------------
  // Internal Helpers
  // ---------------------------------------------------------------------------

  private parseLimit(raw: string | null): number {
    const num = Number(raw || "100");
    return Number.isFinite(num) ? Math.min(Math.max(num, 1), 500) : 100;
  }

  private getDeviceSockets(deviceId: string): WebSocket[] {
    return this.ctx.getWebSockets(deviceId);
  }

  private findDevice(deviceId: string): DeviceRow | null {
    const rows = this.ctx.storage.sql
      .exec<DeviceRow>(`SELECT * FROM devices WHERE id = ? LIMIT 1`, deviceId)
      .toArray();
    return rows[0] ?? null;
  }

  private findUserById(userId: string): UserRow | null {
    const rows = this.ctx.storage.sql
      .exec<UserRow>(`SELECT * FROM users WHERE id = ? LIMIT 1`, userId)
      .toArray();
    return rows[0] ?? null;
  }

  private findUserByEmail(email: string): UserRow | null {
    const rows = this.ctx.storage.sql
      .exec<UserRow>(`SELECT * FROM users WHERE email = ? LIMIT 1`, email.trim().toLowerCase())
      .toArray();
    return rows[0] ?? null;
  }

  private readSettings(): Record<string, string> {
    const rows = this.ctx.storage.sql
      .exec<{ key: string; value: string }>(`SELECT key, value FROM system_settings`)
      .toArray();
    const out: Record<string, string> = {};
    for (const r of rows) out[r.key] = r.value;
    return out;
  }

  private async issueSession(userId: string, role: "user" | "admin"): Promise<string> {
    const token = randomHex(32);
    const tokenHash = await sha256Hex(token);
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);

    this.ctx.storage.sql.exec(
      `INSERT INTO sessions (token_hash, user_id, role, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      tokenHash,
      userId,
      role,
      expires.toISOString(),
      now.toISOString()
    );

    return token;
  }

  private async verifyDeviceCredentials(
    deviceId: string,
    token: string
  ): Promise<{ ok: boolean; status?: number; message: string; userId?: string; paused?: boolean }> {
    if (!deviceId || !token) {
      return { ok: false, status: 401, message: "Device ID and device token are required." };
    }
    const row = this.findDevice(deviceId);
    if (!row) {
      return { ok: false, status: 401, message: `Unknown device '${deviceId}'.` };
    }
    const candidateHash = await sha256Hex(token);
    if (!timingSafeEqualHex(candidateHash, row.token_hash)) {
      return { ok: false, status: 401, message: `Invalid token for device '${deviceId}'.` };
    }
    const owner = this.findUserById(row.user_id);
    if (owner && owner.status !== "active") {
      return { ok: false, status: 403, message: "Device owner account is suspended." };
    }
    return {
      ok: true,
      message: "Token valid.",
      userId: row.user_id,
      paused: row.paused === 1,
    };
  }

  private async verifyMcpAccess(deviceId: string, token: string) {
    const check = await this.verifyDeviceCredentials(deviceId, token);
    if (!check.ok) return check;
    if (check.paused) {
      return { ok: false, status: 423, message: `Device '${deviceId}' is paused.` };
    }
    return check;
  }

  private writeLog(
    userId: string,
    deviceId: string,
    toolName: string,
    summary: string,
    status: "ok" | "error" | "timeout" | "rejected",
    durationMs: number,
    errorMessage: string | null
  ): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO command_logs (user_id, device_id, tool_name, summary, status, duration_ms, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      deviceId,
      toolName,
      summary,
      status,
      durationMs,
      errorMessage,
      new Date().toISOString()
    );
  }

  private async dispatchToAgent(
    deviceId: string,
    requestId: string,
    frame: Record<string, unknown>,
    timeoutMs: number
  ): Promise<PendingResult & { timedOut?: boolean }> {
    const sockets = this.getDeviceSockets(deviceId);
    const ws = sockets[sockets.length - 1];
    if (!ws) {
      return { ok: false, message: `Device '${deviceId}' is offline.` };
    }

    const boundedTimeout = Math.min(Math.max(timeoutMs, 1000), MAX_TIMEOUT_MS);

    return await new Promise<PendingResult & { timedOut?: boolean }>((resolve) => {
      let settled = false;
      const finish = (res: PendingResult & { timedOut?: boolean }) => {
        if (settled) return;
        settled = true;
        this.pending.delete(requestId);
        clearTimeout(timer);
        clearInterval(poll);
        resolve(res);
      };

      this.pending.set(requestId, finish);

      const timer = setTimeout(() => {
        finish({
          ok: false,
          timedOut: true,
          message: `Timed out waiting for device '${deviceId}' after ${Math.round(boundedTimeout / 1000)}s.`,
        });
      }, boundedTimeout);

      const poll = setInterval(async () => {
        const stored = await this.ctx.storage.get<PendingResult>(`pending:${requestId}`);
        if (stored) {
          await this.ctx.storage.delete(`pending:${requestId}`);
          finish(stored);
        }
      }, 250);

      try {
        ws.send(JSON.stringify(frame));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        finish({ ok: false, message: `WebSocket send failed: ${msg}` });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Public & Auth Handlers
  // ---------------------------------------------------------------------------

  private handlePublicStatus(): Response {
    const settings = this.readSettings();
    const deviceRows = this.ctx.storage.sql
      .exec<{ id: string }>(`SELECT id FROM devices`)
      .toArray();
    let activeAgents = 0;
    for (const d of deviceRows) {
      if (this.getDeviceSockets(d.id).length > 0) activeAgents += 1;
    }
    return Response.json({
      ok: true,
      service: "online",
      active_agents: activeAgents,
      total_devices: deviceRows.length,
      registration_enabled: settings.registration_enabled !== "false",
    });
  }

  private getSetupState(): { setupCompleted: string; adminCount: number; initialized: boolean } {
    const settings = this.readSettings();
    const setupCompleted = settings.setup_completed || "false";
    const adminCount =
      this.ctx.storage.sql
        .exec<{ count: number }>(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`)
        .toArray()[0]?.count ?? 0;
    return {
      setupCompleted,
      adminCount,
      initialized: setupCompleted === "true" || adminCount > 0,
    };
  }

  private handleSetupStatus(): Response {
    const { initialized } = this.getSetupState();
    return Response.json({ ok: true, initialized });
  }

  private async handleCompleteInitialSetup(body: {
    email?: string;
    password?: string;
  }): Promise<Response> {
    const preCheck = this.getSetupState();
    if (preCheck.initialized) {
      return Response.json(
        { ok: false, message: "Initial admin setup is already completed." },
        { status: 403 }
      );
    }

    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json(
        { ok: false, message: "Enter a valid email address." },
        { status: 400 }
      );
    }
    if (password.length < 8 || password.length > 128) {
      return Response.json(
        { ok: false, message: "Password must be at least 8 characters." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(password);
    const id = `usr_${randomHex(8)}`;
    const localPart = email.split("@")[0]?.trim() || "Administrator";
    const name = localPart.length >= 2 ? localPart.slice(0, 80) : "Administrator";
    const now = new Date().toISOString();

    let raceBlocked = false;
    this.ctx.storage.transactionSync(() => {
      const current = this.getSetupState();
      if (current.setupCompleted === "true" || current.adminCount > 0) {
        raceBlocked = true;
        return;
      }

      this.ctx.storage.sql.exec(
        `INSERT INTO users (id, name, email, password_hash, role, status, max_devices, created_at)
         VALUES (?, ?, ?, ?, 'admin', 'active', 5, ?)`,
        id,
        name,
        email,
        passwordHash,
        now
      );

      this.ctx.storage.sql.exec(
        `INSERT INTO system_settings (key, value) VALUES ('setup_completed', 'true')
         ON CONFLICT(key) DO UPDATE SET value = 'true'`
      );
    });

    if (raceBlocked) {
      return Response.json(
        { ok: false, message: "Initial admin setup is already completed." },
        { status: 403 }
      );
    }

    const created = this.findUserById(id)!;
    const sessionToken = await this.issueSession(id, "admin");
    return Response.json(
      {
        ok: true,
        message: "Admin account created. System is now live.",
        user: toPublicUser(created, 0),
        sessionToken,
        token: sessionToken,
      },
      { status: 201 }
    );
  }

  private async handleAuthRegister(body: {
    name?: string;
    email?: string;
    password?: string;
  }): Promise<Response> {
    if (!this.getSetupState().initialized) {
      return Response.json(
        { ok: false, message: "Initial admin setup must be completed first." },
        { status: 403 }
      );
    }

    const settings = this.readSettings();
    if (settings.registration_enabled === "false") {
      return Response.json(
        { ok: false, message: "Registration is currently disabled by administrator." },
        { status: 403 }
      );
    }

    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (name.length < 2 || name.length > 80) {
      return Response.json(
        { ok: false, message: "Name must be between 2 and 80 characters." },
        { status: 400 }
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json(
        { ok: false, message: "Enter a valid email address." },
        { status: 400 }
      );
    }
    if (password.length < 8 || password.length > 128) {
      return Response.json(
        { ok: false, message: "Password must be 8–128 characters." },
        { status: 400 }
      );
    }

    if (this.findUserByEmail(email)) {
      return Response.json(
        { ok: false, message: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const id = `usr_${randomHex(8)}`;
    const role: "user" | "admin" = "user";
    const passwordHash = await hashPassword(password);
    const now = new Date().toISOString();

    this.ctx.storage.sql.exec(
      `INSERT INTO users (id, name, email, password_hash, role, status, max_devices, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', 5, ?)`,
      id,
      name,
      email,
      passwordHash,
      role,
      now
    );

    const created = this.findUserById(id)!;
    const token = await this.issueSession(id, role);
    return Response.json(
      {
        ok: true,
        message: `Account created for ${email}.`,
        user: toPublicUser(created, 0),
        token,
      },
      { status: 201 }
    );
  }

  private async handleAuthLogin(body: {
    email?: string;
    password?: string;
  }): Promise<Response> {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) {
      return Response.json(
        { ok: false, message: "Email and password are required." },
        { status: 400 }
      );
    }

    const user = this.findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return Response.json(
        { ok: false, message: "Invalid email or password." },
        { status: 401 }
      );
    }
    if (user.status !== "active") {
      return Response.json(
        { ok: false, message: "Account is suspended by administrator." },
        { status: 403 }
      );
    }

    const token = await this.issueSession(user.id, user.role);
    return Response.json({
      ok: true,
      message: `Signed in as ${user.email}.`,
      user: toPublicUser(user),
      token,
    });
  }

  private async handleAdminLogin(body: {
    email?: string;
    password?: string;
  }): Promise<Response> {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) {
      return Response.json(
        { ok: false, message: "Admin email and password are required." },
        { status: 400 }
      );
    }

    const user = this.findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return Response.json(
        { ok: false, message: "Invalid administrator credentials." },
        { status: 401 }
      );
    }
    if (user.role !== "admin") {
      return Response.json(
        { ok: false, message: "Administrator privileges required." },
        { status: 403 }
      );
    }
    if (user.status !== "active") {
      return Response.json(
        { ok: false, message: "Administrator account is suspended." },
        { status: 403 }
      );
    }

    const token = await this.issueSession(user.id, "admin");
    return Response.json({
      ok: true,
      message: `Admin session active for ${user.email}.`,
      user: toPublicUser(user),
      token,
    });
  }

  private async handleAdminKeySession(): Promise<Response> {
    const token = await this.issueSession("admin-key", "admin");
    const adminUser: PublicUser = {
      id: "admin-key",
      name: "System Administrator",
      email: "admin@system.local",
      role: "admin",
      status: "active",
      active: true,
      max_devices: 100,
      created_at: new Date().toISOString(),
    };
    return Response.json({
      ok: true,
      message: "Administrator key verified.",
      user: adminUser,
      token,
    });
  }

  private async handleAuthVerify(token: string): Promise<Response> {
    if (!token) {
      return Response.json({ ok: false, message: "Authentication required." }, { status: 401 });
    }
    const tokenHash = await sha256Hex(token);
    const sessions = this.ctx.storage.sql
      .exec<SessionRow>(`SELECT * FROM sessions WHERE token_hash = ? LIMIT 1`, tokenHash)
      .toArray();
    const session = sessions[0];
    if (!session) {
      return Response.json({ ok: false, message: "Invalid or expired session." }, { status: 401 });
    }
    if (Date.parse(session.expires_at) < Date.now()) {
      this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE token_hash = ?`, tokenHash);
      return Response.json({ ok: false, message: "Session expired." }, { status: 401 });
    }

    if (session.user_id === "admin-key" && session.role === "admin") {
      return Response.json({
        ok: true,
        user: {
          id: "admin-key",
          name: "System Administrator",
          email: "admin@system.local",
          role: "admin",
          status: "active",
          active: true,
          max_devices: 100,
          created_at: session.created_at,
        },
      });
    }

    const user = this.findUserById(session.user_id);
    if (!user || user.status !== "active") {
      return Response.json(
        { ok: false, message: "Account unavailable or suspended." },
        { status: 403 }
      );
    }

    return Response.json({ ok: true, user: toPublicUser(user) });
  }

  private async handleAuthLogout(token: string): Promise<Response> {
    if (token) {
      const tokenHash = await sha256Hex(token);
      this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE token_hash = ?`, tokenHash);
    }
    return Response.json({ ok: true, message: "Signed out." });
  }

  private async handleUpdateProfile(body: {
    userId?: string;
    name?: string;
    currentPassword?: string;
    newPassword?: string;
  }): Promise<Response> {
    const userId = String(body.userId || "");
    if (!userId || userId === "admin-key") {
      return Response.json(
        { ok: false, message: "Profile updates require a user account." },
        { status: 400 }
      );
    }
    const user = this.findUserById(userId);
    if (!user) {
      return Response.json({ ok: false, message: "User not found." }, { status: 404 });
    }

    if (typeof body.name === "string" && body.name.trim()) {
      const cleanName = body.name.trim();
      if (cleanName.length < 2 || cleanName.length > 80) {
        return Response.json(
          { ok: false, message: "Name must be between 2 and 80 characters." },
          { status: 400 }
        );
      }
      this.ctx.storage.sql.exec(`UPDATE users SET name = ? WHERE id = ?`, cleanName, userId);
    }

    if (body.newPassword) {
      if (!body.currentPassword || !(await verifyPassword(body.currentPassword, user.password_hash))) {
        return Response.json(
          { ok: false, message: "Current password is incorrect." },
          { status: 401 }
        );
      }
      if (body.newPassword.length < 8 || body.newPassword.length > 128) {
        return Response.json(
          { ok: false, message: "New password must be 8–128 characters." },
          { status: 400 }
        );
      }
      const nextHash = await hashPassword(body.newPassword);
      this.ctx.storage.sql.exec(`UPDATE users SET password_hash = ? WHERE id = ?`, nextHash, userId);
    }

    const updated = this.findUserById(userId)!;
    return Response.json({
      ok: true,
      message: "Profile updated.",
      user: toPublicUser(updated),
    });
  }

  // ---------------------------------------------------------------------------
  // User-Scoped Device / Log / Tool / File Handlers
  // ---------------------------------------------------------------------------

  private handleUserListDevices(userId: string): Response {
    const rows = this.ctx.storage.sql
      .exec<DeviceRow>(
        `SELECT * FROM devices WHERE user_id = ? ORDER BY COALESCE(last_seen, created_at) DESC`,
        userId
      )
      .toArray();
    const devices = rows.map((row) =>
      toPublicDevice(row, this.getDeviceSockets(row.id).length > 0)
    );
    return Response.json({
      ok: true,
      message: `${devices.length} device(s) loaded.`,
      devices,
    });
  }

  private async handleUserRegisterDevice(body: {
    userId?: string;
    id?: string;
    name?: string;
  }): Promise<Response> {
    const userId = String(body.userId || "").trim();
    const user = this.findUserById(userId);
    const maxDevices = user ? user.max_devices : 10;

    const existingCount =
      this.ctx.storage.sql
        .exec<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM devices WHERE user_id = ?`, userId)
        .toArray()[0]?.cnt ?? 0;

    if (existingCount >= maxDevices) {
      return Response.json(
        { ok: false, message: `Device quota exceeded (max ${maxDevices} devices).` },
        { status: 403 }
      );
    }

    const id = (body.id || `pc-${randomHex(4)}`).trim();
    if (!/^[a-zA-Z0-9._-]{2,64}$/.test(id)) {
      return Response.json(
        {
          ok: false,
          message: "Device ID must be 2–64 characters using letters, numbers, '.', '_' or '-'.",
        },
        { status: 400 }
      );
    }

    if (this.findDevice(id)) {
      return Response.json(
        { ok: false, message: `Device '${id}' already exists.` },
        { status: 409 }
      );
    }

    const token = `axd_${randomHex(24)}`;
    const tokenHash = await sha256Hex(token);
    const now = new Date().toISOString();
    const name = (body.name || id).trim();

    this.ctx.storage.sql.exec(
      `INSERT INTO devices (id, user_id, name, token_hash, status, paused, created_at)
       VALUES (?, ?, ?, ?, 'offline', 0, ?)`,
      id,
      userId,
      name,
      tokenHash,
      now
    );

    const created = this.findDevice(id)!;
    return Response.json(
      {
        ok: true,
        message: `Device '${id}' registered.`,
        device: toPublicDevice(created, false),
        token,
      },
      { status: 201 }
    );
  }

  private handleUserGetDevice(userId: string, deviceId: string): Response {
    const row = this.findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return Response.json(
        { ok: false, message: `Device '${deviceId}' not found.` },
        { status: 404 }
      );
    }
    return Response.json({
      ok: true,
      message: `Device '${deviceId}' loaded.`,
      device: toPublicDevice(row, this.getDeviceSockets(row.id).length > 0),
    });
  }

  private async handleUserRotateToken(userId: string, deviceId: string): Promise<Response> {
    const row = this.findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return Response.json(
        { ok: false, message: `Device '${deviceId}' not found.` },
        { status: 404 }
      );
    }

    const token = `axd_${randomHex(24)}`;
    const tokenHash = await sha256Hex(token);
    this.ctx.storage.sql.exec(
      `UPDATE devices SET token_hash = ? WHERE id = ? AND user_id = ?`,
      tokenHash,
      deviceId,
      userId
    );

    for (const ws of this.getDeviceSockets(deviceId)) {
      try {
        ws.close(4003, "Device token rotated");
      } catch {
        /* ignore */
      }
    }

    return Response.json({
      ok: true,
      message: `Rotated token for '${deviceId}'.`,
      deviceId,
      token,
    });
  }

  private handleUserTogglePause(
    userId: string,
    deviceId: string,
    paused?: boolean
  ): Response {
    const row = this.findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return Response.json(
        { ok: false, message: `Device '${deviceId}' not found.` },
        { status: 404 }
      );
    }

    const nextPaused = typeof paused === "boolean" ? paused : row.paused !== 1;
    const hasSocket = this.getDeviceSockets(deviceId).length > 0;
    const nextStatus = nextPaused ? "paused" : hasSocket ? "online" : "offline";

    this.ctx.storage.sql.exec(
      `UPDATE devices SET paused = ?, status = ? WHERE id = ? AND user_id = ?`,
      nextPaused ? 1 : 0,
      nextStatus,
      deviceId,
      userId
    );

    for (const ws of this.getDeviceSockets(deviceId)) {
      try {
        ws.send(JSON.stringify({ type: "control", action: nextPaused ? "pause" : "resume" }));
      } catch {
        /* ignore */
      }
    }

    const updated = this.findDevice(deviceId)!;
    return Response.json({
      ok: true,
      message: nextPaused
        ? `Device '${deviceId}' paused.`
        : `Device '${deviceId}' resumed.`,
      device: toPublicDevice(updated, hasSocket),
    });
  }

  private handleUserDeleteDevice(userId: string, deviceId: string): Response {
    const row = this.findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return Response.json(
        { ok: false, message: `Device '${deviceId}' not found.` },
        { status: 404 }
      );
    }

    for (const ws of this.getDeviceSockets(deviceId)) {
      try {
        ws.close(4001, "Device removed by owner");
      } catch {
        /* ignore */
      }
    }

    this.ctx.storage.sql.exec(`DELETE FROM devices WHERE id = ? AND user_id = ?`, deviceId, userId);
    return Response.json({ ok: true, message: `Device '${deviceId}' removed.` });
  }

  private handleUserListLogs(userId: string, deviceId: string, limit: number): Response {
    const rows = deviceId
      ? this.ctx.storage.sql
          .exec<CommandLogRow>(
            `SELECT * FROM command_logs WHERE user_id = ? AND device_id = ? ORDER BY id DESC LIMIT ?`,
            userId,
            deviceId,
            limit
          )
          .toArray()
      : this.ctx.storage.sql
          .exec<CommandLogRow>(
            `SELECT * FROM command_logs WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
            userId,
            limit
          )
          .toArray();

    return Response.json({
      ok: true,
      message: `${rows.length} log entry(ies) loaded.`,
      logs: rows.map((r) => ({
        id: r.id,
        time: r.created_at,
        created_at: r.created_at,
        deviceId: r.device_id,
        device_id: r.device_id,
        tool: r.tool_name,
        tool_name: r.tool_name,
        command: r.summary || r.tool_name,
        summary: r.summary,
        status: r.status,
        ok: r.status === "ok",
        duration_ms: r.duration_ms,
        message: r.error_message || (r.status === "ok" ? "Completed." : r.status),
        output: r.error_message || r.summary || "",
      })),
    });
  }

  private async handleToolCall(
    userId: string,
    deviceId: string,
    tool: string,
    args: Record<string, unknown>,
    skipOwnershipCheck = false
  ): Promise<Response> {
    const started = Date.now();
    if (!deviceId || !tool) {
      return Response.json(
        { ok: false, message: "deviceId and tool are required." },
        { status: 400 }
      );
    }

    const row = this.findDevice(deviceId);
    if (!row || (!skipOwnershipCheck && row.user_id !== userId)) {
      return Response.json(
        { ok: false, message: `Device '${deviceId}' not found.` },
        { status: 404 }
      );
    }

    const logUserId = row.user_id;
    const summary =
      tool === "execute_command"
        ? String(args.command || "")
        : `${tool} ${JSON.stringify(args)}`.slice(0, 180);

    if (row.paused === 1) {
      const msg = `Device '${deviceId}' is paused.`;
      this.writeLog(logUserId, deviceId, tool, summary, "rejected", Date.now() - started, msg);
      return Response.json({ ok: false, message: msg }, { status: 423 });
    }

    if (tool === "get_system_info" && this.getDeviceSockets(deviceId).length === 0) {
      return Response.json(
        {
          ok: row.last_seen !== null,
          message:
            row.last_seen !== null
              ? `Device '${deviceId}' is offline; returning last recorded telemetry.`
              : `Device '${deviceId}' is offline.`,
          data: {
            os_info: row.os_info,
            cpu_percent: row.cpu_percent,
            ram_percent: row.ram_percent,
            ram_used_mb: row.ram_used_mb,
            ram_total_mb: row.ram_total_mb,
            agent_state: "offline",
          },
        },
        { status: row.last_seen !== null ? 200 : 503 }
      );
    }

    const settings = this.readSettings();
    const defaultTimeoutSec = Number(settings.default_timeout_sec || "15");
    const requestedTimeout = Number(args.timeout_sec);
    const timeoutMs =
      Number.isFinite(requestedTimeout) && requestedTimeout > 0
        ? Math.min(requestedTimeout * 1000, MAX_TIMEOUT_MS)
        : Math.min(Math.max(defaultTimeoutSec * 1000, 1000), MAX_TIMEOUT_MS);

    const requestId = crypto.randomUUID();
    const res = await this.dispatchToAgent(
      deviceId,
      requestId,
      {
        type: "tool_request",
        request_id: requestId,
        tool,
        args,
      },
      timeoutMs || DEFAULT_TIMEOUT_MS
    );

    const logStatus: "ok" | "error" | "timeout" = res.ok
      ? "ok"
      : res.timedOut
        ? "timeout"
        : "error";

    this.writeLog(
      logUserId,
      deviceId,
      tool,
      summary,
      logStatus,
      Date.now() - started,
      res.ok ? null : res.message
    );

    const status = res.ok ? 200 : res.timedOut ? 504 : 502;
    return Response.json(
      {
        ok: res.ok,
        message: res.message,
        data: res.result ?? (res.output !== undefined ? { output: res.output } : undefined),
      },
      { status }
    );
  }

  private async handlePushFiles(body: {
    userId?: string;
    deviceId?: string;
    remotePath?: string;
    files?: Array<{ name: string; data: string }>;
  }): Promise<Response> {
    const userId = String(body.userId || "").trim();
    const deviceId = String(body.deviceId || "").trim();
    const files = Array.isArray(body.files) ? body.files : [];

    if (!deviceId || files.length === 0) {
      return Response.json(
        { ok: false, message: "deviceId and at least one file are required." },
        { status: 400 }
      );
    }

    const row = this.findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return Response.json(
        { ok: false, message: `Device '${deviceId}' not found.` },
        { status: 404 }
      );
    }

    if (row.paused === 1) {
      const msg = `Device '${deviceId}' is paused.`;
      this.writeLog(userId, deviceId, "file_chunk", `${files.length} file(s)`, "rejected", 0, msg);
      return Response.json({ ok: false, message: msg }, { status: 423 });
    }

    if (this.getDeviceSockets(deviceId).length === 0) {
      const msg = `Device '${deviceId}' is offline.`;
      this.writeLog(userId, deviceId, "file_chunk", `${files.length} file(s)`, "error", 0, msg);
      return Response.json({ ok: false, message: msg }, { status: 503 });
    }

    const results: Array<{ name: string; ok: boolean; message: string }> = [];

    for (const file of files) {
      const started = Date.now();
      const b64 = String(file.data || "");
      const totalChunks = Math.max(1, Math.ceil(b64.length / CHUNK_CHAR_SIZE));
      const transferId = crypto.randomUUID();
      let fileOk = true;
      let fileMsg = `Transferred ${file.name}.`;

      for (let seq = 0; seq < totalChunks; seq++) {
        const chunkData = b64.slice(seq * CHUNK_CHAR_SIZE, (seq + 1) * CHUNK_CHAR_SIZE);
        const ackId = `${transferId}:${seq}`;
        const res = await this.dispatchToAgent(
          deviceId,
          ackId,
          {
            type: "file_chunk",
            transfer_id: transferId,
            request_id: ackId,
            seq,
            total: totalChunks,
            name: file.name,
            remote_path: body.remotePath || file.name,
            op: "push",
            data: chunkData,
          },
          DEFAULT_TIMEOUT_MS
        );

        if (!res.ok) {
          fileOk = false;
          fileMsg = res.message;
          break;
        }
        if (seq === totalChunks - 1 && res.message) {
          fileMsg = res.message;
        }
      }

      this.writeLog(
        userId,
        deviceId,
        "file_chunk",
        `${file.name} -> ${body.remotePath || file.name}`,
        fileOk ? "ok" : "error",
        Date.now() - started,
        fileOk ? null : fileMsg
      );
      results.push({ name: file.name, ok: fileOk, message: fileMsg });
    }

    const failed = results.filter((r) => !r.ok);
    return Response.json(
      {
        ok: failed.length === 0,
        message:
          failed.length === 0
            ? `All ${results.length} file(s) transferred.`
            : `${failed.length}/${results.length} file(s) failed: ${failed[0].message}`,
        results,
      },
      { status: failed.length === 0 ? 200 : 502 }
    );
  }

  // ---------------------------------------------------------------------------
  // Admin Handlers
  // ---------------------------------------------------------------------------

  private handleAdminStats(): Response {
    const totalUsers =
      this.ctx.storage.sql.exec<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM users`).toArray()[0]
        ?.cnt ?? 0;
    const deviceRows = this.ctx.storage.sql
      .exec<{ id: string }>(`SELECT id FROM devices`)
      .toArray();
    let activeAgents = 0;
    for (const d of deviceRows) {
      if (this.getDeviceSockets(d.id).length > 0) activeAgents += 1;
    }
    const totalCalls =
      this.ctx.storage.sql
        .exec<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM command_logs`)
        .toArray()[0]?.cnt ?? 0;

    return Response.json({
      ok: true,
      stats: {
        total_users: totalUsers,
        active_agents: activeAgents,
        total_devices: deviceRows.length,
        total_calls: totalCalls,
        system_health: "healthy",
      },
    });
  }

  private handleAdminListUsers(): Response {
    const users = this.ctx.storage.sql
      .exec<UserRow>(`SELECT * FROM users ORDER BY created_at DESC`)
      .toArray();
    const counts = this.ctx.storage.sql
      .exec<{ user_id: string; cnt: number }>(
        `SELECT user_id, COUNT(*) AS cnt FROM devices GROUP BY user_id`
      )
      .toArray();
    const countMap = new Map(counts.map((c) => [c.user_id, c.cnt]));

    return Response.json({
      ok: true,
      message: `${users.length} user(s) loaded.`,
      users: users.map((u) => toPublicUser(u, countMap.get(u.id) ?? 0)),
    });
  }

  private handleAdminUpdateUser(
    targetId: string,
    body: { status?: string; max_devices?: number; role?: string }
  ): Response {
    const target = this.findUserById(targetId);
    if (!target) {
      return Response.json({ ok: false, message: "User not found." }, { status: 404 });
    }

    if (body.status === "active" || body.status === "suspended") {
      this.ctx.storage.sql.exec(`UPDATE users SET status = ? WHERE id = ?`, body.status, targetId);
      if (body.status === "suspended") {
        // Revoke active sessions and disconnect devices for suspended user
        this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE user_id = ?`, targetId);
        const userDevices = this.ctx.storage.sql
          .exec<{ id: string }>(`SELECT id FROM devices WHERE user_id = ?`, targetId)
          .toArray();
        for (const d of userDevices) {
          for (const ws of this.getDeviceSockets(d.id)) {
            try {
              ws.close(4003, "User suspended by administrator");
            } catch {
              /* ignore */
            }
          }
        }
      }
    }

    if (typeof body.max_devices === "number" && body.max_devices >= 0 && body.max_devices <= 500) {
      this.ctx.storage.sql.exec(
        `UPDATE users SET max_devices = ? WHERE id = ?`,
        Math.floor(body.max_devices),
        targetId
      );
    }

    if (body.role === "user" || body.role === "admin") {
      this.ctx.storage.sql.exec(`UPDATE users SET role = ? WHERE id = ?`, body.role, targetId);
    }

    const updated = this.findUserById(targetId)!;
    return Response.json({
      ok: true,
      message: `Updated user ${updated.email}.`,
      user: toPublicUser(updated),
    });
  }

  private handleAdminListDevices(): Response {
    const rows = this.ctx.storage.sql
      .exec<DeviceRow & { owner_email?: string }>(
        `SELECT d.*, u.email AS owner_email
         FROM devices d
         LEFT JOIN users u ON u.id = d.user_id
         ORDER BY COALESCE(d.last_seen, d.created_at) DESC`
      )
      .toArray();
    const devices = rows.map((row) =>
      toPublicDevice(row, this.getDeviceSockets(row.id).length > 0, row.owner_email)
    );
    return Response.json({
      ok: true,
      message: `${devices.length} fleet device(s) loaded.`,
      devices,
    });
  }

  private handleAdminKillDevice(deviceId: string, paused?: boolean): Response {
    const row = this.findDevice(deviceId);
    if (!row) {
      return Response.json(
        { ok: false, message: `Device '${deviceId}' not found.` },
        { status: 404 }
      );
    }
    const nextPaused = typeof paused === "boolean" ? paused : true;
    const sockets = this.getDeviceSockets(deviceId);

    if (nextPaused) {
      for (const ws of sockets) {
        try {
          ws.send(JSON.stringify({ type: "control", action: "kill" }));
          ws.close(4002, "Force disconnected by administrator");
        } catch {
          /* ignore */
        }
      }
    }

    this.ctx.storage.sql.exec(
      `UPDATE devices SET paused = ?, status = ? WHERE id = ?`,
      nextPaused ? 1 : 0,
      nextPaused ? "paused" : "offline",
      deviceId
    );
    this.writeLog(
      row.user_id,
      deviceId,
      "admin.kill",
      nextPaused ? "Emergency pause + force disconnect" : "Admin resumed device",
      "ok",
      0,
      null
    );

    const updated = this.findDevice(deviceId)!;
    return Response.json({
      ok: true,
      message: nextPaused
        ? `Emergency kill executed on '${deviceId}'.`
        : `Device '${deviceId}' resumed by admin.`,
      device: toPublicDevice(updated, false),
    });
  }

  private handleAdminListLogs(limit: number): Response {
    const rows = this.ctx.storage.sql
      .exec<CommandLogRow & { owner_email?: string }>(
        `SELECT l.*, u.email AS owner_email
         FROM command_logs l
         LEFT JOIN users u ON u.id = l.user_id
         ORDER BY l.id DESC LIMIT ?`,
        limit
      )
      .toArray();

    return Response.json({
      ok: true,
      message: `${rows.length} audit log(s) loaded.`,
      logs: rows.map((r) => ({
        id: r.id,
        time: r.created_at,
        created_at: r.created_at,
        user_id: r.user_id,
        owner_email: r.owner_email || r.user_id,
        deviceId: r.device_id,
        device_id: r.device_id,
        tool: r.tool_name,
        tool_name: r.tool_name,
        command: r.summary || r.tool_name,
        summary: r.summary,
        status: r.status,
        ok: r.status === "ok",
        duration_ms: r.duration_ms,
        message: r.error_message || (r.status === "ok" ? "Completed." : r.status),
        output: r.error_message || r.summary || "",
      })),
    });
  }

  private handleAdminUpdateSettings(body: {
    registration_enabled?: boolean | string;
    default_max_ram?: number | string;
    default_max_cpu?: number | string;
    default_timeout_sec?: number | string;
  }): Response {
    const entries: Array<[string, string]> = [];
    if (body.registration_enabled !== undefined) {
      entries.push([
        "registration_enabled",
        body.registration_enabled === false || body.registration_enabled === "false"
          ? "false"
          : "true",
      ]);
    }
    if (body.default_max_ram !== undefined) {
      const n = Math.min(Math.max(Number(body.default_max_ram) || 85, 50), 99);
      entries.push(["default_max_ram", String(n)]);
    }
    if (body.default_max_cpu !== undefined) {
      const n = Math.min(Math.max(Number(body.default_max_cpu) || 90, 50), 99);
      entries.push(["default_max_cpu", String(n)]);
    }
    if (body.default_timeout_sec !== undefined) {
      const n = Math.min(Math.max(Number(body.default_timeout_sec) || 15, 5), 30);
      entries.push(["default_timeout_sec", String(n)]);
    }

    for (const [k, v] of entries) {
      this.ctx.storage.sql.exec(
        `INSERT INTO system_settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        k,
        v
      );
    }

    return Response.json({
      ok: true,
      message: "Global guardrail settings updated.",
      settings: this.readSettings(),
    });
  }
}

export default {
  async fetch(): Promise<Response> {
    return Response.json(
      { ok: true, message: "axondesk-hub-do Durable Object worker active." },
      { status: 200 }
    );
  },
};
