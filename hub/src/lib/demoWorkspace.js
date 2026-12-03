/**
 * Dev-only simulation store (ONLY imported when import.meta.env.DEV === true).
 * Tree-shaken completely out of production `hub/dist/` bundles.
 */

import { validateDeviceNickname } from "./deviceNickname.js";
import {
  buildClientEndpointUrl,
  validateMcpClientInput,
} from "./mcpClients.js";

const STORE_KEY = "axondesk.dev.workspace.v1";
const SESSION_KEY = "axondesk.dev.session.v1";

function createDemoMcpToken() {
  return `axm_demo_${Math.random().toString(16).slice(2, 14)}${Math.random().toString(16).slice(2, 10)}`;
}

function buildDemoMcpUrl(token) {
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  return `${origin}/mcp/hub?token=${encodeURIComponent(token)}`;
}

function createSeedState() {
  const now = new Date().toISOString();
  return {
    users: [
      {
        id: "demo-user-1",
        name: "Demo Operator",
        email: "user@axondesk.local",
        password: "UserDemo#2026",
        role: "user",
        status: "active",
        active: true,
        max_devices: 5,
        mcp_token: createDemoMcpToken(),
        created_at: "2026-11-30T00:00:00.000Z",
      },
    ],
    devices: [
      {
        id: "pc-office-01",
        user_id: "demo-user-1",
        nickname: "Office-Workstation",
        name: "Office-Workstation",
        hostname: "Office-Workstation",
        status: "online",
        was_online: true,
        os: "Windows 11 Pro",
        os_info: "Windows 11 Pro",
        cpu_percent: 14.2,
        ram_percent: 42.5,
        ram_used_mb: 6963,
        ram_total_mb: 16384,
        lastSeen: now,
        last_seen: now,
        paused: false,
        created_at: "2026-11-30T00:00:00.000Z",
      },
      {
        id: "pc-build-02",
        user_id: "demo-admin-1",
        nickname: "Build-Runner",
        name: "Build-Runner",
        hostname: "Build-Runner",
        status: "offline",
        was_online: false,
        os: "Windows 11 Enterprise",
        os_info: "Windows 11 Enterprise",
        cpu_percent: 0,
        ram_percent: 0,
        ram_used_mb: 0,
        ram_total_mb: 32768,
        lastSeen: "2026-11-30T04:15:00.000Z",
        last_seen: "2026-11-30T04:15:00.000Z",
        paused: false,
        created_at: "2026-11-30T00:00:00.000Z",
      },
    ],
    logs: [
      {
        id: 1,
        time: now,
        created_at: now,
        user_id: "demo-user-1",
        deviceId: "pc-office-01",
        device_id: "pc-office-01",
        device_nickname: "Office-Workstation",
        tool: "get_system_info",
        tool_name: "get_system_info",
        command: "get_system_info",
        summary: "get_system_info {}",
        status: "ok",
        ok: true,
        duration_ms: 42,
        message: "Telemetry synced.",
        output: "Windows 11 Pro | CPU 14.2% | RAM 42.5%",
      },
    ],
    mcp_clients: [
      {
        id: "cli_demo01",
        user_id: "demo-user-1",
        name: "ChatGPT Connector",
        auth_mode: "no_auth",
        auth_type: "none",
        secret_prefix: "axn_9f42",
        oauth_client_id: null,
        redirect_uris: [],
        status: "active",
        last_used_at: now,
        created_at: "2026-11-30T00:00:00.000Z",
      },
      {
        id: "cli_demo02",
        user_id: "demo-user-1",
        name: "Claude Desktop",
        auth_mode: "auth",
        auth_type: "bearer",
        secret_prefix: "axb_7c1e",
        oauth_client_id: null,
        redirect_uris: [],
        status: "active",
        last_used_at: null,
        created_at: "2026-11-30T00:00:00.000Z",
      },
    ],
    settings: {
      setup_completed: "false",
      registration_enabled: "true",
      default_max_ram: "85",
      default_max_cpu: "90",
      default_timeout_sec: "15",
    },
  };
}

function readState() {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  const seed = createSeedState();
  writeState(seed);
  return seed;
}

function writeState(state) {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {}
}

function readSessionId() {
  try {
    return sessionStorage.getItem(SESSION_KEY) || "";
  } catch {
    return "";
  }
}

function writeSessionId(id) {
  try {
    if (id) sessionStorage.setItem(SESSION_KEY, id);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {}
}

function sanitizeUser(u, state) {
  if (!u) return null;
  const { password: _pw, mcp_token: _tok, ...rest } = u;
  const deviceCount = state.devices.filter((d) => d.user_id === u.id).length;
  return { ...rest, active: u.status === "active", device_count: deviceCount };
}

function getCurrentUser(state) {
  const uid = readSessionId();
  if (!uid) return null;
  const user = state.users.find((u) => u.id === uid && u.status === "active");
  return user || null;
}

export const demoWorkspace = {
  async getSetupStatus() {
    const state = readState();
    const adminCount = state.users.filter((u) => u.role === "admin").length;
    const initialized = state.settings.setup_completed === "true" || adminCount > 0;
    return { ok: true, initialized };
  },

  async completeInitialSetup({ email, password }) {
    const state = readState();
    const adminCount = state.users.filter((u) => u.role === "admin").length;
    if (state.settings.setup_completed === "true" || adminCount > 0) {
      return { ok: false, message: "Initial admin setup is already completed." };
    }
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanPassword = String(password || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, message: "Enter a valid email address." };
    }
    if (cleanPassword.length < 8 || cleanPassword.length > 128) {
      return { ok: false, message: "Password must be between 8 and 128 characters." };
    }
    const localPart = cleanEmail.split("@")[0]?.trim() || "Administrator";
    const created = {
      id: `demo-admin-${Date.now()}`,
      name: localPart.length >= 2 ? localPart.slice(0, 80) : "Administrator",
      email: cleanEmail,
      password: cleanPassword,
      role: "admin",
      status: "active",
      active: true,
      max_devices: 25,
      created_at: new Date().toISOString(),
    };
    state.users.unshift(created);
    for (const d of state.devices) {
      if (d.user_id === "demo-admin-1") {
        d.user_id = created.id;
      }
    }
    state.settings.setup_completed = "true";
    writeState(state);
    writeSessionId(created.id);
    return {
      ok: true,
      message: "Admin account created. System is now live.",
      user: sanitizeUser(created, state),
      sessionToken: "demo-admin-session",
    };
  },

  async getPublicStatus() {
    const state = readState();
    const activeAgents = state.devices.filter((d) => d.status === "online" && !d.paused).length;
    return {
      ok: true,
      service: "online",
      active_agents: activeAgents,
      total_devices: state.devices.length,
      registration_enabled: state.settings.registration_enabled !== "false",
    };
  },

  async getSession() {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) {
      writeSessionId("");
      return { ok: false, user: null, mode: "demo" };
    }
    return { ok: true, user: sanitizeUser(user, state), mode: "demo" };
  },

  async loginUser({ email, password }) {
    const clean = String(email || "").trim().toLowerCase();
    const state = readState();
    const user = state.users.find((u) => u.email === clean);
    if (!user || user.password !== password) {
      return { ok: false, message: "Invalid demo email or password." };
    }
    if (user.status !== "active") {
      return { ok: false, message: "Account is suspended by administrator." };
    }
    writeSessionId(user.id);
    return {
      ok: true,
      message: `Signed in as ${user.email} (Demo).`,
      user: sanitizeUser(user, state),
    };
  },

  async registerUser({ name, email, password }) {
    const state = readState();
    const adminCount = state.users.filter((u) => u.role === "admin").length;
    if (state.settings.setup_completed !== "true" && adminCount === 0) {
      return { ok: false, message: "Initial admin setup must be completed first." };
    }
    if (state.settings.registration_enabled === "false") {
      return { ok: false, message: "Registration is currently disabled by administrator." };
    }
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (cleanName.length < 2) return { ok: false, message: "Name must be at least 2 characters." };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, message: "Enter a valid email address." };
    }
    if (String(password || "").length < 8 || String(password || "").length > 128) {
      return { ok: false, message: "Password must be between 8 and 128 characters." };
    }
    if (state.users.some((u) => u.email === cleanEmail)) {
      return { ok: false, message: "An account with this email already exists." };
    }
    const created = {
      id: `demo-${Date.now()}`,
      name: cleanName,
      email: cleanEmail,
      password,
      role: "user",
      status: "active",
      active: true,
      max_devices: 5,
      created_at: new Date().toISOString(),
    };
    state.users.unshift(created);
    writeState(state);
    writeSessionId(created.id);
    return {
      ok: true,
      message: `Demo account created for ${created.email}.`,
      user: sanitizeUser(created, state),
    };
  },

  async loginAdmin({ adminKey, email, password }) {
    const state = readState();
    if (adminKey && String(adminKey).trim() === "axondesk-demo-admin") {
      const admin = state.users.find((u) => u.role === "admin" && u.status === "active");
      if (admin) {
        writeSessionId(admin.id);
        return {
          ok: true,
          message: `Demo admin session active for ${admin.email}.`,
          user: sanitizeUser(admin, state),
        };
      }
    }
    const clean = String(email || "").trim().toLowerCase();
    const admin = state.users.find((u) => u.email === clean);
    if (!admin || admin.password !== password) {
      return { ok: false, message: "Invalid demo administrator credentials." };
    }
    if (admin.role !== "admin") {
      return { ok: false, message: "Administrator privileges required." };
    }
    if (admin.status !== "active") {
      return { ok: false, message: "Administrator account is suspended." };
    }
    writeSessionId(admin.id);
    return {
      ok: true,
      message: `Admin session active for ${admin.email} (Demo).`,
      user: sanitizeUser(admin, state),
    };
  },

  async logout() {
    writeSessionId("");
    return { ok: true, message: "Signed out (Demo)." };
  },

  async updateProfile({ name, currentPassword, newPassword }) {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, message: "Authentication required." };
    if (name && name.trim().length >= 2) user.name = name.trim();
    if (newPassword) {
      if (user.password !== currentPassword) {
        return { ok: false, message: "Current password is incorrect." };
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return { ok: false, message: "Password must be between 8 and 128 characters." };
      }
      user.password = newPassword;
    }
    writeState(state);
    return { ok: true, message: "Profile updated (Demo).", user: sanitizeUser(user, state) };
  },

  // --- User Workspace ---
  async userGetMcpHub() {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, message: "User authentication required." };
    if (!user.mcp_token) {
      user.mcp_token = createDemoMcpToken();
      writeState(state);
    }
    return {
      ok: true,
      mcp_token: user.mcp_token,
      mcp_url: buildDemoMcpUrl(user.mcp_token),
      path: `/mcp/hub?token=${encodeURIComponent(user.mcp_token)}`,
      message: "Unified MCP hub URL ready (Demo).",
    };
  },

  async userRotateMcpHub() {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, message: "User authentication required." };
    user.mcp_token = createDemoMcpToken();
    writeState(state);
    return {
      ok: true,
      mcp_token: user.mcp_token,
      mcp_url: buildDemoMcpUrl(user.mcp_token),
      path: `/mcp/hub?token=${encodeURIComponent(user.mcp_token)}`,
      message: "Unified MCP hub token rotated (Demo).",
    };
  },

  async userListMcpClients() {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, message: "User authentication required.", clients: [] };
    if (!Array.isArray(state.mcp_clients)) {
      state.mcp_clients = [];
      writeState(state);
    }
    const clients = state.mcp_clients.filter((c) => c.user_id === user.id);
    return { ok: true, message: `${clients.length} MCP client(s) loaded.`, clients };
  },

  async userCreateMcpClient(payload = {}) {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, status: 401, message: "User authentication required." };
    if (!Array.isArray(state.mcp_clients)) state.mcp_clients = [];

    const validated = validateMcpClientInput(payload);
    if (!validated.ok) {
      return { ok: false, status: 400, message: validated.message };
    }
    const { name, authMode, authType, redirectUris } = validated.data;
    const rand = () =>
      `${Math.random().toString(16).slice(2, 10)}${Math.random().toString(16).slice(2, 10)}`;
    const prefix =
      authMode === "no_auth"
        ? "axn_"
        : authType === "oauth2"
          ? "axs_"
          : authType === "api_key"
            ? "axk_"
            : authType === "query_token"
              ? "axq_"
              : "axb_";
    const rawSecret = `${prefix}${rand()}${rand()}`;
    const id = `cli_${Math.random().toString(16).slice(2, 10)}`;
    const oauthClientId = authType === "oauth2" ? `axc_${rand()}` : null;
    const client = {
      id,
      user_id: user.id,
      name,
      auth_mode: authMode,
      auth_type: authType,
      secret_prefix: rawSecret.slice(0, 8),
      oauth_client_id: oauthClientId,
      redirect_uris: redirectUris,
      status: "active",
      last_used_at: null,
      created_at: new Date().toISOString(),
    };
    state.mcp_clients.unshift(client);
    writeState(state);
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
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
      message: `MCP client "${name}" created.`,
      client,
      rawSecret,
      endpointUrl,
    };
  },

  async userUpdateMcpClient(clientId, patch = {}) {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, status: 401, message: "User authentication required." };
    if (!Array.isArray(state.mcp_clients)) state.mcp_clients = [];
    const client = state.mcp_clients.find((c) => c.id === clientId && c.user_id === user.id);
    if (!client) return { ok: false, status: 404, message: `MCP client '${clientId}' not found.` };

    if (patch.name !== undefined) {
      const cleanName = String(patch.name || "").trim();
      if (cleanName.length < 2 || cleanName.length > 64) {
        return { ok: false, status: 400, message: "Client name must be between 2 and 64 characters." };
      }
      client.name = cleanName;
    }
    const nextStatus =
      patch.status === "active" || patch.status === "revoked"
        ? patch.status
        : client.status === "active"
          ? "revoked"
          : "active";
    client.status = nextStatus;
    writeState(state);
    return {
      ok: true,
      message:
        nextStatus === "revoked"
          ? `MCP client "${client.name}" revoked.`
          : `MCP client "${client.name}" enabled.`,
      client: { ...client },
    };
  },

  async userRotateMcpClient(clientId) {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, status: 401, message: "User authentication required." };
    if (!Array.isArray(state.mcp_clients)) state.mcp_clients = [];
    const client = state.mcp_clients.find((c) => c.id === clientId && c.user_id === user.id);
    if (!client) return { ok: false, status: 404, message: `MCP client '${clientId}' not found.` };

    const rand = () =>
      `${Math.random().toString(16).slice(2, 10)}${Math.random().toString(16).slice(2, 10)}`;
    const prefix =
      client.auth_mode === "no_auth"
        ? "axn_"
        : client.auth_type === "oauth2"
          ? "axs_"
          : client.auth_type === "api_key"
            ? "axk_"
            : client.auth_type === "query_token"
              ? "axq_"
              : "axb_";
    const rawSecret = `${prefix}${rand()}${rand()}`;
    client.secret_prefix = rawSecret.slice(0, 8);
    client.status = "active";
    writeState(state);
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
    const endpointUrl = buildClientEndpointUrl({
      origin,
      clientId: client.id,
      authMode: client.auth_mode,
      authType: client.auth_type,
      rawSecret,
    });
    return {
      ok: true,
      message: `Secret rotated for "${client.name}".`,
      client: { ...client },
      rawSecret,
      endpointUrl,
    };
  },

  async userDeleteMcpClient(clientId) {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, status: 401, message: "User authentication required." };
    if (!Array.isArray(state.mcp_clients)) state.mcp_clients = [];
    const idx = state.mcp_clients.findIndex((c) => c.id === clientId && c.user_id === user.id);
    if (idx === -1) return { ok: false, status: 404, message: `MCP client '${clientId}' not found.` };
    const [removed] = state.mcp_clients.splice(idx, 1);
    writeState(state);
    return {
      ok: true,
      message: `MCP client "${removed.name}" deleted.`,
    };
  },

  async userListDevices() {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, message: "User authentication required.", devices: [] };
    const devices = state.devices
      .filter((d) => d.user_id === user.id)
      .map((d) => ({ ...d, nickname: d.nickname || d.name || d.id }));
    return { ok: true, message: `${devices.length} device(s) loaded (Demo).`, devices };
  },

  async userRegisterDevice({ id, name, nickname }) {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, message: "User authentication required." };
    const owned = state.devices.filter((d) => d.user_id === user.id);
    if (owned.length >= user.max_devices) {
      return { ok: false, message: `Device quota exceeded (max ${user.max_devices} devices).` };
    }
    const cleanId = (id || `pc-${Math.random().toString(16).slice(2, 8)}`).trim();
    if (!/^[a-zA-Z0-9._-]{2,64}$/.test(cleanId)) {
      return {
        ok: false,
        message: "Device ID must be 2–64 characters (letters, digits, ., _, -).",
      };
    }
    if (state.devices.some((d) => d.id === cleanId)) {
      return { ok: false, message: `Device '${cleanId}' already exists.` };
    }
    const nickCheck = validateDeviceNickname(nickname ?? name ?? cleanId);
    if (!nickCheck.ok) {
      return { ok: false, status: 400, message: nickCheck.message };
    }
    const cleanNickname = nickCheck.value;
    const duplicate = owned.some(
      (d) => (d.nickname || d.name || "").trim().toLowerCase() === cleanNickname.toLowerCase()
    );
    if (duplicate) {
      return {
        ok: false,
        status: 409,
        message: `NicknameConflict: Device nickname "${cleanNickname}" is already in use.`,
      };
    }
    const now = new Date().toISOString();
    const device = {
      id: cleanId,
      user_id: user.id,
      nickname: cleanNickname,
      name: cleanNickname,
      hostname: cleanNickname,
      status: "offline",
      was_online: false,
      os: "Windows 11",
      os_info: "Windows 11",
      cpu_percent: null,
      ram_percent: null,
      lastSeen: null,
      last_seen: null,
      paused: false,
      created_at: now,
    };
    state.devices.unshift(device);
    writeState(state);
    const issuedToken = `axd_demo_${Math.random().toString(16).slice(2, 14)}`;
    return {
      ok: true,
      message: `Device '${cleanNickname}' registered (Demo).`,
      device,
      token: issuedToken,
      device_token: issuedToken,
    };
  },

  async userUpdateDevice(deviceId, patch = {}) {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, status: 401, message: "User authentication required." };
    const device = state.devices.find((d) => d.id === deviceId && d.user_id === user.id);
    if (!device) return { ok: false, status: 404, message: `Device '${deviceId}' not found.` };

    let message = `Device '${deviceId}' updated.`;
    if (patch.nickname !== undefined) {
      const nickCheck = validateDeviceNickname(patch.nickname);
      if (!nickCheck.ok) {
        return { ok: false, status: 400, message: nickCheck.message };
      }
      const cleanNickname = nickCheck.value;
      const duplicate = state.devices.some(
        (d) =>
          d.user_id === user.id &&
          d.id !== deviceId &&
          (d.nickname || d.name || "").trim().toLowerCase() === cleanNickname.toLowerCase()
      );
      if (duplicate) {
        return {
          ok: false,
          status: 409,
          message: `NicknameConflict: Device nickname "${cleanNickname}" is already in use.`,
        };
      }
      device.nickname = cleanNickname;
      device.name = cleanNickname;
      message = `Nickname saved: "${cleanNickname}"`;
    }

    if (typeof patch.paused === "boolean") {
      const pauseRes = await this.userTogglePause(deviceId, patch.paused);
      if (patch.nickname === undefined) return pauseRes;
      device.paused = pauseRes.device?.paused ?? patch.paused;
      device.status = pauseRes.device?.status ?? device.status;
    }

    writeState(state);
    return { ok: true, message, device: { ...device } };
  },

  async userRotateDeviceToken(deviceId) {
    const state = readState();
    const user = getCurrentUser(state);
    const device = state.devices.find((d) => d.id === deviceId && d.user_id === user?.id);
    if (!device) return { ok: false, message: `Device '${deviceId}' not found.` };
    return {
      ok: true,
      message: `Rotated token for '${deviceId}' (Demo).`,
      deviceId,
      token: `axd_demo_${Math.random().toString(16).slice(2, 14)}`,
    };
  },

  async userTogglePause(deviceId, paused) {
    const state = readState();
    const user = getCurrentUser(state);
    const device = state.devices.find((d) => d.id === deviceId && d.user_id === user?.id);
    if (!device) return { ok: false, message: `Device '${deviceId}' not found.` };
    const nextPaused = Boolean(paused);
    if (nextPaused && !device.paused) {
      device.was_online = device.status === "online";
    }
    device.paused = nextPaused;
    if (nextPaused) {
      device.status = "paused";
    } else {
      const shouldBeOnline =
        typeof device.was_online === "boolean"
          ? device.was_online
          : device.last_seen !== null && device.id === "pc-office-01";
      device.status = shouldBeOnline ? "online" : "offline";
    }
    writeState(state);
    return {
      ok: true,
      message: device.paused
        ? `Device '${deviceId}' paused (Demo).`
        : `Device '${deviceId}' resumed (Demo).`,
      device,
    };
  },

  async userDeleteDevice(deviceId) {
    const state = readState();
    const user = getCurrentUser(state);
    const idx = state.devices.findIndex((d) => d.id === deviceId && d.user_id === user?.id);
    if (idx === -1) return { ok: false, message: `Device '${deviceId}' not found.` };
    state.devices.splice(idx, 1);
    writeState(state);
    return { ok: true, message: `Device '${deviceId}' removed (Demo).` };
  },

  async userListLogs() {
    const state = readState();
    const user = getCurrentUser(state);
    if (!user) return { ok: false, message: "User authentication required.", logs: [] };
    const deviceById = new Map(state.devices.map((d) => [d.id, d]));
    const logs = state.logs
      .filter((l) => l.user_id === user.id)
      .map((l) => {
        const dev = deviceById.get(l.device_id || l.deviceId);
        return {
          ...l,
          device_nickname: dev?.nickname || dev?.name || l.device_nickname || l.device_id || l.deviceId,
        };
      });
    return { ok: true, message: `${logs.length} log entry(ies) loaded.`, logs };
  },

  async userRunCommand({ deviceId, command }) {
    const state = readState();
    const user = getCurrentUser(state);
    const device = state.devices.find((d) => d.id === deviceId && d.user_id === user?.id);
    if (!device) return { ok: false, message: `Device '${deviceId}' not found.` };
    if (device.paused) return { ok: false, message: `Device '${deviceId}' is paused.` };
    const now = new Date().toISOString();
    const entry = {
      id: Date.now(),
      time: now,
      created_at: now,
      user_id: user.id,
      deviceId,
      device_id: deviceId,
      device_nickname: device.nickname || device.name || deviceId,
      tool: "execute_command",
      tool_name: "execute_command",
      command,
      summary: command,
      status: device.status === "online" ? "ok" : "error",
      ok: device.status === "online",
      duration_ms: 18,
      message:
        device.status === "online"
          ? `exit code 0 (Demo)`
          : `Device '${deviceId}' is offline.`,
      output:
        device.status === "online"
          ? `[demo stdout] ${command} -> OK`
          : `Device '${deviceId}' is offline.`,
    };
    state.logs.unshift(entry);
    writeState(state);
    return { ok: entry.ok, message: entry.message, data: { output: entry.output } };
  },

  async userInvokeTool({ deviceId, tool, args }) {
    const state = readState();
    const user = getCurrentUser(state);
    const device = state.devices.find((d) => d.id === deviceId && d.user_id === user?.id);
    if (!device) return { ok: false, message: `Device '${deviceId}' not found.` };
    if (device.paused) return { ok: false, message: `Device '${deviceId}' is paused.` };

    const safeArgs = args && typeof args === "object" ? args : {};
    if (tool === "execute_command") {
      return this.userRunCommand({
        deviceId,
        command: String(safeArgs.command || ""),
      });
    }

    if (device.status !== "online") {
      if (tool === "get_system_info") {
        const cached = {
          device_id: device.id,
          hostname: device.hostname || device.name,
          os: device.os || device.os_info || "Windows 11",
          cpu_percent: device.cpu_percent,
          ram_percent: device.ram_percent,
          status: "offline",
          cached: true,
        };
        return {
          ok: true,
          message: `Returned cached system info for offline device '${deviceId}' (Demo).`,
          data: cached,
        };
      }
      return { ok: false, message: `Device '${deviceId}' is offline.` };
    }

    let data;
    let message = `${tool} completed (Demo).`;
    if (tool === "get_system_info") {
      data = {
        device_id: device.id,
        hostname: device.hostname || device.name,
        os: device.os || device.os_info || "Windows 11 Pro",
        cpu_percent: device.cpu_percent ?? 14.2,
        ram_percent: device.ram_percent ?? 42.5,
        ram_used_mb: device.ram_used_mb ?? 6963,
        ram_total_mb: device.ram_total_mb ?? 16384,
      };
    } else if (tool === "list_directory") {
      const targetPath = String(safeArgs.path || "C:/Users/Public");
      data = {
        path: targetPath,
        entries: [
          { name: "Documents", type: "dir", size: 0 },
          { name: "config.json", type: "file", size: 412 },
          { name: "README.txt", type: "file", size: 1024 },
        ],
      };
    } else if (tool === "read_file") {
      const targetPath = String(safeArgs.path || "");
      if (!targetPath) return { ok: false, message: "read_file requires 'path'." };
      data = {
        path: targetPath,
        offset: Number(safeArgs.offset || 0),
        lines_returned: 2,
        truncated: false,
        content: `[demo] contents of ${targetPath}\nstatus=ok`,
      };
    } else if (tool === "write_file") {
      const targetPath = String(safeArgs.path || "");
      if (!targetPath) return { ok: false, message: "write_file requires 'path'." };
      if (safeArgs.content === undefined && safeArgs.content_base64 === undefined) {
        return { ok: false, message: "write_file requires 'content' or 'content_base64'." };
      }
      const bytes = String(safeArgs.content ?? safeArgs.content_base64 ?? "").length;
      data = { path: targetPath, bytes_written: bytes, mode: safeArgs.mode || "rewrite" };
    } else if (tool === "delete_path") {
      const targetPath = String(safeArgs.path || "");
      if (!targetPath) return { ok: false, message: "delete_path requires 'path'." };
      data = { path: targetPath, deleted: true };
    } else {
      return { ok: false, message: `Unknown tool '${tool}'.` };
    }

    const now = new Date().toISOString();
    const formatted = JSON.stringify(data, null, 2);
    state.logs.unshift({
      id: Date.now(),
      time: now,
      created_at: now,
      user_id: user.id,
      deviceId,
      device_id: deviceId,
      device_nickname: device.nickname || device.name || deviceId,
      tool,
      tool_name: tool,
      command: `${tool} ${JSON.stringify(safeArgs)}`,
      summary: `${tool} ${JSON.stringify(safeArgs)}`,
      status: "ok",
      ok: true,
      duration_ms: 24,
      message,
      output: formatted,
    });
    writeState(state);
    return { ok: true, message, data };
  },

  async userPushFiles({ deviceId, remotePath, files }) {
    const state = readState();
    const user = getCurrentUser(state);
    const device = state.devices.find((d) => d.id === deviceId && d.user_id === user?.id);
    if (!device) return { ok: false, message: `Device '${deviceId}' not found.` };
    if (device.paused) return { ok: false, message: `Device '${deviceId}' is paused.` };
    if (device.status !== "online") {
      return { ok: false, message: `Device '${deviceId}' is offline.` };
    }
    const now = new Date().toISOString();
    state.logs.unshift({
      id: Date.now(),
      time: now,
      created_at: now,
      user_id: user.id,
      deviceId,
      device_id: deviceId,
      device_nickname: device.nickname || device.name || deviceId,
      tool: "file_chunk",
      tool_name: "file_chunk",
      command: `${files.length} file(s) -> ${remotePath || "default"}`,
      summary: `${files.length} file(s)`,
      status: "ok",
      ok: true,
      duration_ms: 35,
      message: `All ${files.length} file(s) transferred (Demo).`,
      output: files.map((f) => f.name).join(", "),
    });
    writeState(state);
    return { ok: true, message: `All ${files.length} file(s) transferred (Demo).` };
  },

  async userPullFile({ deviceId, remotePath }) {
    const state = readState();
    const user = getCurrentUser(state);
    const device = state.devices.find((d) => d.id === deviceId && d.user_id === user?.id);
    if (!device) return { ok: false, message: `Device '${deviceId}' not found.` };
    if (device.paused) return { ok: false, message: `Device '${deviceId}' is paused.` };
    if (device.status !== "online") {
      return { ok: false, message: `Device '${deviceId}' is offline.` };
    }
    const cleanPath = String(remotePath || "").trim();
    if (!cleanPath) {
      return { ok: false, message: "deviceId and remotePath are required." };
    }
    const name = cleanPath.split(/[\\/]/).filter(Boolean).pop() || "download.txt";
    const textContent = `[AxonDesk Demo Pull]\ndevice=${deviceId}\npath=${cleanPath}\nstatus=verified\n`;
    const bytes = new TextEncoder().encode(textContent);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const b64 = typeof btoa === "function" ? btoa(binary) : Buffer.from(bytes).toString("base64");
    let sha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      sha256 = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    const now = new Date().toISOString();
    const message = `Pulled ${name} (${bytes.byteLength} bytes, Demo).`;
    state.logs.unshift({
      id: Date.now(),
      time: now,
      created_at: now,
      user_id: user.id,
      deviceId,
      device_id: deviceId,
      device_nickname: device.nickname || device.name || deviceId,
      tool: "file_pull",
      tool_name: "file_pull",
      command: `${cleanPath} (${bytes.byteLength} B)`,
      summary: `${cleanPath} (${bytes.byteLength} B)`,
      status: "ok",
      ok: true,
      duration_ms: 22,
      message,
      output: `${name} | sha256=${sha256}`,
    });
    writeState(state);
    return {
      ok: true,
      message,
      name,
      path: cleanPath,
      size: bytes.byteLength,
      sha256,
      data: b64,
    };
  },

  // --- Admin Panel ---
  async adminGetStats() {
    const state = readState();
    const user = getCurrentUser(state);
    if (user?.role !== "admin") return { ok: false, message: "Administrator authentication required." };
    return {
      ok: true,
      stats: {
        total_users: state.users.length,
        active_agents: state.devices.filter((d) => d.status === "online" && !d.paused).length,
        total_devices: state.devices.length,
        total_calls: state.logs.length,
        system_health: "healthy",
      },
    };
  },

  async adminListUsers() {
    const state = readState();
    const user = getCurrentUser(state);
    if (user?.role !== "admin") return { ok: false, message: "Administrator authentication required.", users: [] };
    return {
      ok: true,
      message: `${state.users.length} user(s) loaded.`,
      users: state.users.map((u) => sanitizeUser(u, state)),
    };
  },

  async adminCreateUser({ name, email, password, role = "user", max_devices = 5 }) {
    const state = readState();
    const actor = getCurrentUser(state);
    if (actor?.role !== "admin") {
      return { ok: false, message: "Administrator authentication required." };
    }
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanPassword = String(password || "");
    const cleanRole = role === "admin" ? "admin" : role === "user" ? "user" : "";
    if (cleanName.length < 2 || cleanName.length > 80) {
      return { ok: false, message: "Name must be between 2 and 80 characters." };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, message: "Enter a valid email address." };
    }
    if (cleanPassword.length < 8 || cleanPassword.length > 128) {
      return { ok: false, message: "Password must be between 8 and 128 characters." };
    }
    if (!cleanRole) {
      return { ok: false, message: "Role must be admin or user." };
    }
    if (state.users.some((u) => u.email === cleanEmail)) {
      return { ok: false, message: "An account with this email already exists." };
    }
    const maxDev = Number.isFinite(Number(max_devices))
      ? Math.max(0, Math.min(500, Math.floor(Number(max_devices))))
      : 5;
    const created = {
      id: `demo-${Date.now()}`,
      name: cleanName,
      email: cleanEmail,
      password: cleanPassword,
      role: cleanRole,
      status: "active",
      active: true,
      max_devices: maxDev,
      created_at: new Date().toISOString(),
    };
    state.users.unshift(created);
    writeState(state);
    return {
      ok: true,
      message: `Created ${cleanRole} account for ${created.email} (Demo).`,
      user: sanitizeUser(created, state),
    };
  },

  async adminUpdateUser(targetId, patch) {
    const state = readState();
    const actor = getCurrentUser(state);
    if (actor?.role !== "admin") return { ok: false, message: "Administrator authentication required." };
    const target = state.users.find((u) => u.id === targetId);
    if (!target) return { ok: false, message: "User not found." };

    const nextStatus =
      patch.status === "active" || patch.status === "suspended" ? patch.status : target.status;
    const nextRole =
      patch.role === "admin" || patch.role === "user" ? patch.role : target.role;

    if (target.id === actor.id && (nextStatus !== "active" || nextRole !== "admin")) {
      return { ok: false, message: "You cannot disable or demote your own active admin account." };
    }

    const activeAdmins = state.users.filter((u) => u.role === "admin" && u.status === "active").length;
    const losingActiveAdmin =
      target.role === "admin" &&
      target.status === "active" &&
      (nextStatus !== "active" || nextRole !== "admin");
    if (losingActiveAdmin && activeAdmins <= 1) {
      return { ok: false, message: "At least one active admin account must remain." };
    }

    target.status = nextStatus;
    target.active = nextStatus === "active";
    target.role = nextRole;

    if (typeof patch.max_devices === "number") {
      target.max_devices = Math.max(0, Math.min(500, Math.floor(patch.max_devices)));
    }
    writeState(state);
    return { ok: true, message: `Updated ${target.email} (Demo).`, user: sanitizeUser(target, state) };
  },

  async adminDeleteUser(targetId) {
    const state = readState();
    const actor = getCurrentUser(state);
    if (actor?.role !== "admin") return { ok: false, message: "Administrator authentication required." };
    const idx = state.users.findIndex((u) => u.id === targetId);
    if (idx === -1) return { ok: false, message: "User not found." };
    const target = state.users[idx];
    if (target.id === actor.id) {
      return { ok: false, message: "You cannot delete your own active admin account." };
    }
    if (target.role === "admin" && target.status === "active") {
      const activeAdmins = state.users.filter((u) => u.role === "admin" && u.status === "active").length;
      if (activeAdmins <= 1) {
        return { ok: false, message: "At least one active admin account must remain." };
      }
    }
    state.users.splice(idx, 1);
    state.devices = state.devices.filter((d) => d.user_id !== targetId);
    state.logs = state.logs.filter((l) => l.user_id !== targetId);
    writeState(state);
    return { ok: true, message: `Deleted user ${target.email} (Demo).` };
  },

  async adminListDevices() {
    const state = readState();
    const user = getCurrentUser(state);
    if (user?.role !== "admin") return { ok: false, message: "Administrator authentication required.", devices: [] };
    const devices = state.devices.map((d) => ({
      ...d,
      owner_email: state.users.find((u) => u.id === d.user_id)?.email || d.user_id,
    }));
    return { ok: true, message: `${devices.length} fleet device(s) loaded.`, devices };
  },

  async adminKillDevice(deviceId, paused) {
    const state = readState();
    const user = getCurrentUser(state);
    if (user?.role !== "admin") return { ok: false, message: "Administrator authentication required." };
    const device = state.devices.find((d) => d.id === deviceId);
    if (!device) return { ok: false, message: `Device '${deviceId}' not found.` };
    const nextPaused = typeof paused === "boolean" ? paused : true;
    device.paused = nextPaused;
    device.status = nextPaused ? "paused" : "offline";
    const now = new Date().toISOString();
    state.logs.unshift({
      id: Date.now(),
      time: now,
      created_at: now,
      user_id: device.user_id,
      owner_email: state.users.find((u) => u.id === device.user_id)?.email || device.user_id,
      deviceId,
      device_id: deviceId,
      tool: "admin.kill",
      tool_name: "admin.kill",
      command: nextPaused ? "Emergency pause + force disconnect" : "Admin resumed device",
      summary: nextPaused ? "Emergency pause + force disconnect" : "Admin resumed device",
      status: "ok",
      ok: true,
      duration_ms: 0,
      message: nextPaused
        ? `Emergency kill executed on '${deviceId}' (Demo).`
        : `Device '${deviceId}' resumed by admin (Demo).`,
      output: "",
    });
    writeState(state);
    return {
      ok: true,
      message: nextPaused
        ? `Emergency kill executed on '${deviceId}' (Demo).`
        : `Device '${deviceId}' resumed by admin (Demo).`,
      device,
    };
  },

  async adminListLogs() {
    const state = readState();
    const user = getCurrentUser(state);
    if (user?.role !== "admin") return { ok: false, message: "Administrator authentication required.", logs: [] };
    const deviceById = new Map(state.devices.map((d) => [d.id, d]));
    const logs = state.logs.map((l) => {
      const dev = deviceById.get(l.device_id || l.deviceId);
      return {
        ...l,
        device_nickname: dev?.nickname || dev?.name || l.device_nickname || l.device_id || l.deviceId,
        owner_email: state.users.find((u) => u.id === l.user_id)?.email || l.user_id,
      };
    });
    return { ok: true, message: `${logs.length} audit log(s) loaded.`, logs };
  },

  async adminGetSettings() {
    const state = readState();
    const user = getCurrentUser(state);
    if (user?.role !== "admin") return { ok: false, message: "Administrator authentication required." };
    return { ok: true, settings: { ...state.settings } };
  },

  async adminUpdateSettings(patch) {
    const state = readState();
    const user = getCurrentUser(state);
    if (user?.role !== "admin") return { ok: false, message: "Administrator authentication required." };
    if (patch.registration_enabled !== undefined) {
      state.settings.registration_enabled =
        patch.registration_enabled === false || patch.registration_enabled === "false"
          ? "false"
          : "true";
    }
    if (patch.default_max_ram !== undefined) {
      state.settings.default_max_ram = String(patch.default_max_ram);
    }
    if (patch.default_max_cpu !== undefined) {
      state.settings.default_max_cpu = String(patch.default_max_cpu);
    }
    if (patch.default_timeout_sec !== undefined) {
      state.settings.default_timeout_sec = String(patch.default_timeout_sec);
    }
    writeState(state);
    return {
      ok: true,
      message: "Global guardrail settings updated (Demo).",
      settings: { ...state.settings },
    };
  },
};
