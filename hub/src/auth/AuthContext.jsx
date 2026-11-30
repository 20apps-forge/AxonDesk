import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AUTH_MODE } from "./mode";

const AuthContext = createContext(null);

async function loadAuthAdapter() {
  if (import.meta.env.DEV) {
    const mod = await import("./demoAuth.js");
    return mod.createDemoAuthAdapter();
  }
  const mod = await import("./prodAuth.js");
  return mod.createProdAuthAdapter();
}

export function AuthProvider({ children }) {
  const adapterRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState({
    mode: AUTH_MODE,
    needsBootstrap: false,
    adminKeyConfigured: false,
  });

  const ensureAdapter = useCallback(async () => {
    if (!adapterRef.current) {
      adapterRef.current = await loadAuthAdapter();
    }
    return adapterRef.current;
  }, []);

  const refreshAuth = useCallback(async () => {
    const adapter = await ensureAdapter();
    const [statusRes, sessionRes] = await Promise.all([
      adapter.getStatus(),
      adapter.getSession(),
    ]);
    if (statusRes?.ok) {
      setStatus({
        mode: statusRes.mode || AUTH_MODE,
        needsBootstrap: Boolean(statusRes.needsBootstrap),
        adminKeyConfigured: Boolean(statusRes.adminKeyConfigured),
      });
    }
    setUser(sessionRes?.ok ? sessionRes.user : null);
    setReady(true);
  }, [ensureAdapter]);

  useEffect(() => {
    refreshAuth().catch(() => setReady(true));
  }, [refreshAuth]);

  const login = useCallback(
    async (credentials) => {
      const adapter = await ensureAdapter();
      const res = await adapter.login(credentials);
      if (res.ok && res.user) {
        setUser(res.user);
        setStatus((prev) => ({ ...prev, needsBootstrap: false }));
      }
      return res;
    },
    [ensureAdapter]
  );

  const register = useCallback(
    async (payload) => {
      const adapter = await ensureAdapter();
      const res = await adapter.register(payload);
      if (res.ok && res.user) {
        setUser(res.user);
      }
      return res;
    },
    [ensureAdapter]
  );

  const bootstrap = useCallback(
    async (payload) => {
      const adapter = await ensureAdapter();
      const res = await adapter.bootstrap(payload);
      if (res.ok && res.user) {
        setUser(res.user);
        setStatus((prev) => ({ ...prev, needsBootstrap: false }));
      }
      return res;
    },
    [ensureAdapter]
  );

  const logout = useCallback(async () => {
    const adapter = await ensureAdapter();
    const res = await adapter.logout();
    setUser(null);
    return res;
  }, [ensureAdapter]);

  const changePassword = useCallback(
    async (payload) => {
      const adapter = await ensureAdapter();
      return adapter.changePassword(payload);
    },
    [ensureAdapter]
  );

  const listUsers = useCallback(async () => {
    const adapter = await ensureAdapter();
    return adapter.listUsers();
  }, [ensureAdapter]);

  const createUser = useCallback(
    async (payload) => {
      const adapter = await ensureAdapter();
      return adapter.createUser(payload);
    },
    [ensureAdapter]
  );

  const updateUser = useCallback(
    async (id, patch) => {
      const adapter = await ensureAdapter();
      const res = await adapter.updateUser(id, patch);
      if (res.ok && res.user && user?.id === res.user.id) {
        setUser(res.user);
      }
      return res;
    },
    [ensureAdapter, user]
  );

  const deleteUser = useCallback(
    async (id) => {
      const adapter = await ensureAdapter();
      return adapter.deleteUser(id);
    },
    [ensureAdapter]
  );

  const value = useMemo(
    () => ({
      ready,
      mode: AUTH_MODE,
      user,
      status,
      refreshAuth,
      login,
      register,
      bootstrap,
      logout,
      changePassword,
      listUsers,
      createUser,
      updateUser,
      deleteUser,
    }),
    [
      ready,
      user,
      status,
      refreshAuth,
      login,
      register,
      bootstrap,
      logout,
      changePassword,
      listUsers,
      createUser,
      updateUser,
      deleteUser,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
