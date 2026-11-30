import {
  canManageUsers,
  canModifyTargetUser,
  normalizeEmail,
  validateLoginInput,
  validatePassword,
  validateRegisterInput,
} from "./authLogic";

const USERS_KEY = "axondesk.demo.users.v1";
const SESSION_KEY = "axondesk.demo.session.v1";

const SEED_USERS = [
  {
    id: "demo-admin-1",
    name: "Demo Admin",
    email: "admin@axondesk.local",
    role: "admin",
    active: true,
    password: "AdminDemo#2026",
    createdAt: "2026-11-30T00:00:00.000Z",
    lastLoginAt: null,
  },
  {
    id: "demo-user-1",
    name: "Demo Operator",
    email: "user@axondesk.local",
    role: "user",
    active: true,
    password: "UserDemo#2026",
    createdAt: "2026-11-30T00:00:00.000Z",
    lastLoginAt: null,
  },
];

function readUsers() {
  try {
    const raw = sessionStorage.getItem(USERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  const initial = SEED_USERS.map((u) => ({ ...u }));
  writeUsers(initial);
  return initial;
}

function writeUsers(users) {
  try {
    sessionStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {}
}

function toPublic(u) {
  if (!u) return null;
  const { password: _ignored, ...rest } = u;
  return rest;
}

function readSessionUserId() {
  try {
    return sessionStorage.getItem(SESSION_KEY) || null;
  } catch {
    return null;
  }
}

function writeSessionUserId(id) {
  try {
    if (id) sessionStorage.setItem(SESSION_KEY, id);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {}
}

export function createDemoAuthAdapter() {
  return {
    async getStatus() {
      return { ok: true, mode: "demo", needsBootstrap: false, adminKeyConfigured: false };
    },

    async getSession() {
      const uid = readSessionUserId();
      if (!uid) return { ok: false, user: null };
      const users = readUsers();
      const found = users.find((u) => u.id === uid && u.active);
      if (!found) {
        writeSessionUserId(null);
        return { ok: false, user: null };
      }
      return { ok: true, user: toPublic(found) };
    },

    async login({ email, password }) {
      const err = validateLoginInput({ email, password });
      if (err) return { ok: false, message: err };

      const cleanEmail = normalizeEmail(email);
      const users = readUsers();
      const idx = users.findIndex((u) => u.email === cleanEmail);
      if (idx === -1 || users[idx].password !== password) {
        return { ok: false, message: "Invalid demo email or password." };
      }
      if (!users[idx].active) {
        return { ok: false, message: "Account is disabled." };
      }
      users[idx] = { ...users[idx], lastLoginAt: new Date().toISOString() };
      writeUsers(users);
      writeSessionUserId(users[idx].id);
      return { ok: true, message: `Signed in as ${users[idx].email} (Demo).`, user: toPublic(users[idx]) };
    },

    async register({ name, email, password }) {
      const err = validateRegisterInput({ name, email, password });
      if (err) return { ok: false, message: err };

      const cleanEmail = normalizeEmail(email);
      const users = readUsers();
      if (users.some((u) => u.email === cleanEmail)) {
        return { ok: false, message: "An account with this email already exists." };
      }
      const created = {
        id: `demo-${Date.now()}`,
        name: name.trim(),
        email: cleanEmail,
        role: "user",
        active: true,
        password,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      };
      writeUsers([created, ...users]);
      writeSessionUserId(created.id);
      return { ok: true, message: `Demo account created for ${created.email}.`, user: toPublic(created) };
    },

    async bootstrap() {
      return { ok: false, message: "Bootstrap is only used in production mode." };
    },

    async logout() {
      writeSessionUserId(null);
      return { ok: true, message: "Signed out (Demo)." };
    },

    async changePassword({ currentPassword, newPassword }) {
      const uid = readSessionUserId();
      const users = readUsers();
      const idx = users.findIndex((u) => u.id === uid);
      if (idx === -1) return { ok: false, message: "Authentication required." };
      if (users[idx].password !== currentPassword) {
        return { ok: false, message: "Current password is incorrect." };
      }
      const pwErr = validatePassword(newPassword, 8);
      if (pwErr) return { ok: false, message: pwErr };
      users[idx] = { ...users[idx], password: newPassword };
      writeUsers(users);
      return { ok: true, message: "Password updated (Demo)." };
    },

    async listUsers() {
      const uid = readSessionUserId();
      const users = readUsers();
      const actor = users.find((u) => u.id === uid);
      if (!canManageUsers(actor)) {
        return { ok: false, message: "Admin privileges required.", users: [] };
      }
      return { ok: true, users: users.map(toPublic) };
    },

    async createUser({ name, email, password, role }) {
      const uid = readSessionUserId();
      const users = readUsers();
      const actor = users.find((u) => u.id === uid);
      if (!canManageUsers(actor)) {
        return { ok: false, message: "Admin privileges required." };
      }
      const err = validateRegisterInput({ name, email, password });
      if (err) return { ok: false, message: err };
      if (role !== "admin" && role !== "user") {
        return { ok: false, message: "Role must be admin or user." };
      }
      const cleanEmail = normalizeEmail(email);
      if (users.some((u) => u.email === cleanEmail)) {
        return { ok: false, message: "An account with this email already exists." };
      }
      const created = {
        id: `demo-${Date.now()}`,
        name: name.trim(),
        email: cleanEmail,
        role,
        active: true,
        password,
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
      };
      writeUsers([created, ...users]);
      return { ok: true, message: `User ${created.email} created (Demo).`, user: toPublic(created) };
    },

    async updateUser(targetId, patch) {
      const uid = readSessionUserId();
      const users = readUsers();
      const actor = users.find((u) => u.id === uid);
      const idx = users.findIndex((u) => u.id === targetId);
      const target = idx === -1 ? null : users[idx];
      const activeAdminCount = users.filter((u) => u.role === "admin" && u.active).length;

      let action = "promote";
      if (patch.active === false) action = "disable";
      else if (patch.active === true) action = "enable";
      else if (patch.role === "user") action = "demote";

      const check = canModifyTargetUser(actor, target, action, activeAdminCount);
      if (!check.ok) return { ok: false, message: check.message };

      users[idx] = {
        ...target,
        role: patch.role ?? target.role,
        active: patch.active !== undefined ? Boolean(patch.active) : target.active,
      };
      writeUsers(users);
      return { ok: true, message: `Updated ${users[idx].email} (Demo).`, user: toPublic(users[idx]) };
    },

    async deleteUser(targetId) {
      const uid = readSessionUserId();
      const users = readUsers();
      const actor = users.find((u) => u.id === uid);
      const target = users.find((u) => u.id === targetId);
      const activeAdminCount = users.filter((u) => u.role === "admin" && u.active).length;

      const check = canModifyTargetUser(actor, target, "delete", activeAdminCount);
      if (!check.ok) return { ok: false, message: check.message };

      writeUsers(users.filter((u) => u.id !== targetId));
      return { ok: true, message: `Deleted ${target.email} (Demo).` };
    },
  };
}
