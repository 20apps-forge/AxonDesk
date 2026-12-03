import { getAuthToken } from "./auth.js";
import {
  buildApiUrl,
  normalizeApiPayload,
  normalizeHubBaseUrl,
  uint8ArrayToBase64,
} from "./apiHelpers.js";

const HUB_URL_KEY = "axondesk.hubUrl";

export function getHubSettings() {
  try {
    return {
      hubUrl: normalizeHubBaseUrl(localStorage.getItem(HUB_URL_KEY) || ""),
    };
  } catch {
    return { hubUrl: "" };
  }
}

export function saveHubSettings({ hubUrl }) {
  const cleanUrl = normalizeHubBaseUrl(hubUrl || "");
  if (cleanUrl) localStorage.setItem(HUB_URL_KEY, cleanUrl);
  else localStorage.removeItem(HUB_URL_KEY);
}

export function isDemoMode() {
  return Boolean(import.meta.env.DEV && import.meta.env.VITE_API_MODE !== "live");
}

async function loadDemo() {
  if (!isDemoMode()) return null;
  const mod = await import("./demoWorkspace.js");
  return mod.demoWorkspace;
}

async function requestJson(path, options = {}) {
  const { hubUrl } = getHubSettings();
  const url = buildApiUrl(hubUrl, path);
  const token = getAuthToken();
  const headers = {
    "X-Requested-With": "AxonDesk",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {}),
  };

  try {
    const res = await fetch(url, {
      ...options,
      credentials: "include",
      headers,
    });
    const rawText = await res.text();
    return normalizeApiPayload(res.status, res.headers.get("content-type") || "", rawText);
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

async function fileToBase64(file) {
  const buffer = await file.arrayBuffer();
  return uint8ArrayToBase64(new Uint8Array(buffer));
}

export const api = {
  // --- Public ---
  async getPublicStatus() {
    if (isDemoMode()) return (await loadDemo()).getPublicStatus();
    return requestJson("/api/auth/public-status", { method: "GET" });
  },

  // --- User Workspace (/api/users/*) ---
  async listUserDevices() {
    if (isDemoMode()) return (await loadDemo()).userListDevices();
    return requestJson("/api/users/devices", { method: "GET" });
  },

  async registerUserDevice({ id, name, nickname }) {
    const cleanNickname = (nickname ?? name ?? "").trim();
    if (isDemoMode()) {
      return (await loadDemo()).userRegisterDevice({ id, name: cleanNickname, nickname: cleanNickname });
    }
    return requestJson("/api/users/devices", {
      method: "POST",
      body: JSON.stringify({
        ...(id?.trim() ? { id: id.trim() } : {}),
        ...(cleanNickname ? { nickname: cleanNickname, name: cleanNickname } : {}),
      }),
    });
  },

  async updateUserDevice(deviceId, patch) {
    if (isDemoMode()) return (await loadDemo()).userUpdateDevice(deviceId, patch);
    return requestJson(`/api/users/devices/${encodeURIComponent(deviceId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  async getUserMcpHub() {
    if (isDemoMode()) return (await loadDemo()).userGetMcpHub();
    return requestJson("/api/users/mcp-hub", { method: "GET" });
  },

  async rotateUserMcpHub() {
    if (isDemoMode()) return (await loadDemo()).userRotateMcpHub();
    return requestJson("/api/users/mcp-hub/rotate", { method: "POST" });
  },

  async listMcpClients() {
    if (isDemoMode()) return (await loadDemo()).userListMcpClients();
    return requestJson("/api/users/mcp-clients", { method: "GET" });
  },

  async createMcpClient(payload) {
    if (isDemoMode()) return (await loadDemo()).userCreateMcpClient(payload);
    return requestJson("/api/users/mcp-clients", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateMcpClient(clientId, patch) {
    if (isDemoMode()) return (await loadDemo()).userUpdateMcpClient(clientId, patch);
    return requestJson(`/api/users/mcp-clients/${encodeURIComponent(clientId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  async rotateMcpClient(clientId) {
    if (isDemoMode()) return (await loadDemo()).userRotateMcpClient(clientId);
    return requestJson(`/api/users/mcp-clients/${encodeURIComponent(clientId)}/rotate`, {
      method: "POST",
    });
  },

  async deleteMcpClient(clientId) {
    if (isDemoMode()) return (await loadDemo()).userDeleteMcpClient(clientId);
    return requestJson(`/api/users/mcp-clients/${encodeURIComponent(clientId)}`, {
      method: "DELETE",
    });
  },

  async rotateDeviceToken(deviceId) {
    if (isDemoMode()) return (await loadDemo()).userRotateDeviceToken(deviceId);
    return requestJson(`/api/users/devices/${encodeURIComponent(deviceId)}/rotate-token`, {
      method: "POST",
    });
  },

  async toggleUserDevicePause(deviceId, paused) {
    if (isDemoMode()) return (await loadDemo()).userTogglePause(deviceId, paused);
    return requestJson(`/api/users/devices/${encodeURIComponent(deviceId)}/pause`, {
      method: "POST",
      body: JSON.stringify({ paused }),
    });
  },

  async deleteUserDevice(deviceId) {
    if (isDemoMode()) return (await loadDemo()).userDeleteDevice(deviceId);
    return requestJson(`/api/users/devices/${encodeURIComponent(deviceId)}`, {
      method: "DELETE",
    });
  },

  async listUserLogs({ deviceId, limit } = {}) {
    if (isDemoMode()) return (await loadDemo()).userListLogs();
    const qs = new URLSearchParams();
    if (deviceId) qs.set("deviceId", deviceId);
    if (limit) qs.set("limit", String(limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return requestJson(`/api/users/logs${suffix}`, { method: "GET" });
  },

  async runUserCommand({ deviceId, command, timeout_sec }) {
    if (isDemoMode()) return (await loadDemo()).userRunCommand({ deviceId, command });
    return requestJson("/api/users/commands", {
      method: "POST",
      body: JSON.stringify({ deviceId, command, timeout_sec }),
    });
  },

  async invokeUserTool({ deviceId, tool, args }) {
    if (isDemoMode()) return (await loadDemo()).userInvokeTool({ deviceId, tool, args });
    return requestJson("/api/users/tools", {
      method: "POST",
      body: JSON.stringify({ deviceId, tool, args }),
    });
  },

  async pushUserFiles({ deviceId, remotePath, files }) {
    if (isDemoMode()) {
      return (await loadDemo()).userPushFiles({ deviceId, remotePath, files });
    }
    const encodedFiles = await Promise.all(
      (files || []).map(async (f) => ({
        name: f.name,
        data: typeof f.data === "string" ? f.data : await fileToBase64(f),
      }))
    );
    return requestJson("/api/users/files", {
      method: "POST",
      body: JSON.stringify({ deviceId, remotePath: remotePath || "", files: encodedFiles }),
    });
  },

  async pullUserFile({ deviceId, remotePath }) {
    if (isDemoMode()) {
      return (await loadDemo()).userPullFile({ deviceId, remotePath });
    }
    return requestJson("/api/users/files/pull", {
      method: "POST",
      body: JSON.stringify({ deviceId, remotePath }),
    });
  },

  // --- Admin Panel (/api/admin/*) ---
  async getAdminStats() {
    if (isDemoMode()) return (await loadDemo()).adminGetStats();
    return requestJson("/api/admin/stats", { method: "GET" });
  },

  async listAdminUsers() {
    if (isDemoMode()) return (await loadDemo()).adminListUsers();
    return requestJson("/api/admin/users", { method: "GET" });
  },

  async createAdminUser(payload) {
    if (isDemoMode()) return (await loadDemo()).adminCreateUser(payload);
    return requestJson("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateAdminUser(userId, patch) {
    if (isDemoMode()) return (await loadDemo()).adminUpdateUser(userId, patch);
    return requestJson(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  async deleteAdminUser(userId) {
    if (isDemoMode()) return (await loadDemo()).adminDeleteUser(userId);
    return requestJson(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: "DELETE",
    });
  },

  async listAdminDevices() {
    if (isDemoMode()) return (await loadDemo()).adminListDevices();
    return requestJson("/api/admin/devices", { method: "GET" });
  },

  async killAdminDevice(deviceId, paused = true) {
    if (isDemoMode()) return (await loadDemo()).adminKillDevice(deviceId, paused);
    return requestJson(`/api/admin/devices/${encodeURIComponent(deviceId)}/kill`, {
      method: "POST",
      body: JSON.stringify({ paused }),
    });
  },

  async listAdminLogs(limit = 150) {
    if (isDemoMode()) return (await loadDemo()).adminListLogs();
    return requestJson(`/api/admin/logs?limit=${encodeURIComponent(String(limit))}`, {
      method: "GET",
    });
  },

  async getAdminSettings() {
    if (isDemoMode()) return (await loadDemo()).adminGetSettings();
    return requestJson("/api/admin/settings", { method: "GET" });
  },

  async updateAdminSettings(settings) {
    if (isDemoMode()) return (await loadDemo()).adminUpdateSettings(settings);
    return requestJson("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify(settings),
    });
  },
};
