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
  MCP_TOKEN_SECRET?: string;
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: "user" | "admin";
  status: "active" | "suspended";
  max_devices: number;
  mcp_token_hash: string | null;
  mcp_token_enc: string | null;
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
  nickname: string;
  hostname?: string | null;
  token_hash: string;
  status: string;
  os_info: string | null;
  cpu_percent: number | null;
  cpu_count?: number | null;
  ram_percent: number | null;
  ram_used_mb: number | null;
  ram_total_mb: number | null;
  disk_total_gb?: number | null;
  disk_free_gb?: number | null;
  uptime_sec?: number | null;
  last_seen: string | null;
  paused: number;
  created_at: string;
}

export interface PublicDevice {
  id: string;
  user_id: string;
  owner_email?: string;
  nickname: string;
  name: string;
  hostname: string;
  status: string;
  os: string | null;
  os_info: string | null;
  cpu_percent: number | null;
  cpu_count: number | null;
  ram_percent: number | null;
  ram_used_mb: number | null;
  ram_total_mb: number | null;
  disk_total_gb: number | null;
  disk_free_gb: number | null;
  uptime_sec: number | null;
  lastSeen: string | null;
  last_seen: string | null;
  paused: boolean;
  created_at: string;
}

export interface CommandLogRow {
  id: number;
  user_id: string;
  device_id: string;
  device_nickname: string | null;
  tool_name: string;
  summary: string | null;
  status: string;
  duration_ms: number | null;
  error_message: string | null;
  output: string | null;
  created_at: string;
}

export type McpAuthMode = "no_auth" | "auth";
export type McpAuthType = "none" | "bearer" | "oauth2" | "api_key" | "query_token";

export interface McpClientRow {
  id: string;
  user_id: string;
  name: string;
  auth_mode: McpAuthMode;
  auth_type: McpAuthType;
  secret_hash: string;
  secret_prefix: string;
  oauth_client_id: string | null;
  redirect_uris: string | null;
  status: "active" | "revoked";
  last_used_at: string | null;
  created_at: string;
}

export interface PublicMcpClient {
  id: string;
  user_id: string;
  name: string;
  auth_mode: McpAuthMode;
  auth_type: McpAuthType;
  secret_prefix: string;
  oauth_client_id: string | null;
  redirect_uris: string[];
  status: "active" | "revoked";
  last_used_at: string | null;
  created_at: string;
}

export interface OAuthTokenRow {
  code_or_token_hash: string;
  kind: "auth_code" | "access_token" | "refresh_token";
  client_id: string;
  user_id: string;
  code_challenge: string | null;
  code_challenge_method: string | null;
  redirect_uri: string | null;
  expires_at: number;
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
  _ts?: number;
}

const CHUNK_CHAR_SIZE = 65_536;
const MAX_FILES_PER_BATCH = 20;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BATCH_BYTES = 10 * 1024 * 1024;
const HEARTBEAT_STALE_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 30_000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERS = 100_000;

function formatToolOutput(result: unknown, fallbackOutput?: string): string | null {
  if (typeof fallbackOutput === "string" && fallbackOutput.length > 0) {
    return fallbackOutput.slice(0, 32768);
  }
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  if (typeof r.output === "string" && r.output.length > 0) {
    return r.output.slice(0, 32768);
  }
  const parts: string[] = [];
  if (typeof r.stdout === "string" && r.stdout) parts.push(r.stdout);
  if (typeof r.stderr === "string" && r.stderr) parts.push(`[stderr]\n${r.stderr}`);
  if (parts.length > 0) return parts.join("\n").slice(0, 32768);
  if (typeof r.content === "string") return r.content.slice(0, 32768);
  try {
    return JSON.stringify(result).slice(0, 32768);
  } catch {
    return null;
  }
}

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

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buf = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function sha256BytesHex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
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

const DEFAULT_OAUTH_REDIRECT_URIS = [
  "https://chatgpt.com/connector_platform_oauth_redirect",
  "https://chat.openai.com/aip/oauth/callback",
  "https://claude.ai/api/mcp/auth_callback",
  "http://localhost:6274/oauth/callback",
];

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function verifyPkce(
  codeVerifier: string,
  codeChallenge: string,
  method = "S256"
): Promise<boolean> {
  const verifier = String(codeVerifier || "").trim();
  const challenge = String(codeChallenge || "").trim();
  if (!verifier || !challenge) return false;
  if (method === "plain") {
    return timingSafeEqualHex(await sha256Hex(verifier), await sha256Hex(challenge));
  }
  if (method === "S256") {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const expected = bytesToBase64Url(new Uint8Array(digest));
    return timingSafeEqualHex(await sha256Hex(expected), await sha256Hex(challenge));
  }
  return false;
}

function isValidOAuthRedirectUri(raw: string): boolean {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.length > 512) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.hash) return false;
    if (parsed.protocol === "https:") return Boolean(parsed.hostname);
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function parseRedirectUris(
  raw: unknown
): { ok: true; uris: string[] } | { ok: false; message: string } {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, uris: [...DEFAULT_OAUTH_REDIRECT_URIS] };
  }
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : null;
  if (!list) {
    return { ok: false, message: "redirect_uris must be an array of valid URLs." };
  }
  if (list.length === 0) {
    return { ok: true, uris: [...DEFAULT_OAUTH_REDIRECT_URIS] };
  }
  if (list.length > 20) {
    return { ok: false, message: "Maximum 20 redirect URIs allowed." };
  }
  const out: string[] = [];
  for (const item of list) {
    const clean = String(item || "").trim();
    if (!isValidOAuthRedirectUri(clean)) {
      return {
        ok: false,
        message: `Invalid redirect URI '${clean}'. Must use https:// or http://localhost.`,
      };
    }
    if (!out.includes(clean)) out.push(clean);
  }
  return { ok: true, uris: out };
}

function toPublicMcpClient(row: McpClientRow): PublicMcpClient {
  let uris: string[] = [];
  if (row.redirect_uris) {
    try {
      const parsed = JSON.parse(row.redirect_uris);
      if (Array.isArray(parsed)) uris = parsed.map((u) => String(u));
    } catch {
      uris = [];
    }
  }
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    auth_mode: row.auth_mode,
    auth_type: row.auth_type,
    secret_prefix: row.secret_prefix,
    oauth_client_id: row.oauth_client_id,
    redirect_uris: uris,
    status: row.status,
    last_used_at: row.last_used_at,
    created_at: row.created_at,
  };
}

function generateMcpSecret(authMode: McpAuthMode, authType: McpAuthType): string {
  if (authMode === "no_auth" || authType === "none") return `s_${randomHex(20)}`;
  if (authType === "bearer") return `axm_b_${randomHex(24)}`;
  if (authType === "api_key") return `axm_k_${randomHex(24)}`;
  if (authType === "query_token") return `axm_q_${randomHex(24)}`;
  return `axs_${randomHex(24)}`;
}

function buildMcpClientEndpoint(
  origin: string,
  clientId: string,
  authMode: McpAuthMode,
  authType: McpAuthType,
  rawSecret: string
): string {
  const base = origin ? origin.replace(/\/+$/, "") : "";
  if (authMode === "no_auth" || authType === "none") {
    return `${base}/mcp/c/${encodeURIComponent(clientId)}/${encodeURIComponent(rawSecret)}`;
  }
  if (authType === "query_token") {
    return `${base}/mcp/hub?token=${encodeURIComponent(rawSecret)}`;
  }
  return `${base}/mcp/hub`;
}

const NICKNAME_PATTERN = /^[a-zA-Z0-9 _-]{2,32}$/;

function validateDeviceNickname(
  raw: unknown
): { ok: true; value: string } | { ok: false; message: string } {
  const clean = String(raw ?? "").trim();
  if (!clean) {
    return {
      ok: false,
      message: "Device nickname is required (2–32 characters: letters, numbers, spaces, _ or -).",
    };
  }
  if (clean.length < 2 || clean.length > 32) {
    return {
      ok: false,
      message: "Device nickname must be between 2 and 32 characters.",
    };
  }
  if (!NICKNAME_PATTERN.test(clean)) {
    return {
      ok: false,
      message: "Device nickname may only contain letters, numbers, spaces, underscores, and hyphens.",
    };
  }
  return { ok: true, value: clean };
}

function normalizeNicknameKey(value: string): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function formatAvailableDevices(devices: PublicDevice[]): string {
  if (!devices.length) return "none";
  return devices
    .map((d) => `${d.nickname || d.name || d.id} (${d.paused ? "paused" : d.status || "offline"})`)
    .join(", ");
}

async function importAesKeyFromSecret(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptMcpToken(plainToken: string, secret: string): Promise<string> {
  const key = await importAesKeyFromSecret(secret);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plainToken)
  );
  return `v1:${bytesToHex(iv)}:${bytesToHex(new Uint8Array(ciphertext))}`;
}

async function decryptMcpToken(encoded: string, secret: string): Promise<string | null> {
  if (!encoded || !encoded.startsWith("v1:")) return null;
  const parts = encoded.split(":");
  if (parts.length !== 3) return null;
  try {
    const key = await importAesKeyFromSecret(secret);
    const iv = hexToBytes(parts[1]);
    const data = hexToBytes(parts[2]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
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
  const isPaused = row.paused === 1 || row.status === "paused";
  let effectiveStatus = row.status;
  if (isPaused) {
    effectiveStatus = "paused";
  } else if (!hasLiveSocket) {
    effectiveStatus = "offline";
  } else if (row.last_seen) {
    const ageMs = Date.now() - Date.parse(row.last_seen);
    if (!Number.isNaN(ageMs) && ageMs > HEARTBEAT_STALE_MS) {
      effectiveStatus = "offline";
    }
  }

  const nickname = (row.nickname || row.name || row.id).trim();

  return {
    id: row.id,
    user_id: row.user_id,
    ...(ownerEmail ? { owner_email: ownerEmail } : {}),
    nickname,
    name: nickname,
    hostname: row.hostname || row.name || nickname,
    status: effectiveStatus,
    os: row.os_info,
    os_info: row.os_info,
    cpu_percent: row.cpu_percent,
    cpu_count: row.cpu_count ?? null,
    ram_percent: row.ram_percent,
    ram_used_mb: row.ram_used_mb,
    ram_total_mb: row.ram_total_mb,
    disk_total_gb: row.disk_total_gb ?? null,
    disk_free_gb: row.disk_free_gb ?? null,
    uptime_sec: row.uptime_sec ?? null,
    lastSeen: row.last_seen,
    last_seen: row.last_seen,
    paused: isPaused,
    created_at: row.created_at,
  };
}

export class AxonHubDO {
  private ctx: DurableObjectState;
  private env: Env;
  private pending = new Map<string, (res: PendingResult) => void>();
  private pendingDevice = new Map<string, string>();
  private timedOutRequests = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;

    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id             TEXT PRIMARY KEY,
          name           TEXT NOT NULL,
          email          TEXT UNIQUE NOT NULL,
          password_hash  TEXT NOT NULL,
          role           TEXT NOT NULL DEFAULT 'user',
          status         TEXT NOT NULL DEFAULT 'active',
          max_devices    INTEGER NOT NULL DEFAULT 5,
          mcp_token_hash TEXT,
          mcp_token_enc  TEXT,
          created_at     TEXT NOT NULL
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
          id            TEXT PRIMARY KEY,
          user_id       TEXT NOT NULL DEFAULT 'system',
          name          TEXT,
          nickname      TEXT NOT NULL DEFAULT '',
          hostname      TEXT,
          token_hash    TEXT NOT NULL,
          status        TEXT NOT NULL DEFAULT 'offline',
          os_info       TEXT,
          cpu_percent   REAL,
          cpu_count     INTEGER,
          ram_percent   REAL,
          ram_used_mb   REAL,
          ram_total_mb  REAL,
          disk_total_gb REAL,
          disk_free_gb  REAL,
          uptime_sec    REAL,
          last_seen     TEXT,
          paused        INTEGER NOT NULL DEFAULT 0,
          created_at    TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS command_logs (
          id              INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id         TEXT NOT NULL DEFAULT 'system',
          device_id       TEXT NOT NULL,
          device_nickname TEXT,
          tool_name       TEXT NOT NULL,
          summary         TEXT,
          status          TEXT NOT NULL,
          duration_ms     INTEGER,
          error_message   TEXT,
          output          TEXT,
          created_at      TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS system_settings (
          key   TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS mcp_clients (
          id              TEXT PRIMARY KEY,
          user_id         TEXT NOT NULL,
          name            TEXT NOT NULL,
          auth_mode       TEXT NOT NULL,
          auth_type       TEXT NOT NULL,
          secret_hash     TEXT NOT NULL,
          secret_prefix   TEXT NOT NULL,
          oauth_client_id TEXT,
          redirect_uris   TEXT,
          status          TEXT NOT NULL DEFAULT 'active',
          last_used_at    TEXT,
          created_at      TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS oauth_tokens (
          code_or_token_hash    TEXT PRIMARY KEY,
          kind                  TEXT NOT NULL,
          client_id             TEXT NOT NULL,
          user_id               TEXT NOT NULL,
          code_challenge        TEXT,
          code_challenge_method TEXT,
          redirect_uri          TEXT,
          expires_at            INTEGER NOT NULL,
          created_at            TEXT NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS rate_limits (
          key      TEXT PRIMARY KEY,
          count    INTEGER NOT NULL,
          reset_at INTEGER NOT NULL
        )
      `);

      // Safe column upgrades if migrating from an earlier table version
      for (const alter of [
        `ALTER TABLE users ADD COLUMN mcp_token_hash TEXT`,
        `ALTER TABLE users ADD COLUMN mcp_token_enc TEXT`,
        `ALTER TABLE devices ADD COLUMN user_id TEXT NOT NULL DEFAULT 'system'`,
        `ALTER TABLE devices ADD COLUMN nickname TEXT NOT NULL DEFAULT ''`,
        `ALTER TABLE devices ADD COLUMN hostname TEXT`,
        `ALTER TABLE devices ADD COLUMN cpu_count INTEGER`,
        `ALTER TABLE devices ADD COLUMN disk_total_gb REAL`,
        `ALTER TABLE devices ADD COLUMN disk_free_gb REAL`,
        `ALTER TABLE devices ADD COLUMN uptime_sec REAL`,
        `ALTER TABLE command_logs ADD COLUMN user_id TEXT NOT NULL DEFAULT 'system'`,
        `ALTER TABLE command_logs ADD COLUMN device_nickname TEXT`,
      ]) {
        try {
          this.ctx.storage.sql.exec(alter);
        } catch {
          /* column already exists */
        }
      }

      this.ctx.storage.sql.exec(
        `UPDATE devices
         SET nickname = COALESCE(NULLIF(TRIM(name), ''), id)
         WHERE TRIM(COALESCE(nickname, '')) = ''`
      );

      this.ctx.storage.sql.exec(
        `CREATE INDEX IF NOT EXISTS idx_users_mcp_token_hash ON users(mcp_token_hash)`
      );
      this.ctx.storage.sql.exec(
        `CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices(user_id)`
      );
      this.ctx.storage.sql.exec(
        `CREATE INDEX IF NOT EXISTS idx_mcp_clients_user_id ON mcp_clients(user_id)`
      );
      this.ctx.storage.sql.exec(
        `CREATE INDEX IF NOT EXISTS idx_mcp_clients_secret_hash ON mcp_clients(secret_hash)`
      );
      this.ctx.storage.sql.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_clients_oauth_client_id ON mcp_clients(oauth_client_id) WHERE oauth_client_id IS NOT NULL`
      );
      this.ctx.storage.sql.exec(
        `CREATE INDEX IF NOT EXISTS idx_oauth_tokens_client_id ON oauth_tokens(client_id)`
      );
      this.ctx.storage.sql.exec(
        `CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON rate_limits(reset_at)`
      );

      const logCols = this.ctx.storage.sql
        .exec<{ name: string }>(`PRAGMA table_info(command_logs)`)
        .toArray();
      if (!logCols.some((col) => col.name === "output")) {
        this.ctx.storage.sql.exec(`ALTER TABLE command_logs ADD COLUMN output TEXT`);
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
      if (path === "/internal/verify-mcp-hub" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as { token?: string };
        return await this.handleVerifyMcpHub(body.token || "");
      }
      if (path === "/internal/mcp/authenticate" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as {
          method?: string;
          clientId?: string;
          secretSlug?: string;
          bearerToken?: string;
          apiKey?: string;
          queryToken?: string;
        };
        return await this.authenticateMcpRequest(body);
      }

      // --- OAuth 2.0 Server Internal Routes ---
      if (path === "/internal/oauth/register" && request.method === "POST") {
        return await this.handleOAuthDynamicRegister(await request.json().catch(() => ({})));
      }
      if (path === "/internal/oauth/client-lookup" && request.method === "POST") {
        return this.handleOAuthClientLookup(await request.json().catch(() => ({})));
      }
      if (path === "/internal/oauth/authorize-code" && request.method === "POST") {
        return await this.handleOAuthIssueCode(await request.json().catch(() => ({})));
      }
      if (path === "/internal/oauth/token" && request.method === "POST") {
        return await this.handleOAuthTokenExchange(await request.json().catch(() => ({})));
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
      if (path === "/internal/auth/rate-limit" && request.method === "POST") {
        return this.handleAuthRateLimit(await request.json().catch(() => ({})));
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

      // --- User-Scoped MCP Hub Token & Multi-Auth Clients Routes ---
      if (path === "/internal/users/mcp-hub" && request.method === "GET") {
        const userId = url.searchParams.get("userId") || "";
        return await this.handleUserGetMcpHub(userId);
      }
      if (path === "/internal/users/mcp-hub/rotate" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as { userId?: string };
        return await this.handleUserRotateMcpHub(body.userId || "");
      }
      if (path === "/internal/users/mcp-clients" && request.method === "GET") {
        const userId = url.searchParams.get("userId") || "";
        return this.listMcpClients({ userId });
      }
      if (path === "/internal/users/mcp-clients" && request.method === "POST") {
        return await this.createMcpClient(await request.json().catch(() => ({})));
      }
      const mcpClientRotateMatch = path.match(/^\/internal\/users\/mcp-clients\/([^/]+)\/rotate$/);
      if (mcpClientRotateMatch && request.method === "POST") {
        const clientId = decodeURIComponent(mcpClientRotateMatch[1]);
        const body = (await request.json().catch(() => ({}))) as {
          userId?: string;
          origin?: string;
        };
        return await this.rotateMcpClientSecret({
          userId: body.userId || "",
          clientId,
          origin: body.origin || "",
        });
      }
      const mcpClientMatch = path.match(/^\/internal\/users\/mcp-clients\/([^/]+)$/);
      if (mcpClientMatch) {
        const clientId = decodeURIComponent(mcpClientMatch[1]);
        const userId = url.searchParams.get("userId") || "";
        if (request.method === "PATCH") {
          const body = (await request.json().catch(() => ({}))) as {
            userId?: string;
            status?: "active" | "revoked";
            name?: string;
          };
          return this.toggleMcpClientStatus({
            userId: body.userId || userId,
            clientId,
            status: body.status,
            name: body.name,
          });
        }
        if (request.method === "DELETE") {
          return this.deleteMcpClient({ userId, clientId });
        }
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
        if (request.method === "PATCH") {
          const body = (await request.json().catch(() => ({}))) as {
            userId?: string;
            nickname?: string;
            paused?: boolean;
          };
          return this.handleUserUpdateDevice(body.userId || userId, deviceId, body);
        }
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

      if (path === "/internal/users/hub-tool" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as {
          userId?: string;
          device?: string;
          tool?: string;
          args?: Record<string, unknown>;
        };
        return await this.handleHubToolCall(body);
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

      if (path === "/internal/users/files/pull" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as {
          userId?: string;
          deviceId?: string;
          remotePath?: string;
        };
        return await this.handlePullFile(body);
      }

      // --- Admin Routes ---
      if (path === "/internal/admin/stats" && request.method === "GET") {
        return this.handleAdminStats();
      }
      if (path === "/internal/admin/users" && request.method === "GET") {
        return this.handleAdminListUsers();
      }
      if (path === "/internal/admin/users" && request.method === "POST") {
        return await this.handleAdminCreateUser(await request.json().catch(() => ({})));
      }
      const adminUserMatch = path.match(/^\/internal\/admin\/users\/([^/]+)$/);
      if (adminUserMatch && request.method === "PATCH") {
        const targetId = decodeURIComponent(adminUserMatch[1]);
        return await this.handleAdminUpdateUser(targetId, await request.json().catch(() => ({})));
      }
      if (adminUserMatch && request.method === "DELETE") {
        const targetId = decodeURIComponent(adminUserMatch[1]);
        return this.handleAdminDeleteUser(targetId, await request.json().catch(() => ({})));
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
      for (const existing of this.getDeviceSockets(deviceId)) {
        try {
          existing.close(1000, "Superseded by new connection");
        } catch {
          /* ignore */
        }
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
      try {
        server.send(
          JSON.stringify({
            type: "auth_ok",
            device_id: deviceId,
            paused: row?.paused === 1,
            guardrails: this.getGuardrailsPayload(),
          })
        );
      } catch {
        /* ignore if client awaits explicit auth response */
      }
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

      for (const existing of this.getDeviceSockets(deviceId)) {
        if (existing === ws) continue;
        try {
          existing.close(1000, "Superseded by new connection");
        } catch {
          /* ignore */
        }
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
             nickname = CASE WHEN TRIM(COALESCE(nickname, '')) = '' THEN COALESCE(?, name, id) ELSE nickname END,
             os_info = COALESCE(?, os_info),
             last_seen = ?
         WHERE id = ?`,
        nextStatus,
        name,
        name,
        osInfo,
        now,
        deviceId
      );

      ws.send(
        JSON.stringify({
          type: "auth_ok",
          device_id: deviceId,
          paused: row?.paused === 1,
          guardrails: this.getGuardrailsPayload(),
        })
      );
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
      const rawState = String(msg.agent_state || msg.state || "").toLowerCase();
      const nextPaused =
        typeof msg.paused === "boolean"
          ? msg.paused
            ? 1
            : 0
          : rawState === "paused"
            ? 1
            : rawState === "online" || rawState === "degraded"
              ? 0
              : row?.paused === 1
                ? 1
                : 0;
      const normalizedState =
        nextPaused === 1
          ? "paused"
          : rawState === "degraded"
            ? "degraded"
            : "online";

      const cpu = typeof msg.cpu_percent === "number" ? msg.cpu_percent : null;
      const cpuCount =
        typeof msg.cpu_count === "number" && Number.isFinite(msg.cpu_count)
          ? Math.round(msg.cpu_count)
          : null;
      const ram =
        typeof msg.ram_percent === "number"
          ? msg.ram_percent
          : typeof msg.mem_percent === "number"
            ? msg.mem_percent
            : null;
      const ramUsed = typeof msg.ram_used_mb === "number" ? msg.ram_used_mb : null;
      const ramTotal = typeof msg.ram_total_mb === "number" ? msg.ram_total_mb : null;
      const diskTotal = typeof msg.disk_total_gb === "number" ? msg.disk_total_gb : null;
      const diskFree = typeof msg.disk_free_gb === "number" ? msg.disk_free_gb : null;
      const uptimeSec = typeof msg.uptime_sec === "number" ? msg.uptime_sec : null;
      const hostname =
        typeof msg.hostname === "string" && msg.hostname.trim() ? msg.hostname.trim() : null;
      const osInfo =
        typeof msg.os_info === "string" && msg.os_info.trim() ? msg.os_info.trim() : null;

      this.ctx.storage.sql.exec(
        `UPDATE devices
         SET status = ?,
             paused = ?,
             hostname = COALESCE(?, hostname),
             os_info = COALESCE(?, os_info),
             cpu_percent = COALESCE(?, cpu_percent),
             cpu_count = COALESCE(?, cpu_count),
             ram_percent = COALESCE(?, ram_percent),
             ram_used_mb = COALESCE(?, ram_used_mb),
             ram_total_mb = COALESCE(?, ram_total_mb),
             disk_total_gb = COALESCE(?, disk_total_gb),
             disk_free_gb = COALESCE(?, disk_free_gb),
             uptime_sec = COALESCE(?, uptime_sec),
             last_seen = ?
         WHERE id = ?`,
        normalizedState,
        nextPaused,
        hostname,
        osInfo,
        cpu,
        cpuCount,
        ram,
        ramUsed,
        ramTotal,
        diskTotal,
        diskFree,
        uptimeSec,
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
        this.pendingDevice.delete(requestId);
        resolver(resolved);
      } else if (!this.timedOutRequests.has(requestId)) {
        await this.ctx.storage.put(`pending:${requestId}`, {
          ...resolved,
          _ts: Date.now(),
        });
        await this.ensureCleanupAlarm();
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const cws = ws as unknown as CloudflareWebSocket;
    const attachment = cws.deserializeAttachment?.() as WsAttachment | undefined;
    const deviceId = attachment?.deviceId;
    if (!deviceId || !attachment?.authenticated) return;

    const remaining = this.getAuthenticatedDeviceSockets(deviceId).filter((s) => s !== ws);
    if (remaining.length === 0) {
      const row = this.findDevice(deviceId);
      if (row && row.paused !== 1) {
        this.ctx.storage.sql.exec(`UPDATE devices SET status = 'offline' WHERE id = ?`, deviceId);
      }
      const errMsg = "DeviceDisconnected: Agent disconnected before completing request.";
      for (const [reqId, devId] of Array.from(this.pendingDevice.entries())) {
        if (devId === deviceId) {
          this.pendingDevice.delete(reqId);
          const resolver = this.pending.get(reqId);
          if (resolver) {
            this.pending.delete(reqId);
            resolver({ ok: false, message: errMsg, error: errMsg });
          }
        }
      }
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    // Prune expired sessions, OAuth tokens, and rate-limit windows automatically
    this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE expires_at <= ?`, nowIso);
    this.ctx.storage.sql.exec(`DELETE FROM oauth_tokens WHERE expires_at <= ?`, nowMs);
    this.ctx.storage.sql.exec(`DELETE FROM rate_limits WHERE reset_at <= ?`, nowMs);

    const cutoff = nowMs - 60_000;
    const pendingEntries = await this.ctx.storage.list<PendingResult>({ prefix: "pending:" });
    const expiredKeys: string[] = [];
    let hasNewer = false;

    for (const [key, value] of pendingEntries.entries()) {
      if (typeof value?._ts !== "number" || value._ts < cutoff) {
        expiredKeys.push(key);
      } else {
        hasNewer = true;
      }
    }
    for (const key of expiredKeys) {
      await this.ctx.storage.delete(key);
    }

    const reqCutoff = nowMs - 120_000;
    for (const [reqId, ts] of this.timedOutRequests.entries()) {
      if (ts < reqCutoff) {
        this.timedOutRequests.delete(reqId);
      }
    }

    if (hasNewer || this.timedOutRequests.size > 0) {
      const alarmStorage = this.ctx.storage as unknown as {
        setAlarm?: (scheduledTime: number) => Promise<void>;
      };
      await alarmStorage.setAlarm?.(Date.now() + 60_000);
    }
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

  private getAuthenticatedDeviceSockets(deviceId: string): WebSocket[] {
    return this.ctx.getWebSockets(deviceId).filter((ws) => {
      const att = (ws as unknown as CloudflareWebSocket).deserializeAttachment?.() as
        | WsAttachment
        | undefined;
      return Boolean(att?.authenticated);
    });
  }

  private getGuardrailsPayload(): {
    max_ram_percent: number;
    max_cpu_percent: number;
    default_timeout_sec: number;
  } {
    const settings = this.readSettings();
    const ram = Number(settings.default_max_ram || "85");
    const cpu = Number(settings.default_max_cpu || "90");
    const timeout = Number(settings.default_timeout_sec || "15");
    return {
      max_ram_percent: Number.isFinite(ram) ? Math.min(Math.max(ram, 50), 99) : 85,
      max_cpu_percent: Number.isFinite(cpu) ? Math.min(Math.max(cpu, 50), 99) : 90,
      default_timeout_sec: Number.isFinite(timeout) ? Math.min(Math.max(Math.round(timeout), 1), 30) : 15,
    };
  }

  private async ensureCleanupAlarm(): Promise<void> {
    const alarmStorage = this.ctx.storage as unknown as {
      getAlarm?: () => Promise<number | null>;
      setAlarm?: (scheduledTime: number) => Promise<void>;
    };
    const existing = await alarmStorage.getAlarm?.();
    if (!existing) {
      await alarmStorage.setAlarm?.(Date.now() + 60_000);
    }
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

  private normalizeRateIp(raw: unknown): string {
    return String(raw || "unknown").trim().slice(0, 64) || "unknown";
  }

  private checkRateLimit(
    key: string,
    max: number
  ): { allowed: boolean; retryAfterSec: number } {
    const nowMs = Date.now();
    this.ctx.storage.sql.exec(`DELETE FROM rate_limits WHERE reset_at <= ?`, nowMs);
    const row = this.ctx.storage.sql
      .exec<{ count: number; reset_at: number }>(
        `SELECT count, reset_at FROM rate_limits WHERE key = ? LIMIT 1`,
        key
      )
      .toArray()[0];
    if (row && row.reset_at > nowMs && row.count >= max) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((row.reset_at - nowMs) / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  private hitRateLimit(
    key: string,
    max: number,
    windowMs: number
  ): { allowed: boolean; retryAfterSec: number } {
    const nowMs = Date.now();
    this.ctx.storage.sql.exec(`DELETE FROM rate_limits WHERE reset_at <= ?`, nowMs);
    const row = this.ctx.storage.sql
      .exec<{ count: number; reset_at: number }>(
        `SELECT count, reset_at FROM rate_limits WHERE key = ? LIMIT 1`,
        key
      )
      .toArray()[0];

    if (row && row.reset_at > nowMs) {
      const nextCount = row.count + 1;
      this.ctx.storage.sql.exec(`UPDATE rate_limits SET count = ? WHERE key = ?`, nextCount, key);
      return {
        allowed: nextCount <= max,
        retryAfterSec: Math.max(1, Math.ceil((row.reset_at - nowMs) / 1000)),
      };
    }

    const resetAt = nowMs + windowMs;
    this.ctx.storage.sql.exec(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
      key,
      resetAt
    );
    return { allowed: true, retryAfterSec: Math.ceil(windowMs / 1000) };
  }

  private consumeRateLimit(
    key: string,
    max: number,
    windowMs: number
  ): { allowed: boolean; retryAfterSec: number } {
    const pre = this.checkRateLimit(key, max);
    if (!pre.allowed) return pre;
    this.hitRateLimit(key, max, windowMs);
    return { allowed: true, retryAfterSec: 0 };
  }

  private clearRateLimit(key: string): void {
    this.ctx.storage.sql.exec(`DELETE FROM rate_limits WHERE key = ?`, key);
  }

  private handleAuthRateLimit(body: {
    action?: string;
    scope?: string;
    clientIp?: string;
  }): Response {
    const action = String(body.action || "check").trim();
    const scope = String(body.scope || "admin_key").trim();
    const ip = this.normalizeRateIp(body.clientIp);
    const key = `${scope}:ip:${ip}`;
    const max = scope === "admin_key" ? 10 : 15;
    const windowMs = 5 * 60_000;

    if (action === "clear") {
      this.clearRateLimit(key);
      return Response.json({ ok: true });
    }
    if (action === "hit") {
      const res = this.hitRateLimit(key, max, windowMs);
      if (!res.allowed) {
        return Response.json(
          { ok: false, message: `Too many attempts. Try again in ${res.retryAfterSec} seconds.` },
          { status: 429, headers: { "Retry-After": String(res.retryAfterSec) } }
        );
      }
      return Response.json({ ok: true });
    }
    const check = this.checkRateLimit(key, max);
    if (!check.allowed) {
      return Response.json(
        { ok: false, message: `Too many attempts. Try again in ${check.retryAfterSec} seconds.` },
        { status: 429, headers: { "Retry-After": String(check.retryAfterSec) } }
      );
    }
    return Response.json({ ok: true });
  }

  private async issueSession(userId: string, role: "user" | "admin"): Promise<string> {
    const token = randomHex(32);
    const tokenHash = await sha256Hex(token);
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);

    this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE expires_at <= ?`, now.toISOString());
    this.ctx.storage.sql.exec(
      `INSERT INTO sessions (token_hash, user_id, role, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      tokenHash,
      userId,
      role,
      expires.toISOString(),
      now.toISOString()
    );
    void this.ensureCleanupAlarm();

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

  private async getMcpEncryptionSecret(): Promise<string> {
    if (this.env.MCP_TOKEN_SECRET && this.env.MCP_TOKEN_SECRET.trim()) {
      return this.env.MCP_TOKEN_SECRET.trim();
    }
    const existing = await this.ctx.storage.get<string>("mcp_token_enc_secret");
    if (existing) return existing;
    const generated = randomHex(32);
    await this.ctx.storage.put("mcp_token_enc_secret", generated);
    return generated;
  }

  private async ensureUserMcpToken(
    userId: string,
    forceRotate = false
  ): Promise<{ ok: true; token: string } | { ok: false; status: number; message: string }> {
    const user = this.findUserById(userId);
    if (!user) {
      return { ok: false, status: 404, message: "User account not found." };
    }
    if (user.status !== "active") {
      return { ok: false, status: 403, message: "User account is suspended." };
    }

    const secret = await this.getMcpEncryptionSecret();
    if (!forceRotate && user.mcp_token_hash && user.mcp_token_enc) {
      const decrypted = await decryptMcpToken(user.mcp_token_enc, secret);
      if (decrypted && timingSafeEqualHex(await sha256Hex(decrypted), user.mcp_token_hash)) {
        return { ok: true, token: decrypted };
      }
    }

    const token = `axm_${randomHex(24)}`;
    const tokenHash = await sha256Hex(token);
    const tokenEnc = await encryptMcpToken(token, secret);
    this.ctx.storage.sql.exec(
      `UPDATE users SET mcp_token_hash = ?, mcp_token_enc = ? WHERE id = ?`,
      tokenHash,
      tokenEnc,
      userId
    );
    return { ok: true, token };
  }

  private async handleUserGetMcpHub(userId: string): Promise<Response> {
    const res = await this.ensureUserMcpToken(userId, false);
    if (!res.ok) {
      return Response.json({ ok: false, message: res.message }, { status: res.status });
    }
    return Response.json({
      ok: true,
      message: "Unified MCP hub endpoint loaded.",
      token: res.token,
      path: `/mcp/hub?token=${encodeURIComponent(res.token)}`,
    });
  }

  private async handleUserRotateMcpHub(userId: string): Promise<Response> {
    const res = await this.ensureUserMcpToken(userId, true);
    if (!res.ok) {
      return Response.json({ ok: false, message: res.message }, { status: res.status });
    }
    return Response.json({
      ok: true,
      message: "Unified MCP hub token rotated.",
      token: res.token,
      path: `/mcp/hub?token=${encodeURIComponent(res.token)}`,
    });
  }

  private async handleVerifyMcpHub(token: string): Promise<Response> {
    const clean = String(token || "").trim();
    if (!clean) {
      return Response.json(
        { ok: false, message: "Unified MCP hub token (?token= or Bearer) is required." },
        { status: 401 }
      );
    }
    const hash = await sha256Hex(clean);
    const rows = this.ctx.storage.sql
      .exec<UserRow>(`SELECT * FROM users WHERE mcp_token_hash = ? LIMIT 1`, hash)
      .toArray();
    const user = rows[0];
    if (!user || !user.mcp_token_hash || !timingSafeEqualHex(hash, user.mcp_token_hash)) {
      return Response.json(
        { ok: false, message: "Invalid unified MCP hub token." },
        { status: 401 }
      );
    }
    if (user.status !== "active") {
      return Response.json(
        { ok: false, message: "Account is suspended." },
        { status: 403 }
      );
    }
    const devices = this.getUserPublicDevices(user.id);
    return Response.json({
      ok: true,
      message: "Unified MCP token valid.",
      userId: user.id,
      userEmail: user.email,
      devices,
    });
  }

  private getUserPublicDevices(userId: string): PublicDevice[] {
    const rows = this.ctx.storage.sql
      .exec<DeviceRow>(
        `SELECT * FROM devices WHERE user_id = ? ORDER BY COALESCE(last_seen, created_at) DESC`,
        userId
      )
      .toArray();
    return rows.map((row) => toPublicDevice(row, this.isDeviceLiveOnline(row)));
  }

  private resolveUserDevice(userId: string, target?: string): PublicDevice {
    const devices = this.getUserPublicDevices(userId);
    const formattedList = formatAvailableDevices(devices);
    const raw = typeof target === "string" ? target.trim() : "";

    if (!raw) {
      const online = devices.filter((d) => !d.paused && d.status === "online");
      if (online.length === 1) {
        return online[0];
      }
      throw new Error(
        `DeviceRequired: Specify a device nickname. Available devices: ${formattedList}.`
      );
    }

    const lower = raw.toLowerCase();
    const normalized = normalizeNicknameKey(raw);

    let matched = devices.find((d) => d.nickname.trim().toLowerCase() === lower);
    if (!matched && normalized) {
      matched = devices.find((d) => normalizeNicknameKey(d.nickname) === normalized);
    }
    if (!matched) {
      matched = devices.find((d) => d.id === raw || d.id.toLowerCase() === lower);
    }

    if (!matched) {
      throw new Error(
        `DeviceNotFound: No device matched "${raw}". Available devices: ${formattedList}.`
      );
    }

    if (matched.paused || matched.status !== "online") {
      throw new Error(
        `DeviceUnavailable: "${matched.nickname}" is currently ${matched.paused ? "paused" : "offline"}.`
      );
    }

    return matched;
  }

  private findDuplicateNickname(
    userId: string,
    nickname: string,
    excludeDeviceId = ""
  ): { id: string } | null {
    const rows = excludeDeviceId
      ? this.ctx.storage.sql
          .exec<{ id: string }>(
            `SELECT id FROM devices
             WHERE user_id = ? AND LOWER(TRIM(nickname)) = LOWER(TRIM(?)) AND id != ?
             LIMIT 1`,
            userId,
            nickname,
            excludeDeviceId
          )
          .toArray()
      : this.ctx.storage.sql
          .exec<{ id: string }>(
            `SELECT id FROM devices
             WHERE user_id = ? AND LOWER(TRIM(nickname)) = LOWER(TRIM(?))
             LIMIT 1`,
            userId,
            nickname
          )
          .toArray();
    return rows[0] ?? null;
  }

  private writeLog(
    userId: string,
    deviceId: string,
    toolName: string,
    summary: string,
    status: "ok" | "error" | "timeout" | "rejected",
    durationMs: number,
    errorMessage: string | null,
    output: string | null = null,
    deviceNickname: string | null = null
  ): void {
    const resolvedNickname =
      deviceNickname ||
      this.findDevice(deviceId)?.nickname ||
      this.findDevice(deviceId)?.name ||
      deviceId;
    this.ctx.storage.sql.exec(
      `INSERT INTO command_logs (user_id, device_id, device_nickname, tool_name, summary, status, duration_ms, error_message, output, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      deviceId,
      resolvedNickname,
      toolName,
      summary,
      status,
      durationMs,
      errorMessage,
      output ? output.slice(0, 32768) : null,
      new Date().toISOString()
    );
  }

  private async dispatchToAgent(
    deviceId: string,
    requestId: string,
    frame: Record<string, unknown>,
    timeoutMs: number
  ): Promise<PendingResult & { timedOut?: boolean }> {
    const sockets = this.getAuthenticatedDeviceSockets(deviceId);
    const ws = sockets[sockets.length - 1];
    if (!ws) {
      return { ok: false, message: `Device '${deviceId}' is offline.` };
    }

    const boundedTimeout = Math.min(Math.max(timeoutMs, 1000), MAX_TIMEOUT_MS + 3000);

    return await new Promise<PendingResult & { timedOut?: boolean }>((resolve) => {
      let settled = false;
      let poll: ReturnType<typeof setInterval> | null = null;
      const finish = (res: PendingResult & { timedOut?: boolean }) => {
        if (settled) return;
        settled = true;
        this.pending.delete(requestId);
        this.pendingDevice.delete(requestId);
        clearTimeout(timer);
        clearTimeout(fallbackDelay);
        if (poll !== null) clearInterval(poll);
        resolve(res);
      };

      this.pending.set(requestId, finish);
      this.pendingDevice.set(requestId, deviceId);

      const timer = setTimeout(() => {
        const now = Date.now();
        this.timedOutRequests.set(requestId, now);
        for (const [oldId, ts] of this.timedOutRequests.entries()) {
          if (now - ts > 120_000) {
            this.timedOutRequests.delete(oldId);
          }
        }
        void this.ensureCleanupAlarm();
        finish({
          ok: false,
          timedOut: true,
          message: `Timed out waiting for device '${deviceId}' after ${Math.round(boundedTimeout / 1000)}s.`,
        });
      }, boundedTimeout);

      const checkStoredFallback = async () => {
        if (settled) return;
        const stored = await this.ctx.storage.get<PendingResult>(`pending:${requestId}`);
        if (stored && !settled) {
          await this.ctx.storage.delete(`pending:${requestId}`);
          finish(stored);
        }
      };

      const fallbackDelay = setTimeout(() => {
        if (settled) return;
        void checkStoredFallback();
        poll = setInterval(() => {
          void checkStoredFallback();
        }, 1500);
      }, 1500);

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

  private isDeviceLiveOnline(row: Pick<DeviceRow, "id" | "paused" | "last_seen">): boolean {
    if (row.paused === 1) return false;
    if (this.getAuthenticatedDeviceSockets(row.id).length === 0) return false;
    if (row.last_seen) {
      const ageMs = Date.now() - Date.parse(row.last_seen);
      if (!Number.isNaN(ageMs) && ageMs > HEARTBEAT_STALE_MS) {
        return false;
      }
    }
    return true;
  }

  private handlePublicStatus(): Response {
    const settings = this.readSettings();
    const deviceRows = this.ctx.storage.sql
      .exec<Pick<DeviceRow, "id" | "paused" | "last_seen">>(`SELECT id, paused, last_seen FROM devices`)
      .toArray();
    let activeAgents = 0;
    for (const d of deviceRows) {
      if (this.isDeviceLiveOnline(d)) activeAgents += 1;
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
    clientIp?: string;
  }): Promise<Response> {
    const ip = this.normalizeRateIp(body.clientIp);
    const rl = this.consumeRateLimit(`setup:ip:${ip}`, 10, 15 * 60_000);
    if (!rl.allowed) {
      return Response.json(
        { ok: false, message: `Too many setup attempts. Try again in ${rl.retryAfterSec} seconds.` },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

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
    clientIp?: string;
  }): Promise<Response> {
    const ip = this.normalizeRateIp(body.clientIp);
    const rl = this.consumeRateLimit(`reg:ip:${ip}`, 10, 15 * 60_000);
    if (!rl.allowed) {
      return Response.json(
        {
          ok: false,
          message: `Too many registration attempts. Try again in ${rl.retryAfterSec} seconds.`,
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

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
    clientIp?: string;
  }): Promise<Response> {
    const ip = this.normalizeRateIp(body.clientIp);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) {
      return Response.json(
        { ok: false, message: "Email and password are required." },
        { status: 400 }
      );
    }

    const ipKey = `login:ip:${ip}`;
    const acctKey = `login:acct:${email}`;
    const ipCheck = this.checkRateLimit(ipKey, 15);
    const acctCheck = this.checkRateLimit(acctKey, 10);
    if (!ipCheck.allowed || !acctCheck.allowed) {
      const retryAfterSec = Math.max(ipCheck.retryAfterSec, acctCheck.retryAfterSec);
      return Response.json(
        { ok: false, message: `Too many login attempts. Try again in ${retryAfterSec} seconds.` },
        { status: 429, headers: { "Retry-After": String(retryAfterSec) } }
      );
    }

    const user = this.findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      this.hitRateLimit(ipKey, 15, 5 * 60_000);
      this.hitRateLimit(acctKey, 10, 5 * 60_000);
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

    this.clearRateLimit(ipKey);
    this.clearRateLimit(acctKey);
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
    clientIp?: string;
  }): Promise<Response> {
    const ip = this.normalizeRateIp(body.clientIp);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) {
      return Response.json(
        { ok: false, message: "Admin email and password are required." },
        { status: 400 }
      );
    }

    const ipKey = `admin_login:ip:${ip}`;
    const acctKey = `admin_login:acct:${email}`;
    const ipCheck = this.checkRateLimit(ipKey, 10);
    const acctCheck = this.checkRateLimit(acctKey, 8);
    if (!ipCheck.allowed || !acctCheck.allowed) {
      const retryAfterSec = Math.max(ipCheck.retryAfterSec, acctCheck.retryAfterSec);
      return Response.json(
        { ok: false, message: `Too many login attempts. Try again in ${retryAfterSec} seconds.` },
        { status: 429, headers: { "Retry-After": String(retryAfterSec) } }
      );
    }

    const user = this.findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      this.hitRateLimit(ipKey, 10, 5 * 60_000);
      this.hitRateLimit(acctKey, 8, 5 * 60_000);
      return Response.json(
        { ok: false, message: "Invalid administrator credentials." },
        { status: 401 }
      );
    }
    if (user.role !== "admin") {
      this.hitRateLimit(ipKey, 10, 5 * 60_000);
      this.hitRateLimit(acctKey, 8, 5 * 60_000);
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

    this.clearRateLimit(ipKey);
    this.clearRateLimit(acctKey);
    const token = await this.issueSession(user.id, "admin");
    return Response.json({
      ok: true,
      message: `Admin session active for ${user.email}.`,
      user: toPublicUser(user),
      token,
    });
  }

  private async handleAdminKeySession(): Promise<Response> {
    if (!this.getSetupState().initialized) {
      return Response.json(
        { ok: false, message: "Initial admin setup must be completed first." },
        { status: 403 }
      );
    }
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
    const devices = this.getUserPublicDevices(userId);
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
    nickname?: string;
  }): Promise<Response> {
    const userId = String(body.userId || "").trim();
    if (!userId || userId === "admin-key") {
      return Response.json(
        { ok: false, message: "Workspace requires a registered user or admin email account." },
        { status: 403 }
      );
    }
    const user = this.findUserById(userId);
    if (!user) {
      return Response.json(
        { ok: false, message: "User account not found." },
        { status: 404 }
      );
    }
    const maxDevices = Number(user.max_devices ?? 5);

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

    const rawNickname =
      typeof body.nickname === "string" && body.nickname.trim()
        ? body.nickname
        : typeof body.name === "string" && body.name.trim()
          ? body.name
          : id;
    const nickCheck = validateDeviceNickname(rawNickname);
    if (!nickCheck.ok) {
      return Response.json({ ok: false, message: nickCheck.message }, { status: 400 });
    }
    const nickname = nickCheck.value;

    if (this.findDuplicateNickname(userId, nickname)) {
      return Response.json(
        {
          ok: false,
          message: `NicknameConflict: Device nickname "${nickname}" is already in use.`,
        },
        { status: 409 }
      );
    }

    const token = `axd_${randomHex(24)}`;
    const tokenHash = await sha256Hex(token);
    const now = new Date().toISOString();
    const name = (body.name && body.name.trim()) || nickname;

    this.ctx.storage.sql.exec(
      `INSERT INTO devices (id, user_id, name, nickname, token_hash, status, paused, created_at)
       VALUES (?, ?, ?, ?, ?, 'offline', 0, ?)`,
      id,
      userId,
      name,
      nickname,
      tokenHash,
      now
    );

    const created = this.findDevice(id)!;
    return Response.json(
      {
        ok: true,
        message: `Device '${nickname}' registered.`,
        device: toPublicDevice(created, false),
        token,
        device_token: token,
      },
      { status: 201 }
    );
  }

  private updateDeviceNickname({
    userId,
    deviceId,
    nickname,
  }: {
    userId: string;
    deviceId: string;
    nickname: unknown;
  }): { ok: true; device: PublicDevice; message: string } | { ok: false; status: number; message: string } {
    const row = this.findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return { ok: false, status: 404, message: `Device '${deviceId}' not found.` };
    }

    const check = validateDeviceNickname(nickname);
    if (!check.ok) {
      return { ok: false, status: 400, message: check.message };
    }

    if (this.findDuplicateNickname(userId, check.value, deviceId)) {
      return {
        ok: false,
        status: 409,
        message: `NicknameConflict: Device nickname "${check.value}" is already in use.`,
      };
    }

    this.ctx.storage.sql.exec(
      `UPDATE devices SET nickname = ?, name = ? WHERE id = ? AND user_id = ?`,
      check.value,
      check.value,
      deviceId,
      userId
    );

    const updated = this.findDevice(deviceId)!;
    return {
      ok: true,
      message: `Nickname saved: "${check.value}"`,
      device: toPublicDevice(updated, this.isDeviceLiveOnline(updated)),
    };
  }

  private handleUserUpdateDevice(
    userId: string,
    deviceId: string,
    body: { nickname?: string; paused?: boolean }
  ): Response {
    const row = this.findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return Response.json(
        { ok: false, message: `Device '${deviceId}' not found.` },
        { status: 404 }
      );
    }

    if (body.nickname === undefined && typeof body.paused !== "boolean") {
      return Response.json(
        { ok: false, message: "Provide 'nickname' or 'paused' to update the device." },
        { status: 400 }
      );
    }

    let message = `Device '${deviceId}' updated.`;

    if (body.nickname !== undefined) {
      const nickRes = this.updateDeviceNickname({
        userId,
        deviceId,
        nickname: body.nickname,
      });
      if (!nickRes.ok) {
        return Response.json({ ok: false, message: nickRes.message }, { status: nickRes.status });
      }
      message = nickRes.message;
    }

    if (typeof body.paused === "boolean") {
      const pauseRes = this.handleUserTogglePause(userId, deviceId, body.paused);
      if (!pauseRes.ok) return pauseRes;
      if (body.nickname === undefined) {
        return pauseRes;
      }
    }

    const updated = this.findDevice(deviceId)!;
    return Response.json({
      ok: true,
      message,
      device: toPublicDevice(updated, this.isDeviceLiveOnline(updated)),
    });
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
      device: toPublicDevice(row, this.isDeviceLiveOnline(row)),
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
    const authSockets = this.getAuthenticatedDeviceSockets(deviceId);
    const hasSocket = authSockets.length > 0;
    const nextStatus = nextPaused ? "paused" : hasSocket ? "online" : "offline";

    this.ctx.storage.sql.exec(
      `UPDATE devices SET paused = ?, status = ? WHERE id = ? AND user_id = ?`,
      nextPaused ? 1 : 0,
      nextStatus,
      deviceId,
      userId
    );

    for (const ws of authSockets) {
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
          .exec<CommandLogRow & { current_nickname?: string | null }>(
            `SELECT l.*, d.nickname AS current_nickname
             FROM command_logs l
             LEFT JOIN devices d ON d.id = l.device_id
             WHERE l.user_id = ? AND l.device_id = ?
             ORDER BY l.id DESC LIMIT ?`,
            userId,
            deviceId,
            limit
          )
          .toArray()
      : this.ctx.storage.sql
          .exec<CommandLogRow & { current_nickname?: string | null }>(
            `SELECT l.*, d.nickname AS current_nickname
             FROM command_logs l
             LEFT JOIN devices d ON d.id = l.device_id
             WHERE l.user_id = ?
             ORDER BY l.id DESC LIMIT ?`,
            userId,
            limit
          )
          .toArray();

    return Response.json({
      ok: true,
      message: `${rows.length} log entry(ies) loaded.`,
      logs: rows.map((r) => {
        const nickname = r.current_nickname || r.device_nickname || r.device_id;
        return {
          id: r.id,
          time: r.created_at,
          created_at: r.created_at,
          deviceId: r.device_id,
          device_id: r.device_id,
          deviceNickname: nickname,
          device_nickname: nickname,
          tool: r.tool_name,
          tool_name: r.tool_name,
          command: r.summary || r.tool_name,
          summary: r.summary,
          status: r.status,
          ok: r.status === "ok",
          duration_ms: r.duration_ms,
          error_message: r.error_message ?? null,
          message: r.error_message || (r.status === "ok" ? "Completed." : r.status),
          output: r.output || r.error_message || "",
        };
      }),
    });
  }

  private async handleHubToolCall(body: {
    userId?: string;
    device?: string;
    tool?: string;
    args?: Record<string, unknown>;
  }): Promise<Response> {
    const userId = String(body.userId || "").trim();
    const tool = String(body.tool || "").trim();
    if (!userId || !tool) {
      return Response.json(
        { ok: false, message: "userId and tool are required." },
        { status: 400 }
      );
    }

    let resolved: PublicDevice;
    try {
      resolved = this.resolveUserDevice(userId, body.device);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status = message.startsWith("DeviceNotFound:")
        ? 404
        : message.startsWith("DeviceUnavailable:")
          ? 503
          : 400;
      return Response.json({ ok: false, message }, { status });
    }

    return await this.handleToolCall(userId, resolved.id, tool, body.args || {}, false);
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
    if (
      tool === "write_file" &&
      args.content === undefined &&
      args.content_base64 === undefined
    ) {
      return Response.json(
        { ok: false, message: "Either 'content' or 'content_base64' is required." },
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
    const deviceNickname = (row.nickname || row.name || row.id).trim();
    const summary =
      tool === "execute_command"
        ? String(args.command || "")
        : `${tool} ${JSON.stringify(args)}`.slice(0, 180);

    if (row.paused === 1) {
      const msg = `Device '${deviceNickname}' is paused.`;
      this.writeLog(
        logUserId,
        deviceId,
        tool,
        summary,
        "rejected",
        Date.now() - started,
        msg,
        msg,
        deviceNickname
      );
      return Response.json(
        { ok: false, message: msg, device_id: deviceId, device_nickname: deviceNickname },
        { status: 423 }
      );
    }

    if (tool === "get_system_info" && !this.isDeviceLiveOnline(row)) {
      const hasTelemetry = row.last_seen !== null;
      const msg = hasTelemetry
        ? `Device '${deviceId}' is offline; returning last recorded telemetry.`
        : `Device '${deviceId}' is offline.`;
      const offlineData = {
        os_info: row.os_info,
        hostname: row.hostname ?? null,
        cpu_percent: row.cpu_percent,
        cpu_count: row.cpu_count ?? null,
        ram_percent: row.ram_percent,
        ram_used_mb: row.ram_used_mb,
        ram_total_mb: row.ram_total_mb,
        disk_total_gb: row.disk_total_gb ?? null,
        disk_free_gb: row.disk_free_gb ?? null,
        uptime_sec: row.uptime_sec ?? null,
        agent_state: "offline",
      };
      this.writeLog(
        logUserId,
        deviceId,
        tool,
        summary,
        hasTelemetry ? "ok" : "error",
        Date.now() - started,
        hasTelemetry ? null : msg,
        hasTelemetry ? JSON.stringify(offlineData) : msg,
        deviceNickname
      );
      return Response.json(
        {
          ok: hasTelemetry,
          message: msg,
          device_id: deviceId,
          device_nickname: deviceNickname,
          data: offlineData,
        },
        { status: hasTelemetry ? 200 : 503 }
      );
    }

    const guardrails = this.getGuardrailsPayload();
    const requestedTimeout = Number(args.timeout_sec);
    const effectiveTimeoutSec =
      Number.isFinite(requestedTimeout) && requestedTimeout > 0
        ? Math.min(Math.max(Math.round(requestedTimeout), 1), 30)
        : guardrails.default_timeout_sec;
    const forwardedArgs =
      tool === "execute_command" ? { ...args, timeout_sec: effectiveTimeoutSec } : args;
    const dispatchTimeoutMs = effectiveTimeoutSec * 1000 + 3000;

    const requestId = crypto.randomUUID();
    const res = await this.dispatchToAgent(
      deviceId,
      requestId,
      {
        type: "tool_request",
        request_id: requestId,
        tool,
        args: forwardedArgs,
      },
      dispatchTimeoutMs || DEFAULT_TIMEOUT_MS
    );

    if (
      tool === "get_system_info" &&
      res.ok &&
      res.result &&
      typeof res.result === "object"
    ) {
      const info = res.result as Record<string, unknown>;
      const hostname =
        typeof info.hostname === "string" && info.hostname.trim() ? info.hostname.trim() : null;
      const osInfo =
        typeof info.os_info === "string" && info.os_info.trim() ? info.os_info.trim() : null;
      const cpu = typeof info.cpu_percent === "number" ? info.cpu_percent : null;
      const cpuCount =
        typeof info.cpu_count === "number" && Number.isFinite(info.cpu_count)
          ? Math.round(info.cpu_count)
          : null;
      const ram = typeof info.ram_percent === "number" ? info.ram_percent : null;
      const ramUsed = typeof info.ram_used_mb === "number" ? info.ram_used_mb : null;
      const ramTotal = typeof info.ram_total_mb === "number" ? info.ram_total_mb : null;
      const diskTotal = typeof info.disk_total_gb === "number" ? info.disk_total_gb : null;
      const diskFree = typeof info.disk_free_gb === "number" ? info.disk_free_gb : null;
      const uptimeSec = typeof info.uptime_sec === "number" ? info.uptime_sec : null;
      this.ctx.storage.sql.exec(
        `UPDATE devices
         SET hostname = COALESCE(?, hostname),
             os_info = COALESCE(?, os_info),
             cpu_percent = COALESCE(?, cpu_percent),
             cpu_count = COALESCE(?, cpu_count),
             ram_percent = COALESCE(?, ram_percent),
             ram_used_mb = COALESCE(?, ram_used_mb),
             ram_total_mb = COALESCE(?, ram_total_mb),
             disk_total_gb = COALESCE(?, disk_total_gb),
             disk_free_gb = COALESCE(?, disk_free_gb),
             uptime_sec = COALESCE(?, uptime_sec)
         WHERE id = ?`,
        hostname,
        osInfo,
        cpu,
        cpuCount,
        ram,
        ramUsed,
        ramTotal,
        diskTotal,
        diskFree,
        uptimeSec,
        deviceId
      );
    }

    const logStatus: "ok" | "error" | "timeout" = res.ok
      ? "ok"
      : res.timedOut
        ? "timeout"
        : "error";

    const outputText = formatToolOutput(res.result, res.output) ?? (res.ok ? null : res.message);

    this.writeLog(
      logUserId,
      deviceId,
      tool,
      summary,
      logStatus,
      Date.now() - started,
      res.ok ? null : res.message,
      outputText,
      deviceNickname
    );

    const status = res.ok ? 200 : res.timedOut ? 504 : 502;
    return Response.json(
      {
        ok: res.ok,
        message: res.message,
        device_id: deviceId,
        device_nickname: deviceNickname,
        data:
          res.result ??
          (res.output !== undefined
            ? { output: res.output }
            : outputText !== null
              ? { output: outputText }
              : undefined),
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

    if (files.length > MAX_FILES_PER_BATCH) {
      return Response.json(
        { ok: false, message: `Max ${MAX_FILES_PER_BATCH} files allowed per batch.` },
        { status: 400 }
      );
    }

    let totalDecodedBytes = 0;
    for (const file of files) {
      const b64 = String(file?.data || "").trim();
      const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
      const approxBytes = Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
      if (approxBytes > MAX_FILE_BYTES) {
        return Response.json(
          { ok: false, message: `File '${file?.name || "upload"}' exceeds the 5 MB transfer limit.` },
          { status: 413 }
        );
      }
      totalDecodedBytes += approxBytes;
    }
    if (totalDecodedBytes > MAX_BATCH_BYTES) {
      return Response.json(
        { ok: false, message: "Total upload batch exceeds the 10 MB transfer limit." },
        { status: 413 }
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
      this.writeLog(userId, deviceId, "file_chunk", `${files.length} file(s)`, "rejected", 0, msg, msg);
      return Response.json({ ok: false, message: msg }, { status: 423 });
    }

    if (this.getAuthenticatedDeviceSockets(deviceId).length === 0) {
      const msg = `Device '${deviceId}' is offline.`;
      this.writeLog(userId, deviceId, "file_chunk", `${files.length} file(s)`, "error", 0, msg, msg);
      return Response.json({ ok: false, message: msg }, { status: 503 });
    }

    const results: Array<{ name: string; ok: boolean; message: string; sha256?: string }> = [];

    for (const file of files) {
      const started = Date.now();
      const b64 = String(file.data || "");
      let fileSha256 = "";
      try {
        const rawBytes = base64ToBytes(b64);
        if (rawBytes.byteLength > MAX_FILE_BYTES) {
          return Response.json(
            { ok: false, message: `File '${file.name}' exceeds the 5 MB transfer limit.` },
            { status: 413 }
          );
        }
        fileSha256 = await sha256BytesHex(rawBytes);
      } catch {
        return Response.json(
          { ok: false, message: `Invalid base64 payload for '${file.name}'.` },
          { status: 400 }
        );
      }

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
            multi_file: files.length > 1,
            op: "push",
            data: chunkData,
            ...(seq === totalChunks - 1 ? { sha256: fileSha256 } : {}),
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
        fileOk ? null : fileMsg,
        fileMsg
      );
      results.push({ name: file.name, ok: fileOk, message: fileMsg, sha256: fileSha256 });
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

  private async handlePullFile(body: {
    userId?: string;
    deviceId?: string;
    remotePath?: string;
  }): Promise<Response> {
    const started = Date.now();
    const userId = String(body.userId || "").trim();
    const deviceId = String(body.deviceId || "").trim();
    const remotePath = String(body.remotePath || "").trim();

    if (!deviceId || !remotePath) {
      return Response.json(
        { ok: false, message: "deviceId and remotePath are required." },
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

    if (row.paused === 1 || row.status === "paused") {
      const msg = `Device '${deviceId}' is paused.`;
      this.writeLog(userId, deviceId, "file_pull", remotePath, "rejected", 0, msg, msg);
      return Response.json({ ok: false, message: msg }, { status: 423 });
    }

    if (this.getAuthenticatedDeviceSockets(deviceId).length === 0) {
      const msg = `Device '${deviceId}' is offline.`;
      this.writeLog(userId, deviceId, "file_pull", remotePath, "error", 0, msg, msg);
      return Response.json({ ok: false, message: msg }, { status: 503 });
    }

    const transferId = crypto.randomUUID();
    const firstAckId = `${transferId}:0`;
    const firstRes = await this.dispatchToAgent(
      deviceId,
      firstAckId,
      {
        type: "file_chunk",
        op: "pull",
        transfer_id: transferId,
        request_id: firstAckId,
        seq: 0,
        remote_path: remotePath,
        chunk_size: CHUNK_CHAR_SIZE,
      },
      DEFAULT_TIMEOUT_MS
    );

    if (!firstRes.ok) {
      const status = firstRes.timedOut ? 504 : 502;
      this.writeLog(
        userId,
        deviceId,
        "file_pull",
        remotePath,
        firstRes.timedOut ? "timeout" : "error",
        Date.now() - started,
        firstRes.message,
        firstRes.message
      );
      return Response.json({ ok: false, message: firstRes.message }, { status });
    }

    const firstMeta = (firstRes.result && typeof firstRes.result === "object"
      ? firstRes.result
      : {}) as Record<string, unknown>;
    const totalChunks = Math.max(1, Number(firstMeta.total || 1));
    const chunks: string[] = [String(firstMeta.data || "")];

    for (let seq = 1; seq < totalChunks; seq++) {
      const ackId = `${transferId}:${seq}`;
      const chunkRes = await this.dispatchToAgent(
        deviceId,
        ackId,
        {
          type: "file_chunk",
          op: "pull",
          transfer_id: transferId,
          request_id: ackId,
          seq,
          remote_path: remotePath,
          chunk_size: CHUNK_CHAR_SIZE,
        },
        DEFAULT_TIMEOUT_MS
      );
      if (!chunkRes.ok) {
        const status = chunkRes.timedOut ? 504 : 502;
        this.writeLog(
          userId,
          deviceId,
          "file_pull",
          remotePath,
          chunkRes.timedOut ? "timeout" : "error",
          Date.now() - started,
          chunkRes.message,
          chunkRes.message
        );
        return Response.json({ ok: false, message: chunkRes.message }, { status });
      }
      const chunkMeta = (chunkRes.result && typeof chunkRes.result === "object"
        ? chunkRes.result
        : {}) as Record<string, unknown>;
      chunks.push(String(chunkMeta.data || ""));
    }

    const fullB64 = chunks.join("");
    let rawBytes: Uint8Array<ArrayBuffer>;
    try {
      rawBytes = base64ToBytes(fullB64);
    } catch {
      const msg = "FileCorruptError: Invalid base64 data returned from desktop agent.";
      this.writeLog(userId, deviceId, "file_pull", remotePath, "error", Date.now() - started, msg, msg);
      return Response.json({ ok: false, message: msg }, { status: 502 });
    }

    if (rawBytes.byteLength > MAX_FILE_BYTES) {
      const msg = `File exceeds the 5 MB pull limit (${rawBytes.byteLength} bytes).`;
      this.writeLog(userId, deviceId, "file_pull", remotePath, "error", Date.now() - started, msg, msg);
      return Response.json({ ok: false, message: msg }, { status: 413 });
    }

    const actualSha256 = (await sha256BytesHex(rawBytes)).toLowerCase();
    const expectedSha256 = String(firstMeta.sha256 || "").trim().toLowerCase();
    if (expectedSha256 && actualSha256 !== expectedSha256) {
      const msg = `FileCorruptError: SHA-256 checksum mismatch (expected ${expectedSha256}, got ${actualSha256}).`;
      this.writeLog(userId, deviceId, "file_pull", remotePath, "error", Date.now() - started, msg, msg);
      return Response.json({ ok: false, message: msg }, { status: 502 });
    }

    const fileName =
      String(firstMeta.name || "").trim() ||
      remotePath.split(/[\\/]/).filter(Boolean).pop() ||
      "download.bin";
    const resolvedPath = String(firstMeta.path || remotePath);
    const okMessage = firstRes.message || `Pulled ${fileName} (${rawBytes.byteLength} bytes).`;

    this.writeLog(
      userId,
      deviceId,
      "file_pull",
      `${resolvedPath} (${rawBytes.byteLength} B)`,
      "ok",
      Date.now() - started,
      null,
      okMessage
    );

    return Response.json({
      ok: true,
      message: okMessage,
      name: fileName,
      path: resolvedPath,
      size: rawBytes.byteLength,
      sha256: actualSha256,
      data: fullB64,
    });
  }

  // ---------------------------------------------------------------------------
  // Admin Handlers
  // ---------------------------------------------------------------------------

  private handleAdminStats(): Response {
    const totalUsers =
      this.ctx.storage.sql.exec<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM users`).toArray()[0]
        ?.cnt ?? 0;
    const deviceRows = this.ctx.storage.sql
      .exec<Pick<DeviceRow, "id" | "paused" | "last_seen" | "status">>(
        `SELECT id, paused, last_seen, status FROM devices`
      )
      .toArray();
    let activeAgents = 0;
    let degradedAgents = 0;
    for (const d of deviceRows) {
      if (this.isDeviceLiveOnline(d)) {
        activeAgents += 1;
        if (d.status === "degraded") {
          degradedAgents += 1;
        }
      }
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
        system_health: degradedAgents > 0 ? "degraded" : "healthy",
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

  private async handleAdminUpdateUser(
    targetId: string,
    body: {
      status?: string;
      max_devices?: number;
      role?: string;
      password?: string;
      actorId?: string;
    }
  ): Promise<Response> {
    let nextPasswordHash: string | null = null;
    if (body.password !== undefined && String(body.password).length > 0) {
      const pw = String(body.password);
      if (pw.length < 8 || pw.length > 128) {
        return Response.json(
          { ok: false, message: "Password must be between 8 and 128 characters." },
          { status: 400 }
        );
      }
      nextPasswordHash = await hashPassword(pw);
    }

    let validationError: string | null = null;
    let notFound = false;

    this.ctx.storage.transactionSync(() => {
      const target = this.findUserById(targetId);
      if (!target) {
        notFound = true;
        return;
      }

      const nextStatus =
        body.status === "active" || body.status === "suspended" ? body.status : target.status;
      const nextRole =
        body.role === "user" || body.role === "admin" ? body.role : target.role;

      if (body.status !== undefined && body.status !== "active" && body.status !== "suspended") {
        validationError = "Status must be active or suspended.";
        return;
      }
      if (body.role !== undefined && body.role !== "user" && body.role !== "admin") {
        validationError = "Role must be admin or user.";
        return;
      }
      if (body.max_devices !== undefined) {
        const parsedMax = Number(body.max_devices);
        if (!Number.isFinite(parsedMax) || parsedMax < 0 || parsedMax > 500) {
          validationError = "max_devices must be between 0 and 500.";
          return;
        }
      }

      const isSelf = Boolean(body.actorId && body.actorId === target.id);
      if (isSelf && (nextStatus !== "active" || nextRole !== "admin")) {
        validationError = "You cannot disable or demote your own active admin account.";
        return;
      }

      const activeAdmins =
        this.ctx.storage.sql
          .exec<{ count: number }>(
            `SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND status = 'active'`
          )
          .toArray()[0]?.count ?? 0;

      const losingActiveAdmin =
        target.role === "admin" &&
        target.status === "active" &&
        (nextStatus !== "active" || nextRole !== "admin");

      if (losingActiveAdmin && activeAdmins <= 1) {
        validationError = "At least one active admin account must remain.";
        return;
      }

      if (body.status === "active" || body.status === "suspended") {
        this.ctx.storage.sql.exec(`UPDATE users SET status = ? WHERE id = ?`, body.status, targetId);
        if (body.status === "suspended") {
          this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE user_id = ?`, targetId);
          this.ctx.storage.sql.exec(`DELETE FROM oauth_tokens WHERE user_id = ?`, targetId);
        }
      }

      if (body.max_devices !== undefined) {
        this.ctx.storage.sql.exec(
          `UPDATE users SET max_devices = ? WHERE id = ?`,
          Math.floor(Number(body.max_devices)),
          targetId
        );
      }

      if (body.role === "user" || body.role === "admin") {
        this.ctx.storage.sql.exec(`UPDATE users SET role = ? WHERE id = ?`, body.role, targetId);
      }

      if (nextPasswordHash) {
        this.ctx.storage.sql.exec(
          `UPDATE users SET password_hash = ? WHERE id = ?`,
          nextPasswordHash,
          targetId
        );
      }
    });

    if (notFound) {
      return Response.json({ ok: false, message: "User not found." }, { status: 404 });
    }
    if (validationError) {
      return Response.json({ ok: false, message: validationError }, { status: 400 });
    }

    if (body.status === "suspended") {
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

    const updated = this.findUserById(targetId)!;
    return Response.json({
      ok: true,
      message: `Updated user ${updated.email}.`,
      user: toPublicUser(updated),
    });
  }

  private async handleAdminCreateUser(body: {
    name?: string;
    email?: string;
    password?: string;
    role?: string;
    max_devices?: number;
  }): Promise<Response> {
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const role = body.role === "admin" ? "admin" : body.role === undefined || body.role === "user" ? "user" : "";
    const maxDevicesRaw = body.max_devices !== undefined ? Number(body.max_devices) : 5;
    const maxDevices = Number.isFinite(maxDevicesRaw)
      ? Math.max(0, Math.min(500, Math.floor(maxDevicesRaw)))
      : 5;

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
        { ok: false, message: "Password must be between 8 and 128 characters." },
        { status: 400 }
      );
    }
    if (!role) {
      return Response.json(
        { ok: false, message: "Role must be admin or user." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(password);
    const id = `usr_${randomHex(8)}`;
    const now = new Date().toISOString();

    let duplicate = false;
    this.ctx.storage.transactionSync(() => {
      if (this.findUserByEmail(email)) {
        duplicate = true;
        return;
      }
      this.ctx.storage.sql.exec(
        `INSERT INTO users (id, name, email, password_hash, role, status, max_devices, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
        id,
        name,
        email,
        passwordHash,
        role,
        maxDevices,
        now
      );
    });

    if (duplicate) {
      return Response.json(
        { ok: false, message: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const created = this.findUserById(id)!;
    return Response.json(
      {
        ok: true,
        message: `Created ${role} account for ${created.email}.`,
        user: toPublicUser(created, 0),
      },
      { status: 201 }
    );
  }

  private handleAdminDeleteUser(targetId: string, body: { actorId?: string }): Response {
    let notFound = false;
    let validationError: string | null = null;
    let deletedEmail = "";
    let ownedDeviceIds: string[] = [];

    this.ctx.storage.transactionSync(() => {
      const target = this.findUserById(targetId);
      if (!target) {
        notFound = true;
        return;
      }
      if (body.actorId && body.actorId === target.id) {
        validationError = "You cannot delete your own active admin account.";
        return;
      }
      if (target.role === "admin" && target.status === "active") {
        const activeAdmins =
          this.ctx.storage.sql
            .exec<{ count: number }>(
              `SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND status = 'active'`
            )
            .toArray()[0]?.count ?? 0;
        if (activeAdmins <= 1) {
          validationError = "At least one active admin account must remain.";
          return;
        }
      }

      deletedEmail = target.email;
      ownedDeviceIds = this.ctx.storage.sql
        .exec<{ id: string }>(`SELECT id FROM devices WHERE user_id = ?`, targetId)
        .toArray()
        .map((r) => r.id);

      this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE user_id = ?`, targetId);
      this.ctx.storage.sql.exec(`DELETE FROM oauth_tokens WHERE user_id = ?`, targetId);
      this.ctx.storage.sql.exec(`DELETE FROM mcp_clients WHERE user_id = ?`, targetId);
      this.ctx.storage.sql.exec(`DELETE FROM command_logs WHERE user_id = ?`, targetId);
      this.ctx.storage.sql.exec(`DELETE FROM devices WHERE user_id = ?`, targetId);
      this.ctx.storage.sql.exec(`DELETE FROM users WHERE id = ?`, targetId);
    });

    if (notFound) {
      return Response.json({ ok: false, message: "User not found." }, { status: 404 });
    }
    if (validationError) {
      return Response.json({ ok: false, message: validationError }, { status: 400 });
    }

    for (const devId of ownedDeviceIds) {
      for (const ws of this.getDeviceSockets(devId)) {
        try {
          ws.close(4003, "User deleted by administrator");
        } catch {
          /* ignore */
        }
      }
    }

    return Response.json({
      ok: true,
      message: `Deleted user ${deletedEmail}.`,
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
      toPublicDevice(row, this.isDeviceLiveOnline(row), row.owner_email)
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
    const allSockets = this.getDeviceSockets(deviceId);
    const authSockets = this.getAuthenticatedDeviceSockets(deviceId);

    if (nextPaused) {
      for (const ws of allSockets) {
        try {
          ws.send(
            JSON.stringify({
              type: "control",
              action: "pause",
              reason: "Force disconnected by administrator",
            })
          );
          ws.close(4002, "Force disconnected by administrator");
        } catch {
          /* ignore */
        }
      }
    } else {
      for (const ws of authSockets) {
        try {
          ws.send(JSON.stringify({ type: "control", action: "resume" }));
        } catch {
          /* ignore */
        }
      }
    }

    const hasLiveSocket = !nextPaused && authSockets.length > 0;
    this.ctx.storage.sql.exec(
      `UPDATE devices SET paused = ?, status = ? WHERE id = ?`,
      nextPaused ? 1 : 0,
      nextPaused ? "paused" : hasLiveSocket ? "online" : "offline",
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
      device: toPublicDevice(updated, hasLiveSocket),
    });
  }

  private handleAdminListLogs(limit: number): Response {
    const rows = this.ctx.storage.sql
      .exec<CommandLogRow & { owner_email?: string; current_nickname?: string | null }>(
        `SELECT l.*, u.email AS owner_email, d.nickname AS current_nickname
         FROM command_logs l
         LEFT JOIN users u ON u.id = l.user_id
         LEFT JOIN devices d ON d.id = l.device_id
         ORDER BY l.id DESC LIMIT ?`,
        limit
      )
      .toArray();

    return Response.json({
      ok: true,
      message: `${rows.length} audit log(s) loaded.`,
      logs: rows.map((r) => {
        const nickname = r.current_nickname || r.device_nickname || r.device_id;
        return {
          id: r.id,
          time: r.created_at,
          created_at: r.created_at,
          user_id: r.user_id,
          owner_email: r.owner_email || r.user_id,
          deviceId: r.device_id,
          device_id: r.device_id,
          deviceNickname: nickname,
          device_nickname: nickname,
          tool: r.tool_name,
          tool_name: r.tool_name,
          command: r.summary || r.tool_name,
          summary: r.summary,
          status: r.status,
          ok: r.status === "ok",
          duration_ms: r.duration_ms,
          error_message: r.error_message ?? null,
          message: r.error_message || (r.status === "ok" ? "Completed." : r.status),
          output: r.output || r.error_message || "",
        };
      }),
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
    if (body.default_max_ram !== undefined && body.default_max_ram !== "") {
      const raw = Number(body.default_max_ram);
      const n = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 50), 99) : 85;
      entries.push(["default_max_ram", String(n)]);
    }
    if (body.default_max_cpu !== undefined && body.default_max_cpu !== "") {
      const raw = Number(body.default_max_cpu);
      const n = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 50), 99) : 90;
      entries.push(["default_max_cpu", String(n)]);
    }
    if (body.default_timeout_sec !== undefined && body.default_timeout_sec !== "") {
      const raw = Number(body.default_timeout_sec);
      const n = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 1), 30) : 15;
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

    const guardrails = this.getGuardrailsPayload();
    const broadcastFrame = JSON.stringify({
      type: "control",
      action: "update_guardrails",
      guardrails,
    });
    for (const ws of this.ctx.getWebSockets()) {
      const att = (ws as unknown as CloudflareWebSocket).deserializeAttachment?.() as
        | WsAttachment
        | undefined;
      if (!att?.authenticated) continue;
      try {
        ws.send(broadcastFrame);
      } catch {
        /* ignore */
      }
    }

    return Response.json({
      ok: true,
      message: "Global guardrail settings updated.",
      settings: this.readSettings(),
    });
  }

  // ---------------------------------------------------------------------------
  // Universal Multi-Auth MCP Clients & OAuth 2.0 Server RPC Methods
  // ---------------------------------------------------------------------------

  private findMcpClientById(clientId: string): McpClientRow | null {
    const rows = this.ctx.storage.sql
      .exec<McpClientRow>(`SELECT * FROM mcp_clients WHERE id = ? LIMIT 1`, clientId)
      .toArray();
    return rows[0] ?? null;
  }

  private findMcpClientByOAuthClientId(oauthClientId: string): McpClientRow | null {
    const rows = this.ctx.storage.sql
      .exec<McpClientRow>(
        `SELECT * FROM mcp_clients WHERE oauth_client_id = ? LIMIT 1`,
        oauthClientId
      )
      .toArray();
    return rows[0] ?? null;
  }

  private touchMcpClientLastUsed(clientId: string): void {
    this.ctx.storage.sql.exec(
      `UPDATE mcp_clients SET last_used_at = ? WHERE id = ?`,
      new Date().toISOString(),
      clientId
    );
  }

  private async createMcpClient(body: {
    userId?: string;
    name?: string;
    authMode?: string;
    auth_mode?: string;
    authType?: string;
    auth_type?: string;
    redirectUris?: unknown;
    redirect_uris?: unknown;
    origin?: string;
  }): Promise<Response> {
    const userId = String(body.userId || "").trim();
    const user = this.findUserById(userId);
    if (!user) {
      return Response.json({ ok: false, message: "User account not found." }, { status: 404 });
    }
    if (user.status !== "active") {
      return Response.json({ ok: false, message: "User account is suspended." }, { status: 403 });
    }

    const name = String(body.name || "").trim();
    if (name.length < 2 || name.length > 64) {
      return Response.json(
        { ok: false, message: "Client name must be between 2 and 64 characters." },
        { status: 400 }
      );
    }

    const rawMode = String(body.authMode || body.auth_mode || "no_auth").trim();
    if (rawMode !== "no_auth" && rawMode !== "auth") {
      return Response.json(
        { ok: false, message: "authMode must be 'no_auth' or 'auth'." },
        { status: 400 }
      );
    }
    const authMode: McpAuthMode = rawMode;

    let authType: McpAuthType = "none";
    if (authMode === "auth") {
      const candidate = String(body.authType || body.auth_type || "bearer").trim();
      if (!["bearer", "oauth2", "api_key", "query_token"].includes(candidate)) {
        return Response.json(
          { ok: false, message: "authType must be bearer, oauth2, api_key, or query_token." },
          { status: 400 }
        );
      }
      authType = candidate as McpAuthType;
    }

    let redirectUris: string[] = [];
    if (authType === "oauth2") {
      const parsed = parseRedirectUris(
        body.redirectUris !== undefined ? body.redirectUris : body.redirect_uris
      );
      if (!parsed.ok) {
        return Response.json({ ok: false, message: parsed.message }, { status: 400 });
      }
      redirectUris = parsed.uris;
    }

    const id = `cli_${randomHex(6)}`;
    const oauthClientId = authType === "oauth2" ? `axc_${randomHex(12)}` : null;
    const rawSecret = generateMcpSecret(authMode, authType);
    const secretHash = await sha256Hex(rawSecret);
    const secretPrefix = rawSecret.slice(0, 8);
    const now = new Date().toISOString();

    this.ctx.storage.sql.exec(
      `INSERT INTO mcp_clients (
         id, user_id, name, auth_mode, auth_type, secret_hash, secret_prefix,
         oauth_client_id, redirect_uris, status, last_used_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, ?)`,
      id,
      userId,
      name,
      authMode,
      authType,
      secretHash,
      secretPrefix,
      oauthClientId,
      authType === "oauth2" ? JSON.stringify(redirectUris) : null,
      now
    );

    const created = this.findMcpClientById(id)!;
    const endpointUrl = buildMcpClientEndpoint(body.origin || "", id, authMode, authType, rawSecret);

    return Response.json(
      {
        ok: true,
        message: `MCP client "${name}" created.`,
        client: toPublicMcpClient(created),
        rawSecret,
        endpointUrl,
      },
      { status: 201 }
    );
  }

  private listMcpClients({ userId }: { userId: string }): Response {
    const cleanUserId = String(userId || "").trim();
    if (!cleanUserId) {
      return Response.json({ ok: false, message: "User authentication required." }, { status: 401 });
    }
    const rows = this.ctx.storage.sql
      .exec<McpClientRow>(
        `SELECT * FROM mcp_clients WHERE user_id = ? ORDER BY created_at DESC`,
        cleanUserId
      )
      .toArray();
    const clients = rows.map(toPublicMcpClient);
    return Response.json({
      ok: true,
      message: `${clients.length} MCP client(s) loaded.`,
      clients,
    });
  }

  private async rotateMcpClientSecret({
    userId,
    clientId,
    origin,
  }: {
    userId: string;
    clientId: string;
    origin: string;
  }): Promise<Response> {
    const row = this.findMcpClientById(clientId);
    if (!row || row.user_id !== userId) {
      return Response.json({ ok: false, message: `MCP client '${clientId}' not found.` }, { status: 404 });
    }
    const rawSecret = generateMcpSecret(row.auth_mode, row.auth_type);
    const secretHash = await sha256Hex(rawSecret);
    const secretPrefix = rawSecret.slice(0, 8);

    this.ctx.storage.sql.exec(
      `UPDATE mcp_clients SET secret_hash = ?, secret_prefix = ?, status = 'active' WHERE id = ? AND user_id = ?`,
      secretHash,
      secretPrefix,
      clientId,
      userId
    );
    if (row.oauth_client_id) {
      this.ctx.storage.sql.exec(
        `DELETE FROM oauth_tokens WHERE client_id = ?`,
        row.oauth_client_id
      );
    }

    const updated = this.findMcpClientById(clientId)!;
    const endpointUrl = buildMcpClientEndpoint(
      origin,
      clientId,
      updated.auth_mode,
      updated.auth_type,
      rawSecret
    );
    return Response.json({
      ok: true,
      message: `Secret rotated for "${updated.name}".`,
      client: toPublicMcpClient(updated),
      rawSecret,
      endpointUrl,
    });
  }

  private toggleMcpClientStatus({
    userId,
    clientId,
    status,
    name,
  }: {
    userId: string;
    clientId: string;
    status?: "active" | "revoked";
    name?: string;
  }): Response {
    const row = this.findMcpClientById(clientId);
    if (!row || row.user_id !== userId) {
      return Response.json({ ok: false, message: `MCP client '${clientId}' not found.` }, { status: 404 });
    }

    let nextName = row.name;
    if (name !== undefined) {
      const cleanName = String(name || "").trim();
      if (cleanName.length < 2 || cleanName.length > 64) {
        return Response.json(
          { ok: false, message: "Client name must be between 2 and 64 characters." },
          { status: 400 }
        );
      }
      nextName = cleanName;
    }

    const nextStatus: "active" | "revoked" =
      status === "active" || status === "revoked"
        ? status
        : row.status === "active"
          ? "revoked"
          : "active";

    this.ctx.storage.sql.exec(
      `UPDATE mcp_clients SET name = ?, status = ? WHERE id = ? AND user_id = ?`,
      nextName,
      nextStatus,
      clientId,
      userId
    );

    if (nextStatus === "revoked" && row.oauth_client_id) {
      this.ctx.storage.sql.exec(
        `DELETE FROM oauth_tokens WHERE client_id = ?`,
        row.oauth_client_id
      );
    }

    const updated = this.findMcpClientById(clientId)!;
    const msg =
      name !== undefined && status === undefined
        ? `MCP client renamed to "${updated.name}".`
        : nextStatus === "revoked"
          ? `MCP client "${updated.name}" revoked.`
          : `MCP client "${updated.name}" enabled.`;
    return Response.json({
      ok: true,
      message: msg,
      client: toPublicMcpClient(updated),
    });
  }

  private deleteMcpClient({ userId, clientId }: { userId: string; clientId: string }): Response {
    const row = this.findMcpClientById(clientId);
    if (!row || row.user_id !== userId) {
      return Response.json({ ok: false, message: `MCP client '${clientId}' not found.` }, { status: 404 });
    }
    if (row.oauth_client_id) {
      this.ctx.storage.sql.exec(
        `DELETE FROM oauth_tokens WHERE client_id = ?`,
        row.oauth_client_id
      );
    }
    this.ctx.storage.sql.exec(
      `DELETE FROM mcp_clients WHERE id = ? AND user_id = ?`,
      clientId,
      userId
    );
    return Response.json({
      ok: true,
      message: `MCP client "${row.name}" deleted.`,
    });
  }

  private async authenticateMcpRequest(body: {
    method?: string;
    clientId?: string;
    secretSlug?: string;
    bearerToken?: string;
    apiKey?: string;
    queryToken?: string;
  }): Promise<Response> {
    const nowMs = Date.now();
    const clientId = String(body.clientId || "").trim();
    const secretSlug = String(body.secretSlug || "").trim();
    const bearerToken = String(body.bearerToken || "").trim();
    const apiKey = String(body.apiKey || "").trim();
    const queryToken = String(body.queryToken || "").trim();

    // 1. No-Auth isolated secret path: /mcp/c/:clientId/:secretSlug
    if (clientId || secretSlug) {
      if (!clientId || !secretSlug) {
        return Response.json(
          { ok: false, message: "Invalid No-Auth MCP client URL." },
          { status: 401 }
        );
      }
      const row = this.findMcpClientById(clientId);
      if (!row || row.auth_mode !== "no_auth") {
        return Response.json({ ok: false, message: "Invalid MCP client." }, { status: 401 });
      }
      if (row.status !== "active") {
        return Response.json(
          { ok: false, message: `MCP client "${row.name}" is revoked.` },
          { status: 401 }
        );
      }
      const hash = await sha256Hex(secretSlug);
      if (!timingSafeEqualHex(hash, row.secret_hash)) {
        return Response.json({ ok: false, message: "Invalid MCP client secret." }, { status: 401 });
      }
      const user = this.findUserById(row.user_id);
      if (!user || user.status !== "active") {
        return Response.json({ ok: false, message: "Account is suspended." }, { status: 403 });
      }
      this.touchMcpClientLastUsed(row.id);
      return Response.json({
        ok: true,
        userId: user.id,
        clientId: row.id,
        clientName: row.name,
        authType: "none",
      });
    }

    // 2. Authorization: Bearer <token> -> OAuth 2.0 access_token, Bearer client, or legacy personal hub token
    if (bearerToken) {
      const hash = await sha256Hex(bearerToken);

      // 2a. OAuth 2.0 access token
      const oauthRows = this.ctx.storage.sql
        .exec<OAuthTokenRow>(
          `SELECT * FROM oauth_tokens WHERE code_or_token_hash = ? AND kind = 'access_token' LIMIT 1`,
          hash
        )
        .toArray();
      const oauthTok = oauthRows[0];
      if (oauthTok) {
        if (oauthTok.expires_at <= nowMs) {
          this.ctx.storage.sql.exec(
            `DELETE FROM oauth_tokens WHERE code_or_token_hash = ?`,
            hash
          );
          return Response.json(
            { ok: false, message: "OAuth access token expired." },
            { status: 401 }
          );
        }
        const client = this.findMcpClientByOAuthClientId(oauthTok.client_id);
        if (!client || client.status !== "active") {
          return Response.json(
            { ok: false, message: "OAuth client is revoked or deleted." },
            { status: 401 }
          );
        }
        const user = this.findUserById(oauthTok.user_id);
        if (!user || user.status !== "active") {
          return Response.json({ ok: false, message: "Account is suspended." }, { status: 403 });
        }
        this.touchMcpClientLastUsed(client.id);
        return Response.json({
          ok: true,
          userId: user.id,
          clientId: client.id,
          clientName: client.name,
          authType: "oauth2",
        });
      }

      // 2b. Bearer MCP client token
      const bearerRows = this.ctx.storage.sql
        .exec<McpClientRow>(
          `SELECT * FROM mcp_clients WHERE secret_hash = ? AND auth_type = 'bearer' LIMIT 1`,
          hash
        )
        .toArray();
      const bearerClient = bearerRows[0];
      if (bearerClient && timingSafeEqualHex(hash, bearerClient.secret_hash)) {
        if (bearerClient.status !== "active") {
          return Response.json(
            { ok: false, message: `MCP client "${bearerClient.name}" is revoked.` },
            { status: 401 }
          );
        }
        const user = this.findUserById(bearerClient.user_id);
        if (!user || user.status !== "active") {
          return Response.json({ ok: false, message: "Account is suspended." }, { status: 403 });
        }
        this.touchMcpClientLastUsed(bearerClient.id);
        return Response.json({
          ok: true,
          userId: user.id,
          clientId: bearerClient.id,
          clientName: bearerClient.name,
          authType: "bearer",
        });
      }

      // 2c. Legacy personal Unified Hub MCP token fallback
      const legacyUser = this.ctx.storage.sql
        .exec<UserRow>(`SELECT * FROM users WHERE mcp_token_hash = ? LIMIT 1`, hash)
        .toArray()[0];
      if (legacyUser && legacyUser.mcp_token_hash && timingSafeEqualHex(hash, legacyUser.mcp_token_hash)) {
        if (legacyUser.status !== "active") {
          return Response.json({ ok: false, message: "Account is suspended." }, { status: 403 });
        }
        return Response.json({
          ok: true,
          userId: legacyUser.id,
          clientName: "Unified Hub Token",
          authType: "bearer",
        });
      }

      return Response.json({ ok: false, message: "Invalid Bearer token." }, { status: 401 });
    }

    // 3. X-API-Key header
    if (apiKey) {
      const hash = await sha256Hex(apiKey);
      const rows = this.ctx.storage.sql
        .exec<McpClientRow>(
          `SELECT * FROM mcp_clients WHERE secret_hash = ? AND auth_type = 'api_key' LIMIT 1`,
          hash
        )
        .toArray();
      const client = rows[0];
      if (!client || !timingSafeEqualHex(hash, client.secret_hash)) {
        return Response.json({ ok: false, message: "Invalid API key." }, { status: 401 });
      }
      if (client.status !== "active") {
        return Response.json(
          { ok: false, message: `MCP client "${client.name}" is revoked.` },
          { status: 401 }
        );
      }
      const user = this.findUserById(client.user_id);
      if (!user || user.status !== "active") {
        return Response.json({ ok: false, message: "Account is suspended." }, { status: 403 });
      }
      this.touchMcpClientLastUsed(client.id);
      return Response.json({
        ok: true,
        userId: user.id,
        clientId: client.id,
        clientName: client.name,
        authType: "api_key",
      });
    }

    // 4. Query ?token= parameter -> query_token MCP client or legacy personal hub token
    if (queryToken) {
      const hash = await sha256Hex(queryToken);
      const rows = this.ctx.storage.sql
        .exec<McpClientRow>(
          `SELECT * FROM mcp_clients WHERE secret_hash = ? AND auth_type = 'query_token' LIMIT 1`,
          hash
        )
        .toArray();
      const client = rows[0];
      if (client && timingSafeEqualHex(hash, client.secret_hash)) {
        if (client.status !== "active") {
          return Response.json(
            { ok: false, message: `MCP client "${client.name}" is revoked.` },
            { status: 401 }
          );
        }
        const user = this.findUserById(client.user_id);
        if (!user || user.status !== "active") {
          return Response.json({ ok: false, message: "Account is suspended." }, { status: 403 });
        }
        this.touchMcpClientLastUsed(client.id);
        return Response.json({
          ok: true,
          userId: user.id,
          clientId: client.id,
          clientName: client.name,
          authType: "query_token",
        });
      }

      // Legacy personal hub token fallback
      const legacyUser = this.ctx.storage.sql
        .exec<UserRow>(`SELECT * FROM users WHERE mcp_token_hash = ? LIMIT 1`, hash)
        .toArray()[0];
      if (legacyUser && legacyUser.mcp_token_hash && timingSafeEqualHex(hash, legacyUser.mcp_token_hash)) {
        if (legacyUser.status !== "active") {
          return Response.json({ ok: false, message: "Account is suspended." }, { status: 403 });
        }
        return Response.json({
          ok: true,
          userId: legacyUser.id,
          clientName: "Unified Hub Token",
          authType: "query_token",
        });
      }

      return Response.json({ ok: false, message: "Invalid query token." }, { status: 401 });
    }

    return Response.json(
      { ok: false, message: "MCP authentication required (Bearer, X-API-Key, or ?token=)." },
      { status: 401 }
    );
  }

  private checkDcrRateLimit(clientIp: string): { allowed: boolean; retryAfterSec: number } {
    const key = `dcr:ip:${this.normalizeRateIp(clientIp)}`;
    return this.consumeRateLimit(key, 20, 15 * 60 * 1000);
  }

  private async handleOAuthDynamicRegister(body: {
    client_name?: string;
    redirect_uris?: unknown;
    userId?: string;
    token_endpoint_auth_method?: string;
    clientIp?: string;
  }): Promise<Response> {
    const rawName = String(body.client_name || "Dynamic MCP Client").trim().slice(0, 64);
    const name = rawName.length >= 2 ? rawName : "MCP Client";
    const parsedUris = parseRedirectUris(body.redirect_uris);
    if (!parsedUris.ok) {
      return Response.json(
        { error: "invalid_redirect_uri", error_description: parsedUris.message },
        { status: 400 }
      );
    }

    const authMethodRaw = String(body.token_endpoint_auth_method || "client_secret_post").trim();
    if (!["client_secret_post", "client_secret_basic", "none"].includes(authMethodRaw)) {
      return Response.json(
        {
          error: "invalid_client_metadata",
          error_description: "Unsupported token_endpoint_auth_method.",
        },
        { status: 400 }
      );
    }

    const userId = String(body.userId || "").trim();
    if (!userId) {
      const rl = this.checkDcrRateLimit(String(body.clientIp || "unknown"));
      if (!rl.allowed) {
        return Response.json(
          {
            error: "too_many_requests",
            error_description: "Too many dynamic client registration requests. Try again later.",
          },
          { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
        );
      }

      const staleCutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      this.ctx.storage.sql.exec(
        `DELETE FROM mcp_clients WHERE user_id = '' AND auth_type = 'oauth2' AND created_at < ?`,
        staleCutoff
      );
      const countRow = this.ctx.storage.sql
        .exec<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM mcp_clients WHERE user_id = '' AND auth_type = 'oauth2'`
        )
        .toArray()[0];
      if (Number(countRow?.cnt || 0) >= 100) {
        return Response.json(
          {
            error: "too_many_requests",
            error_description:
              "Dynamic client registration limit reached. Try again later or register a client in /users/mcp-settings.",
          },
          { status: 429 }
        );
      }
    }

    const isPublicClient = authMethodRaw === "none";
    const id = `cli_${randomHex(6)}`;
    const oauthClientId = `axc_${randomHex(12)}`;
    const rawSecret = isPublicClient ? "" : `axs_${randomHex(24)}`;
    const secretHash = isPublicClient ? "" : await sha256Hex(rawSecret);
    const secretPrefix = isPublicClient ? "" : rawSecret.slice(0, 8);
    const now = new Date().toISOString();

    this.ctx.storage.sql.exec(
      `INSERT INTO mcp_clients (
         id, user_id, name, auth_mode, auth_type, secret_hash, secret_prefix,
         oauth_client_id, redirect_uris, status, last_used_at, created_at
       ) VALUES (?, ?, ?, 'auth', 'oauth2', ?, ?, ?, ?, 'active', NULL, ?)`,
      id,
      userId,
      name,
      secretHash,
      secretPrefix,
      oauthClientId,
      JSON.stringify(parsedUris.uris),
      now
    );

    return Response.json(
      {
        client_id: oauthClientId,
        ...(isPublicClient
          ? {}
          : { client_secret: rawSecret, client_secret_expires_at: 0 }),
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: name,
        redirect_uris: parsedUris.uris,
        grant_types: isPublicClient
          ? ["authorization_code", "refresh_token"]
          : ["authorization_code", "client_credentials", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: authMethodRaw,
      },
      { status: 201 }
    );
  }

  private handleOAuthClientLookup(body: {
    client_id?: string;
    redirect_uri?: string;
  }): Response {
    const oauthClientId = String(body.client_id || "").trim();
    const redirectUri = String(body.redirect_uri || "").trim();
    const client = this.findMcpClientByOAuthClientId(oauthClientId);
    if (!client || client.auth_type !== "oauth2" || client.status !== "active") {
      return Response.json(
        { ok: false, error: "invalid_client", message: "Unknown or revoked OAuth client_id." },
        { status: 400 }
      );
    }
    const pub = toPublicMcpClient(client);
    if (redirectUri) {
      if (!isValidOAuthRedirectUri(redirectUri)) {
        return Response.json(
          { ok: false, error: "invalid_request", message: "Invalid redirect_uri." },
          { status: 400 }
        );
      }
      if (pub.redirect_uris.length === 0 || !pub.redirect_uris.includes(redirectUri)) {
        return Response.json(
          {
            ok: false,
            error: "invalid_request",
            message: `redirect_uri '${redirectUri}' is not registered for this client.`,
          },
          { status: 400 }
        );
      }
    }
    return Response.json({ ok: true, client: pub });
  }

  private async handleOAuthIssueCode(body: {
    userId?: string;
    client_id?: string;
    redirect_uri?: string;
    code_challenge?: string;
    code_challenge_method?: string;
  }): Promise<Response> {
    const userId = String(body.userId || "").trim();
    const oauthClientId = String(body.client_id || "").trim();
    const redirectUri = String(body.redirect_uri || "").trim();
    const codeChallenge = String(body.code_challenge || "").trim() || null;
    const codeChallengeMethod = String(body.code_challenge_method || "S256").trim() || "S256";

    if (codeChallenge && codeChallengeMethod !== "S256" && codeChallengeMethod !== "plain") {
      return Response.json(
        {
          ok: false,
          error: "invalid_request",
          message: "Unsupported code_challenge_method. Expected 'S256' or 'plain'.",
        },
        { status: 400 }
      );
    }

    const user = this.findUserById(userId);
    if (!user || user.status !== "active") {
      return Response.json(
        { ok: false, error: "access_denied", message: "Active user session required." },
        { status: 403 }
      );
    }

    const client = this.findMcpClientByOAuthClientId(oauthClientId);
    if (!client || client.auth_type !== "oauth2" || client.status !== "active") {
      return Response.json(
        { ok: false, error: "invalid_client", message: "Unknown or revoked OAuth client." },
        { status: 400 }
      );
    }
    if (client.user_id && client.user_id !== userId) {
      return Response.json(
        { ok: false, error: "access_denied", message: "OAuth client belongs to another user." },
        { status: 403 }
      );
    }
    if (!codeChallenge) {
      return Response.json(
        {
          ok: false,
          error: "invalid_request",
          message: "PKCE code_challenge is required.",
        },
        { status: 400 }
      );
    }
    const pub = toPublicMcpClient(client);
    if (!redirectUri || !isValidOAuthRedirectUri(redirectUri)) {
      return Response.json(
        { ok: false, error: "invalid_request", message: "Valid redirect_uri is required." },
        { status: 400 }
      );
    }
    if (pub.redirect_uris.length === 0 || !pub.redirect_uris.includes(redirectUri)) {
      return Response.json(
        { ok: false, error: "invalid_request", message: "redirect_uri does not match registered URIs." },
        { status: 400 }
      );
    }

    // Bind dynamically registered client to this authorizing user
    if (!client.user_id) {
      this.ctx.storage.sql.exec(
        `UPDATE mcp_clients SET user_id = ? WHERE id = ?`,
        userId,
        client.id
      );
    }

    const code = `axcode_${randomHex(24)}`;
    const codeHash = await sha256Hex(code);
    const now = new Date();
    const expiresAt = now.getTime() + 5 * 60 * 1000;

    this.ctx.storage.sql.exec(
      `INSERT INTO oauth_tokens (
         code_or_token_hash, kind, client_id, user_id,
         code_challenge, code_challenge_method, redirect_uri, expires_at, created_at
       ) VALUES (?, 'auth_code', ?, ?, ?, ?, ?, ?, ?)`,
      codeHash,
      oauthClientId,
      userId,
      codeChallenge,
      codeChallenge ? codeChallengeMethod : null,
      redirectUri,
      expiresAt,
      now.toISOString()
    );

    return Response.json({ ok: true, code, expires_in: 300 });
  }

  private async handleOAuthTokenExchange(body: {
    grant_type?: string;
    code?: string;
    redirect_uri?: string;
    client_id?: string;
    client_secret?: string;
    code_verifier?: string;
    refresh_token?: string;
    clientIp?: string;
  }): Promise<Response> {
    const ip = this.normalizeRateIp(body.clientIp);
    const rl = this.consumeRateLimit(`oauth_token:ip:${ip}`, 60, 5 * 60_000);
    if (!rl.allowed) {
      return Response.json(
        {
          error: "too_many_requests",
          error_description: `Too many token requests. Try again in ${rl.retryAfterSec} seconds.`,
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const grantType = String(body.grant_type || "").trim();
    const oauthClientId = String(body.client_id || "").trim();
    const clientSecret = String(body.client_secret || "").trim();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Opportunistic expired token cleanup
    this.ctx.storage.sql.exec(`DELETE FROM oauth_tokens WHERE expires_at <= ?`, nowMs);

    const issueTokenPair = async (
      cid: string,
      uid: string,
      includeRefresh: boolean
    ): Promise<Response> => {
      const accessToken = `axat_${randomHex(28)}`;
      const accessHash = await sha256Hex(accessToken);
      const accessTtlSec = 3600;
      this.ctx.storage.sql.exec(
        `INSERT INTO oauth_tokens (
           code_or_token_hash, kind, client_id, user_id,
           code_challenge, code_challenge_method, redirect_uri, expires_at, created_at
         ) VALUES (?, 'access_token', ?, ?, NULL, NULL, NULL, ?, ?)`,
        accessHash,
        cid,
        uid,
        nowMs + accessTtlSec * 1000,
        nowIso
      );

      let refreshToken: string | undefined;
      if (includeRefresh) {
        refreshToken = `axrt_${randomHex(28)}`;
        const refreshHash = await sha256Hex(refreshToken);
        this.ctx.storage.sql.exec(
          `INSERT INTO oauth_tokens (
             code_or_token_hash, kind, client_id, user_id,
             code_challenge, code_challenge_method, redirect_uri, expires_at, created_at
           ) VALUES (?, 'refresh_token', ?, ?, NULL, NULL, NULL, ?, ?)`,
          refreshHash,
          cid,
          uid,
          nowMs + 30 * 24 * 3600 * 1000,
          nowIso
        );
      }

      return Response.json({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: accessTtlSec,
        scope: "mcp:tools",
        ...(refreshToken ? { refresh_token: refreshToken } : {}),
      });
    };

    if (grantType === "authorization_code") {
      const code = String(body.code || "").trim();
      const redirectUri = String(body.redirect_uri || "").trim();
      const codeVerifier = String(body.code_verifier || "").trim();
      if (!code) {
        return Response.json(
          { error: "invalid_request", error_description: "code is required." },
          { status: 400 }
        );
      }
      const codeHash = await sha256Hex(code);
      const tok = this.ctx.storage.sql
        .exec<OAuthTokenRow>(
          `SELECT * FROM oauth_tokens WHERE code_or_token_hash = ? AND kind = 'auth_code' LIMIT 1`,
          codeHash
        )
        .toArray()[0];

      if (!tok || tok.expires_at <= nowMs) {
        return Response.json(
          { error: "invalid_grant", error_description: "Authorization code is invalid or expired." },
          { status: 400 }
        );
      }
      // Single-use: consume immediately
      this.ctx.storage.sql.exec(
        `DELETE FROM oauth_tokens WHERE code_or_token_hash = ?`,
        codeHash
      );

      if (!oauthClientId || tok.client_id !== oauthClientId) {
        return Response.json(
          { error: "invalid_grant", error_description: "client_id is required and must match authorization request." },
          { status: 400 }
        );
      }
      if (tok.redirect_uri && tok.redirect_uri !== redirectUri) {
        return Response.json(
          {
            error: "invalid_grant",
            error_description: "redirect_uri is required and must match the authorization request.",
          },
          { status: 400 }
        );
      }

      const client = this.findMcpClientByOAuthClientId(tok.client_id);
      if (!client || client.status !== "active") {
        return Response.json(
          { error: "invalid_client", error_description: "OAuth client is inactive or revoked." },
          { status: 401 }
        );
      }
      const isConfidential = Boolean(client.secret_hash);
      if (isConfidential) {
        if (!clientSecret) {
          return Response.json(
            {
              error: "invalid_client",
              error_description: "client_secret is required for confidential OAuth clients.",
            },
            { status: 401 }
          );
        }
        const secHash = await sha256Hex(clientSecret);
        if (!timingSafeEqualHex(secHash, client.secret_hash)) {
          return Response.json(
            { error: "invalid_client", error_description: "Invalid client_secret." },
            { status: 401 }
          );
        }
      }
      if (tok.code_challenge) {
        const pkceOk = await verifyPkce(
          codeVerifier,
          tok.code_challenge,
          tok.code_challenge_method || "S256"
        );
        if (!pkceOk) {
          return Response.json(
            { error: "invalid_grant", error_description: "PKCE code_verifier verification failed." },
            { status: 400 }
          );
        }
      } else {
        return Response.json(
          {
            error: "invalid_grant",
            error_description: "PKCE code_challenge is required.",
          },
          { status: 400 }
        );
      }

      this.touchMcpClientLastUsed(client.id);
      return await issueTokenPair(tok.client_id, tok.user_id, true);
    }

    if (grantType === "client_credentials") {
      if (!oauthClientId || !clientSecret) {
        return Response.json(
          { error: "invalid_client", error_description: "client_id and client_secret are required." },
          { status: 401 }
        );
      }
      const client = this.findMcpClientByOAuthClientId(oauthClientId);
      if (!client || client.auth_type !== "oauth2" || client.status !== "active" || !client.secret_hash) {
        return Response.json(
          { error: "invalid_client", error_description: "Unknown or revoked OAuth client." },
          { status: 401 }
        );
      }
      const secHash = await sha256Hex(clientSecret);
      if (!timingSafeEqualHex(secHash, client.secret_hash)) {
        return Response.json(
          { error: "invalid_client", error_description: "Invalid client_secret." },
          { status: 401 }
        );
      }
      if (!client.user_id) {
        return Response.json(
          { error: "unauthorized_client", error_description: "Client is not bound to a user account." },
          { status: 403 }
        );
      }
      const user = this.findUserById(client.user_id);
      if (!user || user.status !== "active") {
        return Response.json(
          { error: "access_denied", error_description: "User account is suspended." },
          { status: 403 }
        );
      }
      this.touchMcpClientLastUsed(client.id);
      return await issueTokenPair(oauthClientId, client.user_id, false);
    }

    if (grantType === "refresh_token") {
      const refreshToken = String(body.refresh_token || "").trim();
      if (!refreshToken) {
        return Response.json(
          { error: "invalid_request", error_description: "refresh_token is required." },
          { status: 400 }
        );
      }
      const refHash = await sha256Hex(refreshToken);
      const tok = this.ctx.storage.sql
        .exec<OAuthTokenRow>(
          `SELECT * FROM oauth_tokens WHERE code_or_token_hash = ? AND kind = 'refresh_token' LIMIT 1`,
          refHash
        )
        .toArray()[0];
      if (!tok || tok.expires_at <= nowMs) {
        return Response.json(
          { error: "invalid_grant", error_description: "Refresh token is invalid or expired." },
          { status: 400 }
        );
      }
      if (oauthClientId && tok.client_id !== oauthClientId) {
        return Response.json(
          { error: "invalid_grant", error_description: "client_id mismatch." },
          { status: 400 }
        );
      }
      const client = this.findMcpClientByOAuthClientId(tok.client_id);
      if (!client || client.status !== "active") {
        return Response.json(
          { error: "invalid_client", error_description: "OAuth client is revoked." },
          { status: 401 }
        );
      }
      if (client.secret_hash) {
        if (!clientSecret) {
          return Response.json(
            {
              error: "invalid_client",
              error_description: "Valid client_secret is required for this confidential OAuth client.",
            },
            { status: 401 }
          );
        }
        const secHash = await sha256Hex(clientSecret);
        if (!timingSafeEqualHex(secHash, client.secret_hash)) {
          return Response.json(
            { error: "invalid_client", error_description: "Invalid client_secret." },
            { status: 401 }
          );
        }
      }
      const user = this.findUserById(tok.user_id);
      if (!user || user.status !== "active") {
        return Response.json(
          { error: "access_denied", error_description: "User account is suspended." },
          { status: 403 }
        );
      }

      // Rotate refresh token (revoke old, issue new pair)
      this.ctx.storage.sql.exec(
        `DELETE FROM oauth_tokens WHERE code_or_token_hash = ?`,
        refHash
      );
      this.touchMcpClientLastUsed(client.id);
      return await issueTokenPair(tok.client_id, tok.user_id, true);
    }

    return Response.json(
      { error: "unsupported_grant_type", error_description: `Unsupported grant_type '${grantType}'.` },
      { status: 400 }
    );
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
