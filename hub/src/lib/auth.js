import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { resolveAuthMode } from "../auth/authLogic";

const AuthContext = createContext(null);

// Held strictly in JS memory (never localStorage or sessionStorage).
let memoryAccessToken = null;

export function getAuthToken() {
  return memoryAccessToken;
}

export function setAuthToken(token) {
  memoryAccessToken = token || null;
}

async function loadDemo() {
  if (!import.meta.env.DEV) return null;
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
    const res = await fetch(`/api/auth${path}`, {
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
  const [user, setUser] = useState(null);
  const mode = resolveAuthMode(import.meta.env);

  const refreshSession = useCallback(async () => {
    try {
      if (import.meta.env.DEV) {
        const demo = await loadDemo();
        const setupRes = await demo.getSetupStatus();
        const isInit = Boolean(setupRes?.initialized);
        setInitialized(isInit);
        if (!isInit) {
          setUser(null);
          return;
        }
        const res = await demo.getSession();
        setUser(res.ok ? res.user : null);
      } else {
        const setupRes = await authFetch("/setup-status");
        if (!setupRes || setupRes.ok !== true) {
          setInitialized(true);
          setAuthToken(null);
          setUser(null);
          return;
        }
        const isInit = Boolean(setupRes.initialized);
        setInitialized(isInit);
        if (!isInit) {
          setAuthToken(null);
          setUser(null);
          return;
        }
        const res = await authFetch("/status");
        if (res.ok && res.authenticated && res.user) {
          setUser(res.user);
        } else {
          setAuthToken(null);
          setUser(null);
        }
      }
    } catch {
      setInitialized(true);
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const completeSetup = useCallback(async ({ email, password }) => {
    if (import.meta.env.DEV) {
      const demo = await loadDemo();
      const res = await demo.completeInitialSetup({ email, password });
      if (res.ok && res.user) {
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
      setInitialized(true);
      setUser(res.user);
    }
    return res;
  }, []);

  const loginUser = useCallback(async (credentials) => {
    if (import.meta.env.DEV) {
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
    if (import.meta.env.DEV) {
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
    if (import.meta.env.DEV) {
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
    if (import.meta.env.DEV) {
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
    if (import.meta.env.DEV) {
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
