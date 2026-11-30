import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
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

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof storedHash !== "string" || !storedHash.startsWith("scrypt:")) {
    return false;
  }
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

function toPublicUser(row) {
  if (!row) return null;
  const active = Boolean(row.active);
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: active ? "active" : "suspended",
    active,
    max_devices: 5,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,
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

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
      active INTEGER NOT NULL DEFAULT 1,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    INSERT OR IGNORE INTO system_settings (key, value) VALUES ('setup_completed', 'false');
    INSERT OR IGNORE INTO system_settings (key, value) VALUES ('registration_enabled', 'true');
  `);

  function configuredAdminKey() {
    return String(getAdminKey() || "").trim();
  }

  function countActiveAdmins() {
    const row = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1")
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

  function createSession(userId) {
    pruneExpiredSessions();
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = sha256Hex(token);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    db.prepare(
      "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
    ).run(tokenHash, userId, now.toISOString(), expiresAt);
    return { token, expiresAt };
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

  function getPublicStatus() {
    const regEnabled = getSetting("registration_enabled", "true") !== "false";
    return {
      ok: true,
      service: "online",
      active_agents: 0,
      total_devices: 0,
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

  function completeInitialSetup({ email, password }) {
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
        `INSERT INTO users (id, name, email, role, active, password_hash, created_at, updated_at, last_login_at)
         VALUES (?, ?, ?, 'admin', 1, ?, ?, ?, ?)`
      ).run(id, cleanName, cleanEmail, passwordHash, now, now, now);

      setSetting("setup_completed", "true");
      const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
      db.exec("COMMIT");

      const session = createSession(id);
      return {
        ok: true,
        status: 201,
        message: "Admin account created. System is now live.",
        user: toPublicUser(userRow),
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
        `INSERT INTO users (id, name, email, role, active, password_hash, created_at, updated_at, last_login_at)
         VALUES (?, ?, ?, 'admin', 1, ?, ?, ?, ?)`
      ).run(id, cleanName, cleanEmail, passwordHash, now, now, now);

      setSetting("setup_completed", "true");
      const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
      db.exec("COMMIT");

      const session = createSession(id);
      return {
        ok: true,
        status: 201,
        message: "Initial admin account created.",
        user: toPublicUser(userRow),
        token: session.token,
      };
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      return { ok: false, status: 500, message: err?.message || "Failed to bootstrap admin account." };
    }
  }

  function login({ email, password }) {
    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: emailErr };
    if (!String(password || "")) {
      return { ok: false, status: 400, message: "Password is required." };
    }

    const cleanEmail = normalizeEmail(email);
    const userRow = db.prepare("SELECT * FROM users WHERE email = ?").get(cleanEmail);
    const configured = configuredAdminKey();
    const matchesEnvAdminKey = configured.length > 0 && safeEqualText(password, configured);

    if (!userRow) {
      if (matchesEnvAdminKey) {
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const nameFromEmail = cleanEmail.split("@")[0] || "Admin";
        db.prepare(
          `INSERT INTO users (id, name, email, role, active, password_hash, created_at, updated_at, last_login_at)
           VALUES (?, ?, ?, 'admin', 1, ?, ?, ?, ?)`
        ).run(id, nameFromEmail, cleanEmail, hashPassword(password), now, now, now);
        const created = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
        const session = createSession(id);
        return {
          ok: true,
          status: 200,
          message: `Signed in as ${created.email}.`,
          user: toPublicUser(created),
          token: session.token,
        };
      }
      return { ok: false, status: 401, message: "Invalid email or password." };
    }

    if (!userRow.active) {
      return { ok: false, status: 403, message: "Account is disabled. Contact an administrator." };
    }

    const validPassword =
      verifyPassword(password, userRow.password_hash) ||
      (userRow.role === "admin" && matchesEnvAdminKey);

    if (!validPassword) {
      return { ok: false, status: 401, message: "Invalid email or password." };
    }

    const now = new Date().toISOString();
    db.prepare("UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?").run(now, now, userRow.id);
    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(userRow.id);
    const session = createSession(userRow.id);

    return {
      ok: true,
      status: 200,
      message: `Signed in as ${updated.email}.`,
      user: toPublicUser(updated),
      token: session.token,
    };
  }

  function loginAdmin({ adminKey, email, password }) {
    if (typeof adminKey === "string" && adminKey.trim()) {
      const configured = configuredAdminKey();
      if (!configured) {
        return { ok: false, status: 503, message: "Server ADMIN_KEY is not configured." };
      }
      if (!safeEqualText(adminKey.trim(), configured)) {
        return { ok: false, status: 401, message: "Invalid administrator key." };
      }
      let adminRow = db
        .prepare("SELECT * FROM users WHERE role = 'admin' AND active = 1 ORDER BY created_at ASC LIMIT 1")
        .get();
      if (!adminRow) {
        const now = new Date().toISOString();
        const id = "admin-key";
        db.prepare(
          `INSERT OR IGNORE INTO users (id, name, email, role, active, password_hash, created_at, updated_at, last_login_at)
           VALUES (?, 'System Administrator', 'admin@system.local', 'admin', 1, ?, ?, ?, ?)`
        ).run(id, hashPassword(configured), now, now, now);
        adminRow = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
      }
      const session = createSession(adminRow.id);
      return {
        ok: true,
        status: 200,
        message: "Administrator key verified.",
        user: toPublicUser(adminRow),
        token: session.token,
      };
    }

    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: "Admin email and password are required." };
    if (!String(password || "")) {
      return { ok: false, status: 400, message: "Admin email and password are required." };
    }

    const cleanEmail = normalizeEmail(email);
    const userRow = db.prepare("SELECT * FROM users WHERE email = ?").get(cleanEmail);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return { ok: false, status: 401, message: "Invalid administrator credentials." };
    }
    if (userRow.role !== "admin") {
      return { ok: false, status: 403, message: "Administrator privileges required." };
    }
    if (!userRow.active) {
      return { ok: false, status: 403, message: "Administrator account is suspended." };
    }

    const now = new Date().toISOString();
    db.prepare("UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?").run(now, now, userRow.id);
    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(userRow.id);
    const session = createSession(userRow.id);

    return {
      ok: true,
      status: 200,
      message: `Admin session active for ${updated.email}.`,
      user: toPublicUser(updated),
      token: session.token,
    };
  }

  function registerUser({ name, email, password }) {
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
      `INSERT INTO users (id, name, email, role, active, password_hash, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, 'user', 1, ?, ?, ?, ?)`
    ).run(id, cleanName, cleanEmail, passwordHash, now, now, now);

    const created = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    const session = createSession(id);
    return {
      ok: true,
      status: 201,
      message: `Account created for ${created.email}.`,
      user: toPublicUser(created),
      token: session.token,
    };
  }

  function verifySession(token) {
    if (!token || typeof token !== "string") return null;
    const tokenHash = sha256Hex(token);
    const row = db
      .prepare(
        `SELECT s.token_hash, s.expires_at, u.*
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash);

    if (!row) return null;
    if (row.expires_at <= new Date().toISOString() || !row.active) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return null;
    }
    return toPublicUser(row);
  }

  function revokeSession(token) {
    if (!token || typeof token !== "string") return;
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256Hex(token));
  }

  function changeOwnPassword(userId, { currentPassword, newPassword }) {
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
    const rows = db
      .prepare("SELECT * FROM users ORDER BY created_at DESC")
      .all();
    return rows.map(toPublicUser);
  }

  function adminCreateUser({ name, email, password, role }) {
    const nameErr = validateName(name);
    if (nameErr) return { ok: false, status: 400, message: nameErr };
    const emailErr = validateEmail(email);
    if (emailErr) return { ok: false, status: 400, message: emailErr };
    const pwErr = validatePassword(password, 8);
    if (pwErr) return { ok: false, status: 400, message: pwErr };
    if (role !== "admin" && role !== "user") {
      return { ok: false, status: 400, message: "Role must be admin or user." };
    }

    const cleanEmail = normalizeEmail(email);
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
    if (existing) {
      return { ok: false, status: 409, message: "An account with this email already exists." };
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO users (id, name, email, role, active, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
    ).run(id, String(name).trim(), cleanEmail, role, hashPassword(password), now, now);

    const created = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    return {
      ok: true,
      status: 201,
      message: `User ${created.email} created.`,
      user: toPublicUser(created),
    };
  }

  function adminUpdateUser(actor, targetId, patch) {
    const target = db.prepare("SELECT * FROM users WHERE id = ?").get(targetId);
    if (!target) return { ok: false, status: 404, message: "User not found." };

    const nextRole = patch.role !== undefined ? patch.role : target.role;
    const nextActive = patch.active !== undefined ? Boolean(patch.active) : Boolean(target.active);

    if (nextRole !== "admin" && nextRole !== "user") {
      return { ok: false, status: 400, message: "Role must be admin or user." };
    }

    const isSelf = actor.id === target.id;
    if (isSelf && (!nextActive || nextRole !== "admin")) {
      return { ok: false, status: 400, message: "You cannot disable or demote your own active admin account." };
    }

    const activeAdmins = countActiveAdmins();
    const losingActiveAdmin = target.role === "admin" && Boolean(target.active) && (!nextActive || nextRole !== "admin");
    if (losingActiveAdmin && activeAdmins <= 1) {
      return { ok: false, status: 400, message: "At least one active admin account must remain." };
    }

    const now = new Date().toISOString();
    if (patch.password !== undefined && String(patch.password).length > 0) {
      const pwErr = validatePassword(patch.password, 8);
      if (pwErr) return { ok: false, status: 400, message: pwErr };
      db.prepare(
        "UPDATE users SET role = ?, active = ?, password_hash = ?, updated_at = ? WHERE id = ?"
      ).run(nextRole, nextActive ? 1 : 0, hashPassword(patch.password), now, targetId);
    } else {
      db.prepare("UPDATE users SET role = ?, active = ?, updated_at = ? WHERE id = ?").run(
        nextRole,
        nextActive ? 1 : 0,
        now,
        targetId
      );
    }

    if (!nextActive) {
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(targetId);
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
    if (actor.id === target.id) {
      return { ok: false, status: 400, message: "You cannot delete your own active admin account." };
    }
    if (target.role === "admin" && Boolean(target.active) && countActiveAdmins() <= 1) {
      return { ok: false, status: 400, message: "At least one active admin account must remain." };
    }

    db.prepare("DELETE FROM users WHERE id = ?").run(targetId);
    return { ok: true, status: 200, message: `Deleted ${target.email}.` };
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
    verifySession,
    revokeSession,
    changeOwnPassword,
    updateProfile,
    listUsers,
    adminCreateUser,
    adminUpdateUser,
    adminDeleteUser,
    close,
  };
}
