import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { resolveAuthMode } from "../auth/authLogic";
import { buildApiUrl, normalizeHubBaseUrl } from "./apiHelpers";

const AuthContext = createContext(null);
const HUB_URL_STORAGE_KEY = "axondesk.hubUrl";

// Held strictly in JS memory (never localStorage or sessionStorage).
let memoryAccessToken = null;

export function getAuthToken() {
  return memoryAccessToken;
}

export function setAuthToken(token) {
  memoryAccessToken = token || null;
}

function getStoredHubUrl() {
  try {
    return normalizeHubBaseUrl(localStorage.getItem(HUB_URL_STORAGE_KEY) || "");
  } catch {
    return "";
  }
}

function isDemoMode() {
  return Boolean(import.meta.env.DEV && import.meta.env.VITE_API_MODE !== "live");
}

async function loadDemo() {
  if (!isDemoMode()) return null;
  const mod = await import("./demoWorkspace.js");
  return mod.demoWorkspace;
}

async function authFetch(path, { method = "GET", body } = {}) {
  const headers = { "X-Requested-With": "AxonDesk" };
  if (memoryAccessToken) {
    headers["Authorization"] = `Bearer ${memoryAccessToken}`;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  try {
    const url = buildApiUrl(getStoredHubUrl(), `/api/auth${path}`);
    const res = await fetch(url, {
      method,
      headers,
      credentials: "include",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const data = await res.json().catch(() => ({
      ok: false,
      message: `Unexpected server response (${res.status}).`,
    }));

    if (!res.ok && data.ok !== false) {
      return { ok: false, message: data.message || `Request failed (${res.status}).` };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export function AuthProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [initialized, setInitialized] = useState(null);
  const [adminKeyConfigured, setAdminKeyConfigured] = useState(null);
  const [authError, setAuthError] = useState(null);
  const [user, setUser] = useState(null);
  const mode = resolveAuthMode(import.meta.env);

  const refreshSession = useCallback(async () => {
    try {
      if (isDemoMode()) {
        const demo = await loadDemo();
        const setupRes = await demo.getSetupStatus();
        const isInit = Boolean(setupRes?.initialized);
        setAuthError(null);
        setInitialized(isInit);
        setAdminKeyConfigured(true);
        if (!isInit) {
          setUser(null);
          return;
        }
        const res = await demo.getSession();
        setUser(res.ok ? res.user : null);
      } else {
        const setupRes = await authFetch("/setup-status");
        if (!setupRes || setupRes.ok !== true) {
          setInitialized(null);
          setAdminKeyConfigured(null);
          setAuthError(setupRes?.message || "Unable to verify Hub initialization status.");
          setAuthToken(null);
          setUser(null);
          return;
        }
        setAuthError(null);
        const isInit = Boolean(setupRes.initialized);
        setInitialized(isInit);
        if (!isInit) {
          setAdminKeyConfigured(null);
          setAuthToken(null);
          setUser(null);
          return;
        }
        const res = await authFetch("/status");
        setAdminKeyConfigured(
          typeof res?.adminKeyConfigured === "boolean" ? res.adminKeyConfigured : null
        );
        if (res.ok && res.authenticated && res.user) {
          setUser(res.user);
        } else {
          setAuthToken(null);
          setUser(null);
        }
      }
    } catch (err) {
      setInitialized(null);
      setAuthError(err instanceof Error ? err.message : "Unable to verify Hub initialization status.");
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const completeSetup = useCallback(async ({ email, password }) => {
    if (isDemoMode()) {
      const demo = await loadDemo();
      const res = await demo.completeInitialSetup({ email, password });
      if (res.ok && res.user) {
        setAuthError(null);
        setInitialized(true);
        setUser(res.user);
      }
      return res;
    }
    const res = await authFetch("/setup", {
      method: "POST",
      body: { email, password },
    });
    const token = res.sessionToken || res.token;
    if (res.ok && token) setAuthToken(token);
    if (res.ok && res.user) {
      setAuthError(null);
      setInitialized(true);
      setUser(res.user);
    }
    return res;
  }, []);

  const loginUser = useCallback(async (credentials) => {
    if (isDemoMode()) {
      const demo = await loadDemo();
      const res = await demo.loginUser(credentials);
      if (res.ok && res.user) setUser(res.user);
      return res;
    }
    const res = await authFetch("/login", { method: "POST", body: credentials });
    if (res.ok && res.token) setAuthToken(res.token);
    if (res.ok && res.user) setUser(res.user);
    return res;
  }, []);

  const registerUser = useCallback(async (payload) => {
    if (isDemoMode()) {
      const demo = await loadDemo();
      const res = await demo.registerUser(payload);
      if (res.ok && res.user) setUser(res.user);
      return res;
    }
    const res = await authFetch("/register", { method: "POST", body: payload });
    if (res.ok && res.token) setAuthToken(res.token);
    if (res.ok && res.user) setUser(res.user);
    return res;
  }, []);

  const loginAdmin = useCallback(async (credentials) => {
    if (isDemoMode()) {
      const demo = await loadDemo();
      const res = await demo.loginAdmin(credentials);
      if (res.ok && res.user) setUser(res.user);
      return res;
    }
    const res = await authFetch("/admin/login", { method: "POST", body: credentials });
    if (res.ok && res.token) setAuthToken(res.token);
    if (res.ok && res.user) setUser(res.user);
    return res;
  }, []);

  const logout = useCallback(async () => {
    if (isDemoMode()) {
      const demo = await loadDemo();
      const res = await demo.logout();
      setUser(null);
      return res;
    }
    const res = await authFetch("/logout", { method: "POST" });
    setAuthToken(null);
    setUser(null);
    return res;
  }, []);

  const updateProfile = useCallback(async (payload) => {
    if (isDemoMode()) {
      const demo = await loadDemo();
      const res = await demo.updateProfile(payload);
      if (res.ok && res.user) setUser(res.user);
      return res;
    }
    const res = await authFetch("/profile", { method: "POST", body: payload });
    if (res.ok && res.user) setUser(res.user);
    return res;
  }, []);

  const value = useMemo(
    () => ({
      ready,
      initialized,
      adminKeyConfigured,
      authError,
      mode,
      user,
      isAuthenticated: Boolean(user),
      isAdmin: Boolean(user && user.role === "admin"),
      refreshSession,
      completeSetup,
      loginUser,
      registerUser,
      loginAdmin,
      logout,
      updateProfile,
    }),
    [
      ready,
      initialized,
      adminKeyConfigured,
      authError,
      mode,
      user,
      refreshSession,
      completeSetup,
      loginUser,
      registerUser,
      loginAdmin,
      logout,
      updateProfile,
    ]
  );

  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
