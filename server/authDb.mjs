import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  resolveUserDevice as resolveDeviceFromList,
  validateDeviceNickname,
} from "../hub/src/lib/deviceNickname.js";
import {
  buildClientEndpointUrl,
  isValidOAuthRedirectUri,
  parseRedirectUris,
  validateMcpClientInput,
} from "../hub/src/lib/mcpClients.js";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const HEARTBEAT_STALE_MS = 30_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function validateName(name) {
  const clean = String(name || "").trim();
  if (!clean) return "Name is required.";
  if (clean.length < 2 || clean.length > 80) return "Name must be between 2 and 80 characters.";
  return null;
}

function validateEmail(email) {
  const clean = normalizeEmail(email);
  if (!clean) return "Email is required.";
  if (clean.length > 254 || !EMAIL_RE.test(clean)) return "Enter a valid email address.";
  return null;
}

function validatePassword(password, minLength = 8) {
  const value = String(password || "");
  if (!value) return "Password is required.";
  if (value.length < minLength) return `Password must be at least ${minLength} characters.`;
  if (value.length > 128) return "Password must be at most 128 characters.";
  return null;
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function safeEqualText(a, b) {
  const digestA = crypto.createHash("sha256").update(String(a)).digest();
  const digestB = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function encryptMcpTokenNode(plainToken, secret) {
  const key = crypto.createHash("sha256").update(String(secret)).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(String(plainToken), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${Buffer.concat([enc, tag]).toString("hex")}`;
}

function decryptMcpTokenNode(encoded, secret) {
  if (typeof encoded !== "string" || !encoded.startsWith("v1:")) return null;
  const parts = encoded.split(":");
  if (parts.length !== 3) return null;
  try {
    const key = crypto.createHash("sha256").update(String(secret)).digest();
    const iv = Buffer.from(parts[1], "hex");
    const combined = Buffer.from(parts[2], "hex");
    if (combined.length <= 16) return null;
    const data = combined.subarray(0, combined.length - 16);
    const tag = combined.subarray(combined.length - 16);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof storedHash !== "string") return false;

  if (storedHash.startsWith("scrypt:")) {
    const parts = storedHash.split(":");
    if (parts.length !== 3) return false;
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    try {
      const computed = crypto.scryptSync(String(password), salt, 64);
      const expected = Buffer.from(hexHash, "hex");
      if (computed.length !== expected.length) return false;
      return crypto.timingSafeEqual(computed, expected);
    } catch {
      return false;
    }
  }

  if (storedHash.startsWith("pbkdf2$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    const saltHex = parts[2];
    const hexHash = parts[3];
    if (!Number.isFinite(iterations) || iterations < 10_000 || !saltHex || !hexHash) return false;
    try {
      const computed = crypto.pbkdf2Sync(
        String(password),
        Buffer.from(saltHex, "hex"),
        iterations,
        32,
        "sha256"
      );
      const expected = Buffer.from(hexHash, "hex");
      if (computed.length !== expected.length) return false;
      return crypto.timingSafeEqual(computed, expected);
    } catch {
      return false;
    }
  }

  return false;
}

function virtualAdminKeyUser(createdAt = new Date().toISOString()) {
  return {
    id: "admin-key",
    name: "System Administrator",
    email: "admin@system.local",
    role: "admin",
    status: "active",
    active: true,
    max_devices: 100,
    created_at: createdAt,
    createdAt,
    lastLoginAt: null,
  };
}

function toPublicUser(row, deviceCount) {
  if (!row) return null;
  const active = Boolean(row.active) && (row.status ? row.status === "active" : true);
  const status = active ? "active" : "suspended";
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status,
    active,
    max_devices: Number(row.max_devices ?? 5),
    created_at: row.created_at,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,
    ...(deviceCount !== undefined ? { device_count: deviceCount } : {}),
  };
}

function toPublicDevice(row, hasLiveSocket, ownerEmail) {
  const isPaused = row.paused === 1 || row.status === "paused";
  let effectiveStatus = row.status || "offline";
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

  const nickname = String(row.nickname || row.name || row.id).trim();

  return {
    id: row.id,
    user_id: row.user_id,
    ...(ownerEmail ? { owner_email: ownerEmail } : {}),
    nickname,
    name: nickname,
    hostname: row.hostname || row.name || nickname,
    status: effectiveStatus,
    os: row.os_info ?? null,
    os_info: row.os_info ?? null,
    cpu_percent: row.cpu_percent ?? null,
    cpu_count: row.cpu_count ?? null,
    ram_percent: row.ram_percent ?? null,
    ram_used_mb: row.ram_used_mb ?? null,
    ram_total_mb: row.ram_total_mb ?? null,
    disk_total_gb: row.disk_total_gb ?? null,
    disk_free_gb: row.disk_free_gb ?? null,
    uptime_sec: row.uptime_sec ?? null,
    lastSeen: row.last_seen ?? null,
    last_seen: row.last_seen ?? null,
    paused: isPaused,
    created_at: row.created_at,
  };
}

export function createAuthDb({
  dbPath = process.env.AUTH_DB_PATH || path.resolve(process.cwd(), "storage", "axondesk-auth.db"),
  getAdminKey = () => process.env.ADMIN_KEY || "",
} = {}) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  let onDevicesRevoked = null;
  function setOnDevicesRevoked(fn) {
    onDevicesRevoked = typeof fn === "function" ? fn : null;
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
      active INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      max_devices INTEGER NOT NULL DEFAULT 5,
      password_hash TEXT NOT NULL,
      mcp_token_hash TEXT,
      mcp_token_enc TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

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
    );

    CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices(user_id);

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
    );

    CREATE INDEX IF NOT EXISTS idx_command_logs_user_id ON command_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_command_logs_device_id ON command_logs(device_id);

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS internal_secrets (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mcp_clients (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL,
      name            TEXT NOT NULL,
      auth_mode       TEXT NOT NULL CHECK (auth_mode IN ('no_auth', 'auth')),
      auth_type       TEXT NOT NULL CHECK (auth_type IN ('none', 'bearer', 'oauth2', 'api_key', 'query_token')),
      secret_hash     TEXT NOT NULL,
      secret_prefix   TEXT NOT NULL,
      oauth_client_id TEXT UNIQUE,
      redirect_uris   TEXT,
      status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
      last_used_at    TEXT,
      created_at      TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_mcp_clients_user_id ON mcp_clients(user_id);
    CREATE INDEX IF NOT EXISTS idx_mcp_clients_secret_hash ON mcp_clients(secret_hash);
    CREATE INDEX IF NOT EXISTS idx_mcp_clients_oauth_client_id ON mcp_clients(oauth_client_id);

    CREATE TABLE IF NOT EXISTS oauth_tokens (
      code_or_token_hash    TEXT PRIMARY KEY,
      kind                  TEXT NOT NULL CHECK (kind IN ('auth_code', 'access_token', 'refresh_token')),
      client_id             TEXT NOT NULL,
      user_id               TEXT NOT NULL,
      code_challenge        TEXT,
      code_challenge_method TEXT,
      redirect_uri          TEXT,
      expires_at            INTEGER NOT NULL,
      created_at            TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_client_id ON oauth_tokens(client_id);
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_expires_at ON oauth_tokens(expires_at);

    CREATE TABLE IF NOT EXISTS rate_limits (
      key      TEXT PRIMARY KEY,
      count    INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON rate_limits(reset_at);

    INSERT OR IGNORE INTO system_settings (key, value) VALUES ('setup_completed', 'false');
    INSERT OR IGNORE INTO system_settings (key, value) VALUES ('registration_enabled', 'true');
    INSERT OR IGNORE INTO system_settings (key, value) VALUES ('default_max_ram', '85');
    INSERT OR IGNORE INTO system_settings (key, value) VALUES ('default_max_cpu', '90');
    INSERT OR IGNORE INTO system_settings (key, value) VALUES ('default_timeout_sec', '15');
  `);

  // Safe migrations for existing SQLite databases created prior to Phase 01 unification
  for (const alter of [
    `ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'`,
    `ALTER TABLE users ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 5`,
    `ALTER TABLE users ADD COLUMN mcp_token_hash TEXT`,
    `ALTER TABLE users ADD COLUMN mcp_token_enc TEXT`,
    `ALTER TABLE sessions ADD COLUMN role TEXT NOT NULL DEFAULT 'user'`,
    `ALTER TABLE devices ADD COLUMN nickname TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE devices ADD COLUMN hostname TEXT`,
    `ALTER TABLE devices ADD COLUMN cpu_count INTEGER`,
    `ALTER TABLE devices ADD COLUMN disk_total_gb REAL`,
    `ALTER TABLE devices ADD COLUMN disk_free_gb REAL`,
    `ALTER TABLE devices ADD COLUMN uptime_sec REAL`,
    `ALTER TABLE command_logs ADD COLUMN output TEXT`,
    `ALTER TABLE command_logs ADD COLUMN device_nickname TEXT`,
  ]) {
    try {
      db.exec(alter);
    } catch {
      /* column already exists */
    }
  }

  db.exec(`
    UPDATE devices
    SET nickname = COALESCE(NULLIF(TRIM(name), ''), id)
    WHERE TRIM(COALESCE(nickname, '')) = '';
    CREATE INDEX IF NOT EXISTS idx_users_mcp_token_hash ON users(mcp_token_hash);
  `);

  // If an older DB created sessions with REFERENCES users(id), migrate sessions table cleanly
  // so virtual break-glass 'admin-key' sessions work without creating fake rows in users.
  try {
    const fks = db.prepare("PRAGMA foreign_key_list(sessions)").all();
    if (Array.isArray(fks) && fks.length > 0) {
      db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE sessions_v2 (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
        INSERT INTO sessions_v2 (token_hash, user_id, role, created_at, expires_at)
        SELECT token_hash, user_id, COALESCE(role, 'user'), created_at, expires_at FROM sessions;
        DROP TABLE sessions;
        ALTER TABLE sessions_v2 RENAME TO sessions;
        CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
        COMMIT;
      `);
    }
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
  }

  // Keep existing active/status columns consistent
  db.exec(`UPDATE users SET status = CASE WHEN active = 1 THEN 'active' ELSE 'suspended' END WHERE status IS NULL OR status NOT IN ('active', 'suspended')`);

  function configuredAdminKey() {
    return String(getAdminKey() || "").trim();
  }

  function verifyAdminKey(candidate) {
    const clean = String(candidate || "").trim();
    const configured = configuredAdminKey();
    if (!clean || !configured) return false;
    if (!getSetupStatus().initialized) return false;
    return safeEqualText(clean, configured);
  }

  function countActiveAdmins() {
    const row = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1 AND status = 'active'")
      .get();
    return Number(row?.count || 0);
  }

  function countAllAdmins() {
    const row = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'")
      .get();
    return Number(row?.count || 0);
  }

  function pruneExpiredSessions() {
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());
  }

  function createSession(userId, role = "user") {
    pruneExpiredSessions();
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = sha256Hex(token);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    db.prepare(
      "INSERT INTO sessions (token_hash, user_id, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?)"
    ).run(tokenHash, userId, role, now.toISOString(), expiresAt);
    return { token, expiresAt };
  }

  function normalizeRateIp(raw) {
    return String(raw || "unknown").trim().slice(0, 64) || "unknown";
  }

  function checkRateLimit(key, max) {
    const nowMs = Date.now();
    db.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").run(nowMs);
    const row = db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ? LIMIT 1").get(key);
    if (row && Number(row.reset_at) > nowMs && Number(row.count) >= max) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((Number(row.reset_at) - nowMs) / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  function hitRateLimit(key, max, windowMs) {
    const nowMs = Date.now();
    db.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").run(nowMs);
    const row = db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ? LIMIT 1").get(key);
    if (row && Number(row.reset_at) > nowMs) {
      const nextCount = Number(row.count) + 1;
      db.prepare("UPDATE rate_limits SET count = ? WHERE key = ?").run(nextCount, key);
      return {
        allowed: nextCount <= max,
        retryAfterSec: Math.max(1, Math.ceil((Number(row.reset_at) - nowMs) / 1000)),
      };
    }
    const resetAt = nowMs + windowMs;
    db.prepare(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`
    ).run(key, resetAt);
    return { allowed: true, retryAfterSec: Math.ceil(windowMs / 1000) };
  }

  function consumeRateLimit(key, max, windowMs) {
    const pre = checkRateLimit(key, max);
    if (!pre.allowed) return pre;
    hitRateLimit(key, max, windowMs);
    return { allowed: true, retryAfterSec: 0 };
  }

  function clearRateLimit(key) {
    db.prepare("DELETE FROM rate_limits WHERE key = ?").run(key);
  }

  function getSetting(key, fallback = "") {
    const row = db.prepare("SELECT value FROM system_settings WHERE key = ?").get(key);
    return row ? String(row.value) : fallback;
  }

  function setSetting(key, value) {
    db.prepare(
      `INSERT INTO system_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(key, String(value));
  }

  function readSettings() {
    const rows = db.prepare("SELECT key, value FROM system_settings").all();
    const out = {};
    for (const r of rows) out[r.key] = String(r.value);
    return out;
  }

  function getSetupStatus() {
    const setupCompleted = getSetting("setup_completed", "false");
    const adminCount = countAllAdmins();
    const initialized = setupCompleted === "true" || adminCount > 0;
    return {
      ok: true,
      initialized,
      setupCompleted,
      adminCount,
    };
  }

  function getPublicStatus(hasLiveSocketFn = () => false) {
    const regEnabled = getSetting("registration_enabled", "true") !== "false";
    const rows = db.prepare("SELECT * FROM devices").all();
    let activeAgents = 0;
    for (const row of rows) {
      if (row.paused !== 1 && hasLiveSocketFn(row.id)) {
        const ageMs = row.last_seen ? Date.now() - Date.parse(row.last_seen) : 0;
        if (Number.isNaN(ageMs) || ageMs <= HEARTBEAT_STALE_MS) {
          activeAgents += 1;
        }
      }
    }
    return {
      ok: true,
      service: "online",
      active_agents: activeAgents,
      total_devices: rows.length,
      registration_enabled: regEnabled,
    };
  }

  function getStatus() {
    const adminKeyConfigured = configuredAdminKey().length > 0;
    const adminCount = countAllAdmins();
    return {
      mode: "production",
      needsBootstrap: adminCount === 0 && !adminKeyConfigured,
      adminKeyConfigured,
    };
  }

  function completeInitialSetup({ email, password, clientIp = "unknown" }) {
    const ip = normalizeRateIp(clientIp);
    const rl = consumeRateLimit(`setup:ip:${ip}`, 10, 15 * 60_000);
    if (!rl.allowed) {
      return {
        ok: false,
        status: 429,
        retryAfterSec: rl.retryAfterSec,
        message: `Too many setup attempts. Try again in ${rl.retryAfterSec} seconds.`,
      };
    }

    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: emailErr };
    const pwErr = validatePassword(password, 8);
    if (pwErr) return { ok: false, status: 400, message: pwErr };

    const cleanEmail = normalizeEmail(email);
    const localPart = cleanEmail.split("@")[0]?.trim() || "Administrator";
    const cleanName = localPart.length >= 2 ? localPart.slice(0, 80) : "Administrator";
    const now = new Date().toISOString();

    db.exec("BEGIN IMMEDIATE");
    try {
      const setupCompleted = getSetting("setup_completed", "false");
      const existingAdmins = countAllAdmins();
      if (setupCompleted === "true" || existingAdmins > 0) {
        db.exec("ROLLBACK");
        return { ok: false, status: 403, message: "Initial admin setup is already completed." };
      }

      const existingEmail = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
      if (existingEmail) {
        db.exec("ROLLBACK");
        return { ok: false, status: 409, message: "An account with this email already exists." };
      }

      const id = crypto.randomUUID();
      const passwordHash = hashPassword(password);
      db.prepare(
        `INSERT INTO users (id, name, email, role, active, status, max_devices, password_hash, created_at, updated_at, last_login_at)
         VALUES (?, ?, ?, 'admin', 1, 'active', 5, ?, ?, ?, ?)`
      ).run(id, cleanName, cleanEmail, passwordHash, now, now, now);

      setSetting("setup_completed", "true");
      const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
      db.exec("COMMIT");

      const session = createSession(id, "admin");
      return {
        ok: true,
        status: 201,
        message: "Admin account created. System is now live.",
        user: toPublicUser(userRow, 0),
        sessionToken: session.token,
        token: session.token,
      };
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      return { ok: false, status: 500, message: err?.message || "Initial admin setup failed." };
    }
  }

  function bootstrapAdmin({ name, email, password, adminKey }) {
    const configured = configuredAdminKey();
    if (configured && !safeEqualText(adminKey || "", configured)) {
      return { ok: false, status: 403, message: "Valid ADMIN_KEY is required to bootstrap admin." };
    }

    const nameErr = validateName(name);
    if (nameErr) return { ok: false, status: 400, message: nameErr };
    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: emailErr };
    const pwErr = validatePassword(password, 8);
    if (pwErr) return { ok: false, status: 400, message: pwErr };

    const cleanEmail = normalizeEmail(email);
    const cleanName = String(name).trim();
    const now = new Date().toISOString();

    db.exec("BEGIN IMMEDIATE");
    try {
      const existingAdmins = countAllAdmins();
      if (existingAdmins > 0) {
        db.exec("ROLLBACK");
        return { ok: false, status: 409, message: "Initial admin account has already been configured." };
      }

      const existingEmail = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
      if (existingEmail) {
        db.exec("ROLLBACK");
        return { ok: false, status: 409, message: "An account with this email already exists." };
      }

      const id = crypto.randomUUID();
      const passwordHash = hashPassword(password);
      db.prepare(
        `INSERT INTO users (id, name, email, role, active, status, max_devices, password_hash, created_at, updated_at, last_login_at)
         VALUES (?, ?, ?, 'admin', 1, 'active', 5, ?, ?, ?, ?)`
      ).run(id, cleanName, cleanEmail, passwordHash, now, now, now);

      setSetting("setup_completed", "true");
      const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
      db.exec("COMMIT");

      const session = createSession(id, "admin");
      return {
        ok: true,
        status: 201,
        message: "Initial admin account created.",
        user: toPublicUser(userRow, 0),
        token: session.token,
      };
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      return { ok: false, status: 500, message: err?.message || "Failed to bootstrap admin account." };
    }
  }

  function login({ email, password, clientIp = "unknown" }) {
    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: emailErr };
    if (!String(password || "")) {
      return { ok: false, status: 400, message: "Password is required." };
    }

    const cleanEmail = normalizeEmail(email);
    const ip = normalizeRateIp(clientIp);
    const ipKey = `login:ip:${ip}`;
    const acctKey = `login:acct:${cleanEmail}`;
    const ipCheck = checkRateLimit(ipKey, 15);
    const acctCheck = checkRateLimit(acctKey, 10);
    if (!ipCheck.allowed || !acctCheck.allowed) {
      const retryAfterSec = Math.max(ipCheck.retryAfterSec, acctCheck.retryAfterSec);
      return {
        ok: false,
        status: 429,
        retryAfterSec,
        message: `Too many login attempts. Try again in ${retryAfterSec} seconds.`,
      };
    }

    const userRow = db.prepare("SELECT * FROM users WHERE email = ?").get(cleanEmail);

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      hitRateLimit(ipKey, 15, 5 * 60_000);
      hitRateLimit(acctKey, 10, 5 * 60_000);
      return { ok: false, status: 401, message: "Invalid email or password." };
    }

    if (!userRow.active || userRow.status === "suspended") {
      return { ok: false, status: 403, message: "Account is disabled. Contact an administrator." };
    }

    clearRateLimit(ipKey);
    clearRateLimit(acctKey);
    const now = new Date().toISOString();
    db.prepare("UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?").run(now, now, userRow.id);
    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(userRow.id);
    const session = createSession(userRow.id, updated.role);

    return {
      ok: true,
      status: 200,
      message: `Signed in as ${updated.email}.`,
      user: toPublicUser(updated),
      token: session.token,
    };
  }

  function loginAdmin({ adminKey, email, password, clientIp = "unknown" }) {
    const ip = normalizeRateIp(clientIp);
    if (typeof adminKey === "string" && adminKey.trim()) {
      const adminKeyIpKey = `admin_key:ip:${ip}`;
      const preCheck = checkRateLimit(adminKeyIpKey, 10);
      if (!preCheck.allowed) {
        return {
          ok: false,
          status: 429,
          retryAfterSec: preCheck.retryAfterSec,
          message: `Too many attempts. Try again in ${preCheck.retryAfterSec} seconds.`,
        };
      }
      if (!getSetupStatus().initialized) {
        return { ok: false, status: 403, message: "Initial admin setup must be completed first." };
      }
      const configured = configuredAdminKey();
      if (!configured) {
        return { ok: false, status: 503, message: "Server ADMIN_KEY is not configured." };
      }
      if (!safeEqualText(adminKey.trim(), configured)) {
        hitRateLimit(adminKeyIpKey, 10, 5 * 60_000);
        return { ok: false, status: 401, message: "Invalid administrator key." };
      }

      clearRateLimit(adminKeyIpKey);
      const session = createSession("admin-key", "admin");
      return {
        ok: true,
        status: 200,
        message: "Administrator key verified.",
        user: virtualAdminKeyUser(),
        token: session.token,
      };
    }

    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: "Admin email and password are required." };
    if (!String(password || "")) {
      return { ok: false, status: 400, message: "Admin email and password are required." };
    }

    const cleanEmail = normalizeEmail(email);
    const ipKey = `admin_login:ip:${ip}`;
    const acctKey = `admin_login:acct:${cleanEmail}`;
    const ipCheck = checkRateLimit(ipKey, 10);
    const acctCheck = checkRateLimit(acctKey, 8);
    if (!ipCheck.allowed || !acctCheck.allowed) {
      const retryAfterSec = Math.max(ipCheck.retryAfterSec, acctCheck.retryAfterSec);
      return {
        ok: false,
        status: 429,
        retryAfterSec,
        message: `Too many login attempts. Try again in ${retryAfterSec} seconds.`,
      };
    }

    const userRow = db.prepare("SELECT * FROM users WHERE email = ?").get(cleanEmail);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      hitRateLimit(ipKey, 10, 5 * 60_000);
      hitRateLimit(acctKey, 8, 5 * 60_000);
      return { ok: false, status: 401, message: "Invalid administrator credentials." };
    }
    if (userRow.role !== "admin") {
      hitRateLimit(ipKey, 10, 5 * 60_000);
      hitRateLimit(acctKey, 8, 5 * 60_000);
      return { ok: false, status: 403, message: "Administrator privileges required." };
    }
    if (!userRow.active || userRow.status === "suspended") {
      return { ok: false, status: 403, message: "Administrator account is suspended." };
    }

    clearRateLimit(ipKey);
    clearRateLimit(acctKey);
    const now = new Date().toISOString();
    db.prepare("UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?").run(now, now, userRow.id);
    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(userRow.id);
    const session = createSession(userRow.id, "admin");

    return {
      ok: true,
      status: 200,
      message: `Admin session active for ${updated.email}.`,
      user: toPublicUser(updated),
      token: session.token,
    };
  }

  function registerUser({ name, email, password, clientIp = "unknown" }) {
    const ip = normalizeRateIp(clientIp);
    const rl = consumeRateLimit(`reg:ip:${ip}`, 10, 15 * 60_000);
    if (!rl.allowed) {
      return {
        ok: false,
        status: 429,
        retryAfterSec: rl.retryAfterSec,
        message: `Too many registration attempts. Try again in ${rl.retryAfterSec} seconds.`,
      };
    }
    if (!getSetupStatus().initialized) {
      return { ok: false, status: 403, message: "Initial admin setup must be completed first." };
    }
    if (getSetting("registration_enabled", "true") === "false") {
      return { ok: false, status: 403, message: "Registration is currently disabled by administrator." };
    }
    const nameErr = validateName(name);
    if (nameErr) return { ok: false, status: 400, message: nameErr };
    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: emailErr };
    const pwErr = validatePassword(password, 8);
    if (pwErr) return { ok: false, status: 400, message: pwErr };

    const cleanEmail = normalizeEmail(email);
    const cleanName = String(name).trim();
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
    if (existing) {
      return { ok: false, status: 409, message: "An account with this email already exists." };
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const passwordHash = hashPassword(password);
    db.prepare(
      `INSERT INTO users (id, name, email, role, active, status, max_devices, password_hash, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, 'user', 1, 'active', 5, ?, ?, ?, ?)`
    ).run(id, cleanName, cleanEmail, passwordHash, now, now, now);

    const created = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    const session = createSession(id, "user");
    return {
      ok: true,
      status: 201,
      message: `Account created for ${created.email}.`,
      user: toPublicUser(created, 0),
      token: session.token,
    };
  }

  function verifySession(token) {
    if (!token || typeof token !== "string") return null;
    const tokenHash = sha256Hex(token);
    const session = db
      .prepare("SELECT token_hash, user_id, role, created_at, expires_at FROM sessions WHERE token_hash = ? LIMIT 1")
      .get(tokenHash);

    if (!session) return null;
    if (session.expires_at <= new Date().toISOString()) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return null;
    }

    if (session.user_id === "admin-key" && session.role === "admin") {
      return virtualAdminKeyUser(session.created_at);
    }

    const userRow = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(session.user_id);
    if (!userRow || !userRow.active || userRow.status === "suspended") {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return null;
    }
    return toPublicUser(userRow);
  }

  function revokeSession(token) {
    if (!token || typeof token !== "string") return;
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256Hex(token));
  }

  function changeOwnPassword(userId, { currentPassword, newPassword }) {
    if (!userId || userId === "admin-key") {
      return { ok: false, status: 400, message: "Profile updates require a user account." };
    }
    const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    if (!userRow) return { ok: false, status: 404, message: "Account not found." };
    if (!verifyPassword(currentPassword || "", userRow.password_hash)) {
      return { ok: false, status: 401, message: "Current password is incorrect." };
    }
    const pwErr = validatePassword(newPassword, 8);
    if (pwErr) return { ok: false, status: 400, message: pwErr };

    const now = new Date().toISOString();
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(
      hashPassword(newPassword),
      now,
      userId
    );
    return { ok: true, status: 200, message: "Password updated." };
  }

  function updateProfile(userId, { name, currentPassword, newPassword }) {
    if (!userId || userId === "admin-key") {
      return { ok: false, status: 400, message: "Profile updates require a user account." };
    }
    const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    if (!userRow) return { ok: false, status: 404, message: "Account not found." };

    let nextName = userRow.name;
    if (name !== undefined && String(name).trim()) {
      const nameErr = validateName(name);
      if (nameErr) return { ok: false, status: 400, message: nameErr };
      nextName = String(name).trim();
    }

    let nextPasswordHash = userRow.password_hash;
    if (newPassword !== undefined && String(newPassword).length > 0) {
      if (!verifyPassword(currentPassword || "", userRow.password_hash)) {
        return { ok: false, status: 401, message: "Current password is incorrect." };
      }
      const pwErr = validatePassword(newPassword, 8);
      if (pwErr) return { ok: false, status: 400, message: pwErr };
      nextPasswordHash = hashPassword(newPassword);
    }

    const now = new Date().toISOString();
    db.prepare("UPDATE users SET name = ?, password_hash = ?, updated_at = ? WHERE id = ?").run(
      nextName,
      nextPasswordHash,
      now,
      userId
    );
    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    return { ok: true, status: 200, message: "Profile updated.", user: toPublicUser(updated) };
  }

  function listUsers() {
    const rows = db.prepare("SELECT * FROM users ORDER BY created_at DESC").all();
    const counts = db.prepare("SELECT user_id, COUNT(*) AS cnt FROM devices GROUP BY user_id").all();
    const countMap = new Map(counts.map((c) => [c.user_id, Number(c.cnt || 0)]));
    return rows.map((u) => toPublicUser(u, countMap.get(u.id) ?? 0));
  }

  function adminCreateUser({ name, email, password, role = "user", max_devices = 5 }) {
    const nameErr = validateName(name);
    if (nameErr) return { ok: false, status: 400, message: nameErr };
    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: emailErr };
    const pwErr = validatePassword(password, 8);
    if (pwErr) return { ok: false, status: 400, message: pwErr };
    if (role !== "admin" && role !== "user") {
      return { ok: false, status: 400, message: "Role must be admin or user." };
    }

    const parsedMax = max_devices !== undefined && max_devices !== null && max_devices !== ""
      ? Number(max_devices)
      : 5;
    const quota = Number.isFinite(parsedMax)
      ? Math.min(Math.max(Math.floor(parsedMax), 0), 500)
      : 5;

    const cleanEmail = normalizeEmail(email);
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
    if (existing) {
      return { ok: false, status: 409, message: "An account with this email already exists." };
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO users (id, name, email, role, active, status, max_devices, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, 'active', ?, ?, ?, ?)`
    ).run(id, String(name).trim(), cleanEmail, role, quota, hashPassword(password), now, now);

    const created = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    return {
      ok: true,
      status: 201,
      message: `User ${created.email} created.`,
      user: toPublicUser(created, 0),
    };
  }

  function adminUpdateUser(actor, targetId, patch = {}) {
    const target = db.prepare("SELECT * FROM users WHERE id = ?").get(targetId);
    if (!target) return { ok: false, status: 404, message: "User not found." };

    const nextRole = patch.role !== undefined ? patch.role : target.role;
    let nextActive = Boolean(target.active) && target.status !== "suspended";
    if (patch.status === "active" || patch.status === "suspended") {
      nextActive = patch.status === "active";
    } else if (patch.active !== undefined) {
      nextActive = Boolean(patch.active);
    }
    const nextStatus = nextActive ? "active" : "suspended";

    if (nextRole !== "admin" && nextRole !== "user") {
      return { ok: false, status: 400, message: "Role must be admin or user." };
    }

    let nextMaxDevices = Number(target.max_devices ?? 5);
    if (patch.max_devices !== undefined) {
      const parsed = Number(patch.max_devices);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 500) {
        return { ok: false, status: 400, message: "max_devices must be between 0 and 500." };
      }
      nextMaxDevices = Math.floor(parsed);
    }

    const actorId = actor?.id || "";
    const isSelf = actorId === target.id;
    if (isSelf && (!nextActive || nextRole !== "admin")) {
      return { ok: false, status: 400, message: "You cannot disable or demote your own active admin account." };
    }

    const activeAdmins = countActiveAdmins();
    const targetIsActiveAdmin = target.role === "admin" && Boolean(target.active) && target.status !== "suspended";
    const losingActiveAdmin = targetIsActiveAdmin && (!nextActive || nextRole !== "admin");
    if (losingActiveAdmin && activeAdmins <= 1) {
      return { ok: false, status: 400, message: "At least one active admin account must remain." };
    }

    const now = new Date().toISOString();
    if (patch.password !== undefined && String(patch.password).length > 0) {
      const pwErr = validatePassword(patch.password, 8);
      if (pwErr) return { ok: false, status: 400, message: pwErr };
      db.prepare(
        "UPDATE users SET role = ?, active = ?, status = ?, max_devices = ?, password_hash = ?, updated_at = ? WHERE id = ?"
      ).run(nextRole, nextActive ? 1 : 0, nextStatus, nextMaxDevices, hashPassword(patch.password), now, targetId);
    } else {
      db.prepare(
        "UPDATE users SET role = ?, active = ?, status = ?, max_devices = ?, updated_at = ? WHERE id = ?"
      ).run(nextRole, nextActive ? 1 : 0, nextStatus, nextMaxDevices, now, targetId);
    }

    if (!nextActive) {
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(targetId);
      db.prepare("DELETE FROM oauth_tokens WHERE user_id = ?").run(targetId);
      const owned = db
        .prepare("SELECT id FROM devices WHERE user_id = ?")
        .all(targetId)
        .map((r) => r.id);
      if (owned.length > 0) {
        onDevicesRevoked?.(owned, "User suspended by administrator");
      }
    }

    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(targetId);
    return {
      ok: true,
      status: 200,
      message: `Updated ${updated.email}.`,
      user: toPublicUser(updated),
    };
  }

  function adminDeleteUser(actor, targetId) {
    const target = db.prepare("SELECT * FROM users WHERE id = ?").get(targetId);
    if (!target) return { ok: false, status: 404, message: "User not found." };
    if (actor?.id === target.id) {
      return { ok: false, status: 400, message: "You cannot delete your own active admin account." };
    }
    if (target.role === "admin" && Boolean(target.active) && target.status !== "suspended" && countActiveAdmins() <= 1) {
      return { ok: false, status: 400, message: "At least one active admin account must remain." };
    }

    const ownedDeviceIds = db
      .prepare("SELECT id FROM devices WHERE user_id = ?")
      .all(targetId)
      .map((r) => r.id);

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(targetId);
      db.prepare("DELETE FROM oauth_tokens WHERE user_id = ?").run(targetId);
      db.prepare("DELETE FROM mcp_clients WHERE user_id = ?").run(targetId);
      db.prepare("DELETE FROM command_logs WHERE user_id = ?").run(targetId);
      db.prepare("DELETE FROM devices WHERE user_id = ?").run(targetId);
      db.prepare("DELETE FROM users WHERE id = ?").run(targetId);
      db.exec("COMMIT");
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      return { ok: false, status: 500, message: err?.message || "Failed to delete user." };
    }
    if (ownedDeviceIds.length > 0) {
      onDevicesRevoked?.(ownedDeviceIds, "User deleted by administrator");
    }
    return { ok: true, status: 200, message: `Deleted ${target.email}.` };
  }

  // ---------------------------------------------------------------------------
  // Devices, Logs, Settings, MCP & WS Store Methods (AxonHubDO parity)
  // ---------------------------------------------------------------------------

  function findDevice(deviceId) {
    return db.prepare("SELECT * FROM devices WHERE id = ? LIMIT 1").get(deviceId) || null;
  }

  function verifyDeviceCredentials(deviceId, token) {
    if (!deviceId || !token) {
      return { ok: false, status: 401, message: "Device ID and device token are required." };
    }
    const row = findDevice(deviceId);
    if (!row) {
      return { ok: false, status: 401, message: `Unknown device '${deviceId}'.` };
    }
    if (!safeEqualText(sha256Hex(token), row.token_hash)) {
      return { ok: false, status: 401, message: `Invalid token for device '${deviceId}'.` };
    }
    const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(row.user_id);
    if (owner && (!owner.active || owner.status === "suspended")) {
      return { ok: false, status: 403, message: "Device owner account is suspended." };
    }
    return {
      ok: true,
      message: "Token valid.",
      userId: row.user_id,
      paused: row.paused === 1,
    };
  }

  function verifyMcpAccess(deviceId, token) {
    const check = verifyDeviceCredentials(deviceId, token);
    if (!check.ok) return check;
    if (check.paused) {
      return { ok: false, status: 423, message: `Device '${deviceId}' is paused.` };
    }
    return check;
  }

  function getMcpEncryptionSecret() {
    const envSecret = String(process.env.MCP_TOKEN_SECRET || "").trim();
    if (envSecret) return envSecret;
    const existing = db
      .prepare("SELECT value FROM internal_secrets WHERE key = 'mcp_token_enc_secret' LIMIT 1")
      .get();
    if (existing?.value) return String(existing.value);
    const generated = crypto.randomBytes(32).toString("hex");
    db.prepare(
      "INSERT OR IGNORE INTO internal_secrets (key, value) VALUES ('mcp_token_enc_secret', ?)"
    ).run(generated);
    const row = db
      .prepare("SELECT value FROM internal_secrets WHERE key = 'mcp_token_enc_secret' LIMIT 1")
      .get();
    return String(row?.value || generated);
  }

  function ensureUserMcpHubToken(userId, forceRotate = false) {
    if (!userId || userId === "admin-key") {
      return {
        ok: false,
        status: 400,
        message: "Unified MCP hub token requires a registered user account.",
      };
    }
    const userRow = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(userId);
    if (!userRow) {
      return { ok: false, status: 404, message: "User account not found." };
    }
    if (!userRow.active || userRow.status === "suspended") {
      return { ok: false, status: 403, message: "User account is suspended." };
    }

    const secret = getMcpEncryptionSecret();
    if (!forceRotate && userRow.mcp_token_hash && userRow.mcp_token_enc) {
      const decrypted = decryptMcpTokenNode(userRow.mcp_token_enc, secret);
      if (decrypted && safeEqualText(sha256Hex(decrypted), userRow.mcp_token_hash)) {
        return { ok: true, status: 200, token: decrypted };
      }
    }

    const token = `axm_${crypto.randomBytes(24).toString("hex")}`;
    const tokenHash = sha256Hex(token);
    const tokenEnc = encryptMcpTokenNode(token, secret);
    db.prepare("UPDATE users SET mcp_token_hash = ?, mcp_token_enc = ? WHERE id = ?").run(
      tokenHash,
      tokenEnc,
      userId
    );
    return { ok: true, status: 200, token };
  }

  function getUserMcpHubToken(userId) {
    return ensureUserMcpHubToken(userId, false);
  }

  function rotateUserMcpHubToken(userId) {
    return ensureUserMcpHubToken(userId, true);
  }

  function verifyMcpHubToken(token) {
    const clean = String(token || "").trim();
    if (!clean) {
      return {
        ok: false,
        status: 401,
        message: "Unified MCP hub token (?token= or Bearer) is required.",
      };
    }
    const hash = sha256Hex(clean);
    const userRow = db
      .prepare("SELECT * FROM users WHERE mcp_token_hash = ? LIMIT 1")
      .get(hash);
    if (!userRow || !userRow.mcp_token_hash || !safeEqualText(hash, userRow.mcp_token_hash)) {
      return { ok: false, status: 401, message: "Invalid unified MCP hub token." };
    }
    if (!userRow.active || userRow.status === "suspended") {
      return { ok: false, status: 403, message: "Account is suspended." };
    }
    return {
      ok: true,
      status: 200,
      userId: userRow.id,
      userEmail: userRow.email,
      message: "Unified MCP token valid.",
    };
  }

  function findDuplicateNickname(userId, nickname, excludeDeviceId = "") {
    if (excludeDeviceId) {
      return (
        db
          .prepare(
            `SELECT id FROM devices
             WHERE user_id = ? AND LOWER(TRIM(nickname)) = LOWER(TRIM(?)) AND id != ?
             LIMIT 1`
          )
          .get(userId, nickname, excludeDeviceId) || null
      );
    }
    return (
      db
        .prepare(
          `SELECT id FROM devices
           WHERE user_id = ? AND LOWER(TRIM(nickname)) = LOWER(TRIM(?))
           LIMIT 1`
        )
        .get(userId, nickname) || null
    );
  }

  function markDeviceAuthenticated(deviceId, { name = null, osInfo = null } = {}) {
    const now = new Date().toISOString();
    const row = findDevice(deviceId);
    if (!row) return;
    const nextStatus = row.paused === 1 ? "paused" : "online";
    db.prepare(
      `UPDATE devices
       SET status = ?,
           name = COALESCE(?, name),
           nickname = CASE WHEN TRIM(COALESCE(nickname, '')) = '' THEN COALESCE(?, name, id) ELSE nickname END,
           os_info = COALESCE(?, os_info),
           last_seen = ?
       WHERE id = ?`
    ).run(nextStatus, name, name, osInfo, now, deviceId);
  }

  function markDeviceDisconnected(deviceId) {
    const row = findDevice(deviceId);
    if (row && row.paused !== 1) {
      db.prepare("UPDATE devices SET status = 'offline' WHERE id = ?").run(deviceId);
    }
  }

  function recordDeviceHeartbeat(deviceId, msg = {}) {
    const row = findDevice(deviceId);
    if (!row) return;
    const now = new Date().toISOString();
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
            : row.paused === 1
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

    db.prepare(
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
       WHERE id = ?`
    ).run(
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
  }

  function listUserDevices(userId, hasLiveSocketFn = () => false) {
    const rows = db
      .prepare("SELECT * FROM devices WHERE user_id = ? ORDER BY COALESCE(last_seen, created_at) DESC")
      .all(userId);
    return rows.map((row) => toPublicDevice(row, hasLiveSocketFn(row.id)));
  }

  function resolveUserDevice(userId, target, hasLiveSocketFn = () => false) {
    const devices = listUserDevices(userId, hasLiveSocketFn);
    return resolveDeviceFromList(devices, target);
  }

  function registerUserDevice({ userId, id, name, nickname }) {
    const cleanUserId = String(userId || "").trim();
    if (!cleanUserId || cleanUserId === "admin-key") {
      return {
        ok: false,
        status: 403,
        body: { ok: false, message: "Workspace requires a registered user or admin email account." },
      };
    }
    const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(cleanUserId);
    if (!owner) {
      return {
        ok: false,
        status: 404,
        body: { ok: false, message: "User account not found." },
      };
    }
    const maxDevices = Number(owner.max_devices ?? 5);

    const countRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM devices WHERE user_id = ?")
      .get(userId);
    const existingCount = Number(countRow?.cnt || 0);
    if (existingCount >= maxDevices) {
      return {
        ok: false,
        status: 403,
        body: { ok: false, message: `Device quota exceeded (max ${maxDevices} devices).` },
      };
    }

    const devId = (id || `pc-${crypto.randomBytes(4).toString("hex")}`).trim();
    if (!/^[a-zA-Z0-9._-]{2,64}$/.test(devId)) {
      return {
        ok: false,
        status: 400,
        body: {
          ok: false,
          message: "Device ID must be 2–64 characters using letters, numbers, '.', '_' or '-'.",
        },
      };
    }

    if (findDevice(devId)) {
      return {
        ok: false,
        status: 409,
        body: { ok: false, message: `Device '${devId}' already exists.` },
      };
    }

    const rawNickname =
      typeof nickname === "string" && nickname.trim()
        ? nickname
        : typeof name === "string" && name.trim()
          ? name
          : devId;
    const nickCheck = validateDeviceNickname(rawNickname);
    if (!nickCheck.ok) {
      return {
        ok: false,
        status: 400,
        body: { ok: false, message: nickCheck.message },
      };
    }
    const cleanNickname = nickCheck.value;

    if (findDuplicateNickname(userId, cleanNickname)) {
      return {
        ok: false,
        status: 409,
        body: {
          ok: false,
          message: `NicknameConflict: Device nickname "${cleanNickname}" is already in use.`,
        },
      };
    }

    const token = `axd_${crypto.randomBytes(24).toString("hex")}`;
    const tokenHash = sha256Hex(token);
    const now = new Date().toISOString();
    const devName = (typeof name === "string" && name.trim()) || cleanNickname;

    db.prepare(
      `INSERT INTO devices (id, user_id, name, nickname, token_hash, status, paused, created_at)
       VALUES (?, ?, ?, ?, ?, 'offline', 0, ?)`
    ).run(devId, userId, devName, cleanNickname, tokenHash, now);

    const created = findDevice(devId);
    return {
      ok: true,
      status: 201,
      body: {
        ok: true,
        message: `Device '${cleanNickname}' registered.`,
        device: toPublicDevice(created, false),
        token,
        device_token: token,
      },
    };
  }

  function updateDeviceNickname({ userId, deviceId, nickname }, hasLiveSocket = false) {
    const row = findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return {
        ok: false,
        status: 404,
        body: { ok: false, message: `Device '${deviceId}' not found.` },
      };
    }
    const check = validateDeviceNickname(nickname);
    if (!check.ok) {
      return { ok: false, status: 400, body: { ok: false, message: check.message } };
    }
    if (findDuplicateNickname(userId, check.value, deviceId)) {
      return {
        ok: false,
        status: 409,
        body: {
          ok: false,
          message: `NicknameConflict: Device nickname "${check.value}" is already in use.`,
        },
      };
    }
    db.prepare("UPDATE devices SET nickname = ?, name = ? WHERE id = ? AND user_id = ?").run(
      check.value,
      check.value,
      deviceId,
      userId
    );
    const updated = findDevice(deviceId);
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: `Nickname saved: "${check.value}"`,
        device: toPublicDevice(updated, hasLiveSocket),
      },
    };
  }

  function updateUserDevice(userId, deviceId, patch = {}, hasLiveSocket = false) {
    const row = findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return {
        ok: false,
        status: 404,
        body: { ok: false, message: `Device '${deviceId}' not found.` },
      };
    }
    if (patch.nickname === undefined && typeof patch.paused !== "boolean") {
      return {
        ok: false,
        status: 400,
        body: { ok: false, message: "Provide 'nickname' or 'paused' to update the device." },
      };
    }

    let message = `Device '${deviceId}' updated.`;
    let pausedChanged = false;
    let nextPausedVal = row.paused === 1;

    if (patch.nickname !== undefined) {
      const nickRes = updateDeviceNickname(
        { userId, deviceId, nickname: patch.nickname },
        hasLiveSocket
      );
      if (!nickRes.ok) return nickRes;
      message = nickRes.body.message;
    }

    if (typeof patch.paused === "boolean") {
      const pauseRes = toggleUserDevicePause(userId, deviceId, patch.paused, hasLiveSocket);
      if (!pauseRes.ok) return pauseRes;
      pausedChanged = true;
      nextPausedVal = pauseRes.body.device.paused;
      if (patch.nickname === undefined) {
        return { ...pauseRes, pausedChanged, paused: nextPausedVal };
      }
    }

    const updated = findDevice(deviceId);
    return {
      ok: true,
      status: 200,
      pausedChanged,
      paused: nextPausedVal,
      body: {
        ok: true,
        message,
        device: toPublicDevice(updated, hasLiveSocket),
      },
    };
  }

  function getUserDevice(userId, deviceId, hasLiveSocketFn = () => false) {
    const row = findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return { ok: false, status: 404, body: { ok: false, message: `Device '${deviceId}' not found.` } };
    }
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: `Device '${deviceId}' loaded.`,
        device: toPublicDevice(row, hasLiveSocketFn(row.id)),
      },
    };
  }

  function rotateDeviceToken(userId, deviceId) {
    const row = findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return { ok: false, status: 404, body: { ok: false, message: `Device '${deviceId}' not found.` } };
    }
    const token = `axd_${crypto.randomBytes(24).toString("hex")}`;
    db.prepare("UPDATE devices SET token_hash = ? WHERE id = ? AND user_id = ?").run(
      sha256Hex(token),
      deviceId,
      userId
    );
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: `Rotated token for '${deviceId}'.`,
        deviceId,
        token,
      },
    };
  }

  function toggleUserDevicePause(userId, deviceId, paused, hasLiveSocket = false) {
    const row = findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return { ok: false, status: 404, body: { ok: false, message: `Device '${deviceId}' not found.` } };
    }
    const nextPaused = typeof paused === "boolean" ? paused : row.paused !== 1;
    const nextStatus = nextPaused ? "paused" : hasLiveSocket ? "online" : "offline";
    db.prepare("UPDATE devices SET paused = ?, status = ? WHERE id = ? AND user_id = ?").run(
      nextPaused ? 1 : 0,
      nextStatus,
      deviceId,
      userId
    );
    const updated = findDevice(deviceId);
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: nextPaused ? `Device '${deviceId}' paused.` : `Device '${deviceId}' resumed.`,
        device: toPublicDevice(updated, hasLiveSocket),
      },
    };
  }

  function deleteUserDevice(userId, deviceId) {
    const row = findDevice(deviceId);
    if (!row || row.user_id !== userId) {
      return { ok: false, status: 404, body: { ok: false, message: `Device '${deviceId}' not found.` } };
    }
    db.prepare("DELETE FROM devices WHERE id = ? AND user_id = ?").run(deviceId, userId);
    return {
      ok: true,
      status: 200,
      body: { ok: true, message: `Device '${deviceId}' removed.` },
    };
  }

  function writeLog(
    userId,
    deviceId,
    toolName,
    summary,
    status,
    durationMs,
    errorMessage = null,
    output = null,
    deviceNickname = null
  ) {
    const safeOutput = typeof output === "string" ? output.slice(0, 32768) : null;
    const existingDev = deviceNickname ? null : findDevice(deviceId);
    const resolvedNickname =
      deviceNickname || existingDev?.nickname || existingDev?.name || deviceId;
    db.prepare(
      `INSERT INTO command_logs (user_id, device_id, device_nickname, tool_name, summary, status, duration_ms, error_message, output, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      deviceId,
      resolvedNickname,
      toolName,
      summary,
      status,
      durationMs,
      errorMessage,
      safeOutput,
      new Date().toISOString()
    );
  }

  function parseLimit(raw, fallback = 100) {
    const num = Number(raw || fallback);
    return Number.isFinite(num) ? Math.min(Math.max(Math.floor(num), 1), 500) : fallback;
  }

  function listUserLogs(userId, deviceId = "", limitRaw = 100) {
    const limit = parseLimit(limitRaw, 100);
    const rows = deviceId
      ? db
          .prepare(
            `SELECT l.*, d.nickname AS current_nickname
             FROM command_logs l
             LEFT JOIN devices d ON d.id = l.device_id
             WHERE l.user_id = ? AND l.device_id = ?
             ORDER BY l.id DESC LIMIT ?`
          )
          .all(userId, deviceId, limit)
      : db
          .prepare(
            `SELECT l.*, d.nickname AS current_nickname
             FROM command_logs l
             LEFT JOIN devices d ON d.id = l.device_id
             WHERE l.user_id = ?
             ORDER BY l.id DESC LIMIT ?`
          )
          .all(userId, limit);

    return {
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
    };
  }

  function listAdminStats(hasLiveSocketFn = () => false) {
    const totalUsers = Number(db.prepare("SELECT COUNT(*) AS cnt FROM users").get()?.cnt || 0);
    const devices = db.prepare("SELECT * FROM devices").all();
    let activeAgents = 0;
    let degradedAgents = 0;
    for (const d of devices) {
      if (d.paused !== 1 && hasLiveSocketFn(d.id)) {
        const ageMs = d.last_seen ? Date.now() - Date.parse(d.last_seen) : 0;
        if (Number.isNaN(ageMs) || ageMs <= HEARTBEAT_STALE_MS) {
          activeAgents += 1;
          if (d.status === "degraded") {
            degradedAgents += 1;
          }
        }
      }
    }
    const totalCalls = Number(db.prepare("SELECT COUNT(*) AS cnt FROM command_logs").get()?.cnt || 0);
    return {
      ok: true,
      stats: {
        total_users: totalUsers,
        active_agents: activeAgents,
        total_devices: devices.length,
        total_calls: totalCalls,
        system_health: degradedAgents > 0 ? "degraded" : "healthy",
      },
    };
  }

  function listAdminDevices(hasLiveSocketFn = () => false) {
    const rows = db
      .prepare(
        `SELECT d.*, u.email AS owner_email
         FROM devices d
         LEFT JOIN users u ON u.id = d.user_id
         ORDER BY COALESCE(d.last_seen, d.created_at) DESC`
      )
      .all();
    const devices = rows.map((row) => toPublicDevice(row, hasLiveSocketFn(row.id), row.owner_email));
    return {
      ok: true,
      message: `${devices.length} fleet device(s) loaded.`,
      devices,
    };
  }

  function adminKillDevice(deviceId, paused, hasLiveSocket = false) {
    const row = findDevice(deviceId);
    if (!row) {
      return { ok: false, status: 404, body: { ok: false, message: `Device '${deviceId}' not found.` } };
    }
    const nextPaused = typeof paused === "boolean" ? paused : true;
    const isLive = !nextPaused && Boolean(hasLiveSocket);
    const nextStatus = nextPaused ? "paused" : isLive ? "online" : "offline";
    db.prepare("UPDATE devices SET paused = ?, status = ? WHERE id = ?").run(
      nextPaused ? 1 : 0,
      nextStatus,
      deviceId
    );
    writeLog(
      row.user_id,
      deviceId,
      "admin.kill",
      nextPaused ? "Emergency pause + force disconnect" : "Admin resumed device",
      "ok",
      0,
      null,
      nextPaused ? "Emergency pause + force disconnect" : "Admin resumed device"
    );
    const updated = findDevice(deviceId);
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: nextPaused
          ? `Emergency kill executed on '${deviceId}'.`
          : `Device '${deviceId}' resumed by admin.`,
        device: toPublicDevice(updated, isLive),
      },
    };
  }

  function listAdminLogs(limitRaw = 150) {
    const limit = parseLimit(limitRaw, 150);
    const rows = db
      .prepare(
        `SELECT l.*, u.email AS owner_email, d.nickname AS current_nickname
         FROM command_logs l
         LEFT JOIN users u ON u.id = l.user_id
         LEFT JOIN devices d ON d.id = l.device_id
         ORDER BY l.id DESC LIMIT ?`
      )
      .all(limit);
    return {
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
    };
  }

  function updateAdminSettings(body = {}) {
    if (body.registration_enabled !== undefined) {
      setSetting(
        "registration_enabled",
        body.registration_enabled === false || body.registration_enabled === "false" ? "false" : "true"
      );
    }
    if (body.default_max_ram !== undefined && body.default_max_ram !== "") {
      const raw = Number(body.default_max_ram);
      const n = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 50), 99) : 85;
      setSetting("default_max_ram", String(n));
    }
    if (body.default_max_cpu !== undefined && body.default_max_cpu !== "") {
      const raw = Number(body.default_max_cpu);
      const n = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 50), 99) : 90;
      setSetting("default_max_cpu", String(n));
    }
    if (body.default_timeout_sec !== undefined && body.default_timeout_sec !== "") {
      const raw = Number(body.default_timeout_sec);
      const n = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 1), 30) : 15;
      setSetting("default_timeout_sec", String(n));
    }
    return {
      ok: true,
      message: "Global guardrail settings updated.",
      settings: readSettings(),
    };
  }

  // ---------------------------------------------------------------------------
  // Universal Multi-Auth MCP Clients & OAuth 2.0 (PKCE + DCR)
  // ---------------------------------------------------------------------------

  function generateMcpSecretNode(authMode, authType) {
    if (authMode === "no_auth") return `s_${crypto.randomBytes(24).toString("hex")}`;
    if (authType === "oauth2") return `axs_${crypto.randomBytes(24).toString("hex")}`;
    if (authType === "api_key") return `axm_k_${crypto.randomBytes(24).toString("hex")}`;
    if (authType === "query_token") return `axm_q_${crypto.randomBytes(24).toString("hex")}`;
    return `axm_b_${crypto.randomBytes(24).toString("hex")}`;
  }

  function toPublicMcpClientNode(row) {
    let redirectUris = [];
    if (row.redirect_uris) {
      try {
        const parsed = JSON.parse(row.redirect_uris);
        if (Array.isArray(parsed)) redirectUris = parsed.map(String);
      } catch {
        redirectUris = [];
      }
    }
    return {
      id: row.id,
      user_id: row.user_id,
      name: row.name,
      auth_mode: row.auth_mode,
      auth_type: row.auth_type,
      secret_prefix: row.secret_prefix,
      oauth_client_id: row.oauth_client_id ?? null,
      redirect_uris: redirectUris,
      status: row.status,
      last_used_at: row.last_used_at ?? null,
      created_at: row.created_at,
    };
  }

  function verifyPkceNode(verifier, challenge, method = "S256") {
    const cleanVerifier = String(verifier || "").trim();
    const cleanChallenge = String(challenge || "").trim();
    if (!cleanVerifier || !cleanChallenge) return false;
    if (method === "plain") {
      return safeEqualText(cleanVerifier, cleanChallenge);
    }
    if (method !== "S256") return false;
    const computed = crypto.createHash("sha256").update(cleanVerifier).digest("base64url");
    return safeEqualText(computed, cleanChallenge);
  }

  function findMcpClientById(clientId) {
    return db.prepare("SELECT * FROM mcp_clients WHERE id = ? LIMIT 1").get(clientId) || null;
  }

  function findMcpClientByOAuthClientId(oauthClientId) {
    return (
      db
        .prepare("SELECT * FROM mcp_clients WHERE oauth_client_id = ? LIMIT 1")
        .get(oauthClientId) || null
    );
  }

  function touchMcpClientLastUsed(clientId) {
    db.prepare("UPDATE mcp_clients SET last_used_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      clientId
    );
  }

  function listMcpClients(userId) {
    const rows = db
      .prepare("SELECT * FROM mcp_clients WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId);
    const clients = rows.map(toPublicMcpClientNode);
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: `${clients.length} MCP client(s) loaded.`,
        clients,
      },
    };
  }

  function createMcpClient({ userId, name, auth_mode, auth_type, redirect_uris, origin = "" }) {
    const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(userId);
    if (!owner || !owner.active || owner.status === "suspended") {
      return {
        ok: false,
        status: 403,
        body: { ok: false, message: "Active user account required." },
      };
    }

    const validated = validateMcpClientInput({
      name,
      authMode: auth_mode,
      authType: auth_type,
      redirectUris: redirect_uris,
    });
    if (!validated.ok) {
      return {
        ok: false,
        status: 400,
        body: { ok: false, message: validated.message },
      };
    }

    const {
      name: cleanName,
      authMode: mode,
      authType: type,
      redirectUris: uris,
    } = validated.data;
    const id = `cli_${crypto.randomBytes(6).toString("hex")}`;
    const rawSecret = generateMcpSecretNode(mode, type);
    const secretHash = sha256Hex(rawSecret);
    const secretPrefix = rawSecret.slice(0, 8);
    const oauthClientId = type === "oauth2" ? `axc_${crypto.randomBytes(12).toString("hex")}` : null;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO mcp_clients (
         id, user_id, name, auth_mode, auth_type, secret_hash, secret_prefix,
         oauth_client_id, redirect_uris, status, last_used_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, ?)`
    ).run(
      id,
      userId,
      cleanName,
      mode,
      type,
      secretHash,
      secretPrefix,
      oauthClientId,
      uris.length > 0 ? JSON.stringify(uris) : null,
      now
    );

    const created = findMcpClientById(id);
    const client = toPublicMcpClientNode(created);
    const endpointUrl = buildClientEndpointUrl({
      origin,
      clientId: client.id,
      authMode: client.auth_mode,
      authType: client.auth_type,
      rawSecret,
    });
    return {
      ok: true,
      status: 201,
      body: {
        ok: true,
        message: `MCP client "${cleanName}" created.`,
        client,
        rawSecret,
        endpointUrl,
      },
    };
  }

  function rotateMcpClientSecret({ userId, clientId, origin = "" }) {
    const row = findMcpClientById(clientId);
    if (!row || row.user_id !== userId) {
      return {
        ok: false,
        status: 404,
        body: { ok: false, message: `MCP client '${clientId}' not found.` },
      };
    }
    const rawSecret = generateMcpSecretNode(row.auth_mode, row.auth_type);
    const secretHash = sha256Hex(rawSecret);
    const secretPrefix = rawSecret.slice(0, 8);

    db.prepare(
      `UPDATE mcp_clients SET secret_hash = ?, secret_prefix = ?, status = 'active' WHERE id = ? AND user_id = ?`
    ).run(secretHash, secretPrefix, clientId, userId);

    if (row.oauth_client_id) {
      db.prepare("DELETE FROM oauth_tokens WHERE client_id = ?").run(row.oauth_client_id);
    }

    const updated = toPublicMcpClientNode(findMcpClientById(clientId));
    const endpointUrl = buildClientEndpointUrl({
      origin,
      clientId: updated.id,
      authMode: updated.auth_mode,
      authType: updated.auth_type,
      rawSecret,
    });
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: `Secret rotated for "${updated.name}".`,
        client: updated,
        rawSecret,
        endpointUrl,
      },
    };
  }

  function toggleMcpClientStatus({ userId, clientId, status, name }) {
    const row = findMcpClientById(clientId);
    if (!row || row.user_id !== userId) {
      return {
        ok: false,
        status: 404,
        body: { ok: false, message: `MCP client '${clientId}' not found.` },
      };
    }

    let nextName = row.name;
    if (name !== undefined) {
      const cleanName = String(name || "").trim();
      if (cleanName.length < 2 || cleanName.length > 64) {
        return {
          ok: false,
          status: 400,
          body: { ok: false, message: "Client name must be between 2 and 64 characters." },
        };
      }
      nextName = cleanName;
    }

    const nextStatus =
      status === "active" || status === "revoked"
        ? status
        : row.status === "active"
          ? "revoked"
          : "active";

    db.prepare("UPDATE mcp_clients SET name = ?, status = ? WHERE id = ? AND user_id = ?").run(
      nextName,
      nextStatus,
      clientId,
      userId
    );

    if (nextStatus === "revoked" && row.oauth_client_id) {
      db.prepare("DELETE FROM oauth_tokens WHERE client_id = ?").run(row.oauth_client_id);
    }

    const updated = toPublicMcpClientNode(findMcpClientById(clientId));
    const message =
      name !== undefined && status === undefined
        ? `MCP client renamed to "${updated.name}".`
        : nextStatus === "revoked"
          ? `MCP client "${updated.name}" revoked.`
          : `MCP client "${updated.name}" enabled.`;

    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message,
        client: updated,
      },
    };
  }

  function deleteMcpClient({ userId, clientId }) {
    const row = findMcpClientById(clientId);
    if (!row || row.user_id !== userId) {
      return {
        ok: false,
        status: 404,
        body: { ok: false, message: `MCP client '${clientId}' not found.` },
      };
    }
    if (row.oauth_client_id) {
      db.prepare("DELETE FROM oauth_tokens WHERE client_id = ?").run(row.oauth_client_id);
    }
    db.prepare("DELETE FROM mcp_clients WHERE id = ? AND user_id = ?").run(clientId, userId);
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: `MCP client "${row.name}" deleted.`,
      },
    };
  }

  function authenticateMcpRequest({
    clientId = "",
    secretSlug = "",
    bearerToken = "",
    apiKey = "",
    queryToken = "",
  } = {}) {
    const nowMs = Date.now();
    const cid = String(clientId || "").trim();
    const slug = String(secretSlug || "").trim();
    const bearer = String(bearerToken || "").trim();
    const key = String(apiKey || "").trim();
    const qtok = String(queryToken || "").trim();

    // 1. No-Auth isolated path
    if (cid || slug) {
      if (!cid || !slug) {
        return { ok: false, status: 401, message: "Invalid No-Auth MCP client URL." };
      }
      const row = findMcpClientById(cid);
      if (!row || row.auth_mode !== "no_auth") {
        return { ok: false, status: 401, message: "Invalid MCP client." };
      }
      if (row.status !== "active") {
        return { ok: false, status: 401, message: `MCP client "${row.name}" is revoked.` };
      }
      if (!safeEqualText(sha256Hex(slug), row.secret_hash)) {
        return { ok: false, status: 401, message: "Invalid MCP client secret." };
      }
      const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(row.user_id);
      if (!owner || !owner.active || owner.status === "suspended") {
        return { ok: false, status: 403, message: "Account is suspended." };
      }
      touchMcpClientLastUsed(row.id);
      return {
        ok: true,
        status: 200,
        userId: owner.id,
        clientId: row.id,
        clientName: row.name,
        authType: "none",
      };
    }

    // 2. Bearer token -> OAuth 2.0 access_token, Bearer client, or legacy hub token
    if (bearer) {
      const hash = sha256Hex(bearer);

      const oauthTok = db
        .prepare(
          "SELECT * FROM oauth_tokens WHERE code_or_token_hash = ? AND kind = 'access_token' LIMIT 1"
        )
        .get(hash);
      if (oauthTok) {
        if (Number(oauthTok.expires_at) <= nowMs) {
          db.prepare("DELETE FROM oauth_tokens WHERE code_or_token_hash = ?").run(hash);
          return { ok: false, status: 401, message: "OAuth access token expired." };
        }
        const client = findMcpClientByOAuthClientId(oauthTok.client_id);
        if (!client || client.status !== "active") {
          return { ok: false, status: 401, message: "OAuth client is revoked or deleted." };
        }
        const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(oauthTok.user_id);
        if (!owner || !owner.active || owner.status === "suspended") {
          return { ok: false, status: 403, message: "Account is suspended." };
        }
        touchMcpClientLastUsed(client.id);
        return {
          ok: true,
          status: 200,
          userId: owner.id,
          clientId: client.id,
          clientName: client.name,
          authType: "oauth2",
        };
      }

      const bearerClient = db
        .prepare("SELECT * FROM mcp_clients WHERE secret_hash = ? AND auth_type = 'bearer' LIMIT 1")
        .get(hash);
      if (bearerClient && safeEqualText(hash, bearerClient.secret_hash)) {
        if (bearerClient.status !== "active") {
          return { ok: false, status: 401, message: `MCP client "${bearerClient.name}" is revoked.` };
        }
        const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(bearerClient.user_id);
        if (!owner || !owner.active || owner.status === "suspended") {
          return { ok: false, status: 403, message: "Account is suspended." };
        }
        touchMcpClientLastUsed(bearerClient.id);
        return {
          ok: true,
          status: 200,
          userId: owner.id,
          clientId: bearerClient.id,
          clientName: bearerClient.name,
          authType: "bearer",
        };
      }

      const legacy = verifyMcpHubToken(bearer);
      if (legacy.ok) {
        return {
          ok: true,
          status: 200,
          userId: legacy.userId,
          clientName: "Unified Hub Token",
          authType: "bearer",
        };
      }
      if (legacy.status === 403) return legacy;
      return { ok: false, status: 401, message: "Invalid Bearer token." };
    }

    // 3. X-API-Key header
    if (key) {
      const hash = sha256Hex(key);
      const client = db
        .prepare("SELECT * FROM mcp_clients WHERE secret_hash = ? AND auth_type = 'api_key' LIMIT 1")
        .get(hash);
      if (!client || !safeEqualText(hash, client.secret_hash)) {
        return { ok: false, status: 401, message: "Invalid API key." };
      }
      if (client.status !== "active") {
        return { ok: false, status: 401, message: `MCP client "${client.name}" is revoked.` };
      }
      const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(client.user_id);
      if (!owner || !owner.active || owner.status === "suspended") {
        return { ok: false, status: 403, message: "Account is suspended." };
      }
      touchMcpClientLastUsed(client.id);
      return {
        ok: true,
        status: 200,
        userId: owner.id,
        clientId: client.id,
        clientName: client.name,
        authType: "api_key",
      };
    }

    // 4. Query ?token= parameter
    if (qtok) {
      const hash = sha256Hex(qtok);
      const client = db
        .prepare("SELECT * FROM mcp_clients WHERE secret_hash = ? AND auth_type = 'query_token' LIMIT 1")
        .get(hash);
      if (client && safeEqualText(hash, client.secret_hash)) {
        if (client.status !== "active") {
          return { ok: false, status: 401, message: `MCP client "${client.name}" is revoked.` };
        }
        const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(client.user_id);
        if (!owner || !owner.active || owner.status === "suspended") {
          return { ok: false, status: 403, message: "Account is suspended." };
        }
        touchMcpClientLastUsed(client.id);
        return {
          ok: true,
          status: 200,
          userId: owner.id,
          clientId: client.id,
          clientName: client.name,
          authType: "query_token",
        };
      }

      const legacy = verifyMcpHubToken(qtok);
      if (legacy.ok) {
        return {
          ok: true,
          status: 200,
          userId: legacy.userId,
          clientName: "Unified Hub Token",
          authType: "query_token",
        };
      }
      if (legacy.status === 403) return legacy;
      return { ok: false, status: 401, message: "Invalid query token." };
    }

    return {
      ok: false,
      status: 401,
      message: "MCP authentication required (Bearer, X-API-Key, or ?token=).",
    };
  }

  function oauthDynamicRegister({
    client_name,
    redirect_uris,
    userId = "",
    token_endpoint_auth_method = "client_secret_post",
    clientIp = "unknown",
  } = {}) {
    const rawName = String(client_name || "Dynamic MCP Client").trim().slice(0, 64);
    const cleanName = rawName.length >= 2 ? rawName : "MCP Client";
    const parsedUris = parseRedirectUris(redirect_uris);
    if (!parsedUris.ok) {
      return {
        status: 400,
        body: { error: "invalid_redirect_uri", error_description: parsedUris.message },
      };
    }

    const authMethodRaw = String(token_endpoint_auth_method || "client_secret_post").trim();
    if (!["client_secret_post", "client_secret_basic", "none"].includes(authMethodRaw)) {
      return {
        status: 400,
        body: {
          error: "invalid_client_metadata",
          error_description: "Unsupported token_endpoint_auth_method.",
        },
      };
    }

    const cleanUserId = String(userId || "").trim();
    if (!cleanUserId) {
      const rl = consumeRateLimit(`dcr:ip:${normalizeRateIp(clientIp)}`, 20, 15 * 60_000);
      if (!rl.allowed) {
        return {
          status: 429,
          retryAfterSec: rl.retryAfterSec,
          body: {
            error: "too_many_requests",
            error_description: "Too many dynamic client registration requests. Try again later.",
          },
        };
      }

      // Prune stale unbound anonymous DCR rows older than 24 hours
      const staleCutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      db.prepare(
        "DELETE FROM mcp_clients WHERE user_id = '' AND auth_type = 'oauth2' AND created_at < ?"
      ).run(staleCutoff);

      const countRow = db
        .prepare("SELECT COUNT(*) AS cnt FROM mcp_clients WHERE user_id = '' AND auth_type = 'oauth2'")
        .get();
      if (Number(countRow?.cnt || 0) >= 100) {
        return {
          status: 429,
          body: {
            error: "too_many_requests",
            error_description:
              "Dynamic client registration limit reached. Try again later or register a client in /users/mcp-settings.",
          },
        };
      }
    }

    const isPublicClient = authMethodRaw === "none";
    const id = `cli_${crypto.randomBytes(6).toString("hex")}`;
    const oauthClientId = `axc_${crypto.randomBytes(12).toString("hex")}`;
    const rawSecret = isPublicClient ? "" : `axs_${crypto.randomBytes(24).toString("hex")}`;
    const secretHash = isPublicClient ? "" : sha256Hex(rawSecret);
    const secretPrefix = isPublicClient ? "" : rawSecret.slice(0, 8);
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO mcp_clients (
         id, user_id, name, auth_mode, auth_type, secret_hash, secret_prefix,
         oauth_client_id, redirect_uris, status, last_used_at, created_at
       ) VALUES (?, ?, ?, 'auth', 'oauth2', ?, ?, ?, ?, 'active', NULL, ?)`
    ).run(
      id,
      cleanUserId,
      cleanName,
      secretHash,
      secretPrefix,
      oauthClientId,
      JSON.stringify(parsedUris.uris),
      now
    );

    return {
      status: 201,
      body: {
        client_id: oauthClientId,
        ...(isPublicClient
          ? {}
          : { client_secret: rawSecret, client_secret_expires_at: 0 }),
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: cleanName,
        redirect_uris: parsedUris.uris,
        grant_types: isPublicClient
          ? ["authorization_code", "refresh_token"]
          : ["authorization_code", "client_credentials", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: authMethodRaw,
      },
    };
  }

  function oauthClientLookup({ client_id, redirect_uri } = {}) {
    const cid = String(client_id || "").trim();
    const ruri = String(redirect_uri || "").trim();
    const client = findMcpClientByOAuthClientId(cid);
    if (!client || client.auth_type !== "oauth2" || client.status !== "active") {
      return {
        ok: false,
        status: 400,
        error: "invalid_client",
        message: "Unknown or revoked OAuth client_id.",
      };
    }
    const pub = toPublicMcpClientNode(client);
    if (ruri) {
      if (!isValidOAuthRedirectUri(ruri)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_request",
          message: "Invalid redirect_uri.",
        };
      }
      if (pub.redirect_uris.length === 0 || !pub.redirect_uris.includes(ruri)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_request",
          message: `redirect_uri '${ruri}' is not registered for this client.`,
        };
      }
    }
    return { ok: true, status: 200, client: pub };
  }

  function oauthIssueCode({
    userId,
    client_id,
    redirect_uri,
    code_challenge = "",
    code_challenge_method = "S256",
  } = {}) {
    const uid = String(userId || "").trim();
    const cid = String(client_id || "").trim();
    const ruri = String(redirect_uri || "").trim();
    const challenge = String(code_challenge || "").trim() || null;
    const challengeMethod = String(code_challenge_method || "S256").trim() || "S256";

    if (challenge && challengeMethod !== "S256" && challengeMethod !== "plain") {
      return {
        ok: false,
        status: 400,
        error: "invalid_request",
        message: "Unsupported code_challenge_method. Expected 'S256' or 'plain'.",
      };
    }

    const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(uid);
    if (!owner || !owner.active || owner.status === "suspended") {
      return {
        ok: false,
        status: 403,
        error: "access_denied",
        message: "Active user session required.",
      };
    }

    const client = findMcpClientByOAuthClientId(cid);
    if (!client || client.auth_type !== "oauth2" || client.status !== "active") {
      return {
        ok: false,
        status: 400,
        error: "invalid_client",
        message: "Unknown or revoked OAuth client.",
      };
    }
    if (client.user_id && client.user_id !== uid) {
      return {
        ok: false,
        status: 403,
        error: "access_denied",
        message: "OAuth client belongs to another user.",
      };
    }
    if (!challenge) {
      return {
        ok: false,
        status: 400,
        error: "invalid_request",
        message: "PKCE code_challenge is required.",
      };
    }

    const pub = toPublicMcpClientNode(client);
    if (!ruri || !isValidOAuthRedirectUri(ruri)) {
      return {
        ok: false,
        status: 400,
        error: "invalid_request",
        message: "Valid redirect_uri is required.",
      };
    }
    if (pub.redirect_uris.length === 0 || !pub.redirect_uris.includes(ruri)) {
      return {
        ok: false,
        status: 400,
        error: "invalid_request",
        message: "redirect_uri does not match registered URIs.",
      };
    }

    if (!client.user_id) {
      db.prepare("UPDATE mcp_clients SET user_id = ? WHERE id = ?").run(uid, client.id);
    }

    const code = `axcode_${crypto.randomBytes(24).toString("hex")}`;
    const codeHash = sha256Hex(code);
    const now = new Date();
    const expiresAt = now.getTime() + 5 * 60 * 1000;

    db.prepare(
      `INSERT INTO oauth_tokens (
         code_or_token_hash, kind, client_id, user_id,
         code_challenge, code_challenge_method, redirect_uri, expires_at, created_at
       ) VALUES (?, 'auth_code', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      codeHash,
      cid,
      uid,
      challenge,
      challenge ? challengeMethod : null,
      ruri,
      expiresAt,
      now.toISOString()
    );

    return { ok: true, status: 200, code, expires_in: 300 };
  }

  function oauthTokenExchange({
    grant_type,
    code,
    redirect_uri,
    client_id,
    client_secret,
    code_verifier,
    refresh_token,
    clientIp = "unknown",
  } = {}) {
    const rl = consumeRateLimit(`oauth_token:ip:${normalizeRateIp(clientIp)}`, 60, 5 * 60_000);
    if (!rl.allowed) {
      return {
        status: 429,
        retryAfterSec: rl.retryAfterSec,
        body: {
          error: "too_many_requests",
          error_description: `Too many token requests. Try again in ${rl.retryAfterSec} seconds.`,
        },
      };
    }

    const grantType = String(grant_type || "").trim();
    const cid = String(client_id || "").trim();
    const secret = String(client_secret || "").trim();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    db.prepare("DELETE FROM oauth_tokens WHERE expires_at <= ?").run(nowMs);

    const issueTokenPair = (oauthCid, uid, includeRefresh) => {
      const accessToken = `axat_${crypto.randomBytes(28).toString("hex")}`;
      const accessTtlSec = 3600;
      db.prepare(
        `INSERT INTO oauth_tokens (
           code_or_token_hash, kind, client_id, user_id,
           code_challenge, code_challenge_method, redirect_uri, expires_at, created_at
         ) VALUES (?, 'access_token', ?, ?, NULL, NULL, NULL, ?, ?)`
      ).run(sha256Hex(accessToken), oauthCid, uid, nowMs + accessTtlSec * 1000, nowIso);

      let nextRefresh;
      if (includeRefresh) {
        nextRefresh = `axrt_${crypto.randomBytes(28).toString("hex")}`;
        db.prepare(
          `INSERT INTO oauth_tokens (
             code_or_token_hash, kind, client_id, user_id,
             code_challenge, code_challenge_method, redirect_uri, expires_at, created_at
           ) VALUES (?, 'refresh_token', ?, ?, NULL, NULL, NULL, ?, ?)`
        ).run(sha256Hex(nextRefresh), oauthCid, uid, nowMs + 30 * 24 * 3600 * 1000, nowIso);
      }

      return {
        status: 200,
        body: {
          access_token: accessToken,
          token_type: "Bearer",
          expires_in: accessTtlSec,
          scope: "mcp:tools",
          ...(nextRefresh ? { refresh_token: nextRefresh } : {}),
        },
      };
    };

    if (grantType === "authorization_code") {
      const rawCode = String(code || "").trim();
      const ruri = String(redirect_uri || "").trim();
      const verifier = String(code_verifier || "").trim();
      if (!rawCode) {
        return {
          status: 400,
          body: { error: "invalid_request", error_description: "code is required." },
        };
      }
      const codeHash = sha256Hex(rawCode);
      const tok = db
        .prepare(
          "SELECT * FROM oauth_tokens WHERE code_or_token_hash = ? AND kind = 'auth_code' LIMIT 1"
        )
        .get(codeHash);

      if (!tok || Number(tok.expires_at) <= nowMs) {
        return {
          status: 400,
          body: { error: "invalid_grant", error_description: "Authorization code is invalid or expired." },
        };
      }
      // Single-use code consumption
      db.prepare("DELETE FROM oauth_tokens WHERE code_or_token_hash = ?").run(codeHash);

      if (!cid || tok.client_id !== cid) {
        return {
          status: 400,
          body: { error: "invalid_grant", error_description: "client_id is required and must match authorization request." },
        };
      }
      if (tok.redirect_uri && tok.redirect_uri !== ruri) {
        return {
          status: 400,
          body: {
            error: "invalid_grant",
            error_description: "redirect_uri is required and must match the authorization request.",
          },
        };
      }

      const client = findMcpClientByOAuthClientId(tok.client_id);
      if (!client || client.status !== "active") {
        return {
          status: 401,
          body: { error: "invalid_client", error_description: "OAuth client is inactive or revoked." },
        };
      }
      const isConfidential = Boolean(client.secret_hash);
      if (isConfidential) {
        if (!secret) {
          return {
            status: 401,
            body: { error: "invalid_client", error_description: "client_secret is required for confidential OAuth clients." },
          };
        }
        if (!safeEqualText(sha256Hex(secret), client.secret_hash)) {
          return {
            status: 401,
            body: { error: "invalid_client", error_description: "Invalid client_secret." },
          };
        }
      }
      if (tok.code_challenge) {
        if (!verifyPkceNode(verifier, tok.code_challenge, tok.code_challenge_method || "S256")) {
          return {
            status: 400,
            body: {
              error: "invalid_grant",
              error_description: "PKCE code_verifier verification failed.",
            },
          };
        }
      } else {
        return {
          status: 400,
          body: {
            error: "invalid_grant",
            error_description: "PKCE code_challenge is required.",
          },
        };
      }

      touchMcpClientLastUsed(client.id);
      return issueTokenPair(tok.client_id, tok.user_id, true);
    }

    if (grantType === "client_credentials") {
      if (!cid || !secret) {
        return {
          status: 401,
          body: {
            error: "invalid_client",
            error_description: "client_id and client_secret are required.",
          },
        };
      }
      const client = findMcpClientByOAuthClientId(cid);
      if (!client || client.auth_type !== "oauth2" || client.status !== "active" || !client.secret_hash) {
        return {
          status: 401,
          body: { error: "invalid_client", error_description: "Unknown or revoked OAuth client." },
        };
      }
      if (!safeEqualText(sha256Hex(secret), client.secret_hash)) {
        return {
          status: 401,
          body: { error: "invalid_client", error_description: "Invalid client_secret." },
        };
      }
      if (!client.user_id) {
        return {
          status: 403,
          body: {
            error: "unauthorized_client",
            error_description: "Client is not bound to a user account.",
          },
        };
      }
      const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(client.user_id);
      if (!owner || !owner.active || owner.status === "suspended") {
        return {
          status: 403,
          body: { error: "access_denied", error_description: "User account is suspended." },
        };
      }
      touchMcpClientLastUsed(client.id);
      return issueTokenPair(cid, client.user_id, false);
    }

    if (grantType === "refresh_token") {
      const refTok = String(refresh_token || "").trim();
      if (!refTok) {
        return {
          status: 400,
          body: { error: "invalid_request", error_description: "refresh_token is required." },
        };
      }
      const refHash = sha256Hex(refTok);
      const tok = db
        .prepare(
          "SELECT * FROM oauth_tokens WHERE code_or_token_hash = ? AND kind = 'refresh_token' LIMIT 1"
        )
        .get(refHash);
      if (!tok || Number(tok.expires_at) <= nowMs) {
        return {
          status: 400,
          body: { error: "invalid_grant", error_description: "Refresh token is invalid or expired." },
        };
      }
      if (cid && tok.client_id !== cid) {
        return {
          status: 400,
          body: { error: "invalid_grant", error_description: "client_id mismatch." },
        };
      }
      const client = findMcpClientByOAuthClientId(tok.client_id);
      if (!client || client.status !== "active") {
        return {
          status: 401,
          body: { error: "invalid_client", error_description: "OAuth client is revoked." },
        };
      }
      if (client.secret_hash) {
        if (!secret || !safeEqualText(sha256Hex(secret), client.secret_hash)) {
          return {
            status: 401,
            body: {
              error: "invalid_client",
              error_description: "Valid client_secret is required for this confidential OAuth client.",
            },
          };
        }
      }
      const owner = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").get(tok.user_id);
      if (!owner || !owner.active || owner.status === "suspended") {
        return {
          status: 403,
          body: { error: "access_denied", error_description: "User account is suspended." },
        };
      }
      // Rotate refresh token
      db.prepare("DELETE FROM oauth_tokens WHERE code_or_token_hash = ?").run(refHash);
      touchMcpClientLastUsed(client.id);
      return issueTokenPair(tok.client_id, tok.user_id, true);
    }

    return {
      status: 400,
      body: {
        error: "unsupported_grant_type",
        error_description: `Unsupported grant_type '${grantType}'.`,
      },
    };
  }

  function close() {
    db.close();
  }

  return {
    getSetupStatus,
    getPublicStatus,
    completeInitialSetup,
    getStatus,
    bootstrapAdmin,
    login,
    loginAdmin,
    registerUser,
    verifyAdminKey,
    verifySession,
    revokeSession,
    changeOwnPassword,
    updateProfile,
    listUsers,
    adminCreateUser,
    adminUpdateUser,
    adminDeleteUser,
    readSettings,
    updateAdminSettings,
    findDevice,
    verifyDeviceCredentials,
    verifyMcpAccess,
    getUserMcpHubToken,
    rotateUserMcpHubToken,
    verifyMcpHubToken,
    listMcpClients,
    createMcpClient,
    rotateMcpClientSecret,
    toggleMcpClientStatus,
    deleteMcpClient,
    authenticateMcpRequest,
    oauthDynamicRegister,
    oauthClientLookup,
    oauthIssueCode,
    oauthTokenExchange,
    resolveUserDevice,
    markDeviceAuthenticated,
    markDeviceDisconnected,
    recordDeviceHeartbeat,
    listUserDevices,
    registerUserDevice,
    updateDeviceNickname,
    updateUserDevice,
    getUserDevice,
    rotateDeviceToken,
    toggleUserDevicePause,
    deleteUserDevice,
    writeLog,
    listUserLogs,
    listAdminStats,
    listAdminDevices,
    adminKillDevice,
    listAdminLogs,
    setOnDevicesRevoked,
    close,
  };
}
