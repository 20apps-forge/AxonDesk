import { useCallback, useEffect, useState } from "react";
import { RouterProvider, Routes, SetupGuard, useLocation, useNavigate } from "./router/AppRouter";
import { AuthProvider, useAuth } from "./lib/auth";
import { PublicLayout } from "./components/layout/PublicLayout";
import { UserLayout } from "./components/layout/UserLayout";
import { AdminLayout } from "./components/layout/AdminLayout";
import { Text, ToastHost } from "./components/ui";
import { HomePage } from "./pages/public/HomePage";
import { UserLoginPage } from "./pages/users/UserLoginPage";
import { UserRegisterPage } from "./pages/users/UserRegisterPage";
import { UserDashboardPage } from "./pages/users/UserDashboardPage";
import { UserDevicesPage } from "./pages/users/UserDevicesPage";
import { UserFilesPage } from "./pages/users/UserFilesPage";
import { UserLogsPage } from "./pages/users/UserLogsPage";
import { UserMcpSettingsPage } from "./pages/users/UserMcpSettingsPage";
import { UserSettingsPage } from "./pages/users/UserSettingsPage";
import { AdminLoginPage } from "./pages/admin/AdminLoginPage";
import { AdminSetupPage } from "./pages/admin/AdminSetupPage";
import { AdminDashboardPage } from "./pages/admin/AdminDashboardPage";
import { AdminUsersPage } from "./pages/admin/AdminUsersPage";
import { AdminDevicesPage } from "./pages/admin/AdminDevicesPage";
import { AdminLogsPage } from "./pages/admin/AdminLogsPage";
import { AdminSettingsPage } from "./pages/admin/AdminSettingsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { api } from "./lib/api";
import { sanitizePostLoginRedirect } from "./lib/mcpClients";

function RedirectTo({ to }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(to, { replace: true });
  }, [navigate, to]);
  return null;
}

function LoginRedirectWithNext() {
  const navigate = useNavigate();
  useEffect(() => {
    const nextRaw =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("next")
        : null;
    const safeNext = sanitizePostLoginRedirect(nextRaw);
    if (safeNext) {
      if (safeNext.startsWith("/api/oauth/authorize")) {
        window.location.assign(safeNext);
        return;
      }
      navigate(safeNext, { replace: true });
      return;
    }
    navigate("/users/dashboard", { replace: true });
  }, [navigate]);
  return null;
}

function UserWorkspace() {
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [mcpHubUrl, setMcpHubUrl] = useState("");
  const [mcpClients, setMcpClients] = useState([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [loadingMcpHub, setLoadingMcpHub] = useState(false);
  const [loadingMcpClients, setLoadingMcpClients] = useState(false);
  const [rotatingMcpHub, setRotatingMcpHub] = useState(false);
  const [runningCommand, setRunningCommand] = useState(false);
  const [sendingFiles, setSendingFiles] = useState(false);
  const [hubOnline, setHubOnline] = useState(true);

  const refreshDevices = useCallback(async () => {
    setLoadingDevices(true);
    try {
      const res = await api.listUserDevices();
      if (res.ok && Array.isArray(res.devices)) {
        setDevices(res.devices);
        setHubOnline(true);
      } else {
        const statusRes = await api.getPublicStatus().catch(() => null);
        setHubOnline(Boolean(statusRes?.ok && statusRes?.service === "online"));
      }
      return res;
    } finally {
      setLoadingDevices(false);
    }
  }, []);

  const refreshLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await api.listUserLogs({ limit: 100 });
      if (res.ok && Array.isArray(res.logs)) {
        setLogs(res.logs);
      }
      return res;
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  const refreshMcpHub = useCallback(async () => {
    setLoadingMcpHub(true);
    try {
      const res = await api.getUserMcpHub();
      if (res.ok && res.mcp_url) {
        setMcpHubUrl(res.mcp_url);
      }
      return res;
    } finally {
      setLoadingMcpHub(false);
    }
  }, []);

  const refreshMcpClients = useCallback(async () => {
    setLoadingMcpClients(true);
    try {
      const res = await api.listMcpClients();
      if (res.ok && Array.isArray(res.clients)) {
        setMcpClients(res.clients);
      }
      return res;
    } finally {
      setLoadingMcpClients(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    const [devRes, logRes] = await Promise.all([
      refreshDevices(),
      refreshLogs(),
      refreshMcpHub(),
      refreshMcpClients(),
    ]);
    if (devRes?.ok) return devRes;
    if (logRes?.ok) return logRes;
    return devRes;
  }, [refreshDevices, refreshLogs, refreshMcpHub, refreshMcpClients]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleRegisterDevice = async (payload) => {
    const res = await api.registerUserDevice(payload);
    if (res.ok) await refreshDevices();
    return res;
  };

  const handleRenameDevice = async (deviceId, nickname) => {
    const res = await api.updateUserDevice(deviceId, { nickname });
    if (res.ok && res.device) {
      setDevices((prev) =>
        prev.map((d) => (d.id === deviceId ? { ...d, ...res.device } : d))
      );
      await refreshLogs();
    }
    return res;
  };

  const handleRotateMcpHub = async () => {
    setRotatingMcpHub(true);
    try {
      const res = await api.rotateUserMcpHub();
      if (res.ok && res.mcp_url) {
        setMcpHubUrl(res.mcp_url);
      }
      return res;
    } finally {
      setRotatingMcpHub(false);
    }
  };

  const handleRotateToken = async (deviceId) => {
    return api.rotateDeviceToken(deviceId);
  };

  const handleTogglePause = async (id, paused) => {
    const res = await api.toggleUserDevicePause(id, paused);
    if (res.ok) await refreshDevices();
    return res;
  };

  const handleDeleteDevice = async (id) => {
    const res = await api.deleteUserDevice(id);
    if (res.ok) await refreshDevices();
    return res;
  };

  const handleCommand = async (payload) => {
    setRunningCommand(true);
    try {
      const res = await api.runUserCommand(payload);
      await refreshLogs();
      return res;
    } finally {
      setRunningCommand(false);
    }
  };

  const handleSendFiles = async (payload) => {
    setSendingFiles(true);
    try {
      const res = await api.pushUserFiles(payload);
      await refreshLogs();
      return res;
    } finally {
      setSendingFiles(false);
    }
  };

  const handleInvokeTool = async (payload) => {
    const res = await api.invokeUserTool(payload);
    await refreshLogs();
    return res;
  };

  const handleCreateMcpClient = async (payload) => {
    const res = await api.createMcpClient(payload);
    if (res?.ok) await refreshMcpClients();
    return res;
  };

  const handleToggleMcpClientStatus = async (clientId, status) => {
    const res = await api.updateMcpClient(clientId, { status });
    if (res?.ok) await refreshMcpClients();
    return res;
  };

  const handleRotateMcpClient = async (clientId) => {
    const res = await api.rotateMcpClient(clientId);
    if (res?.ok) await refreshMcpClients();
    return res;
  };

  const handleDeleteMcpClient = async (clientId) => {
    const res = await api.deleteMcpClient(clientId);
    if (res?.ok) await refreshMcpClients();
    return res;
  };

  return (
    <UserLayout online={hubOnline}>
      <Routes
        routes={[
          { path: "/users/login", element: <LoginRedirectWithNext /> },
          { path: "/users/register", element: <RedirectTo to="/users/dashboard" /> },
          {
            path: "/users",
            element: (
              <UserDashboardPage
                devices={devices}
                loading={loadingDevices}
                mcpHubUrl={mcpHubUrl}
                loadingMcpHub={loadingMcpHub}
                rotatingMcpHub={rotatingMcpHub}
                onRotateMcpHub={handleRotateMcpHub}
                onRenameDevice={handleRenameDevice}
                onTogglePause={handleTogglePause}
                onDelete={handleDeleteDevice}
              />
            ),
          },
          {
            path: "/users/dashboard",
            element: (
              <UserDashboardPage
                devices={devices}
                loading={loadingDevices}
                mcpHubUrl={mcpHubUrl}
                loadingMcpHub={loadingMcpHub}
                rotatingMcpHub={rotatingMcpHub}
                onRotateMcpHub={handleRotateMcpHub}
                onRenameDevice={handleRenameDevice}
                onTogglePause={handleTogglePause}
                onDelete={handleDeleteDevice}
              />
            ),
          },
          {
            path: "/users/devices",
            element: (
              <UserDevicesPage
                devices={devices}
                loading={loadingDevices}
                mcpHubUrl={mcpHubUrl}
                loadingMcpHub={loadingMcpHub}
                rotatingMcpHub={rotatingMcpHub}
                onRotateMcpHub={handleRotateMcpHub}
                onRefresh={refreshDevices}
                onRegister={handleRegisterDevice}
                onRenameDevice={handleRenameDevice}
                onRotateToken={handleRotateToken}
                onTogglePause={handleTogglePause}
                onDelete={handleDeleteDevice}
                onInvokeTool={handleInvokeTool}
              />
            ),
          },
          {
            path: "/users/devices/:id",
            element: (
              <UserDevicesPage
                devices={devices}
                loading={loadingDevices}
                mcpHubUrl={mcpHubUrl}
                loadingMcpHub={loadingMcpHub}
                rotatingMcpHub={rotatingMcpHub}
                onRotateMcpHub={handleRotateMcpHub}
                onRefresh={refreshDevices}
                onRegister={handleRegisterDevice}
                onRenameDevice={handleRenameDevice}
                onRotateToken={handleRotateToken}
                onTogglePause={handleTogglePause}
                onDelete={handleDeleteDevice}
                onInvokeTool={handleInvokeTool}
              />
            ),
          },
          {
            path: "/users/files",
            element: (
              <UserFilesPage
                devices={devices}
                loading={loadingDevices}
                onSend={handleSendFiles}
                sending={sendingFiles}
              />
            ),
          },
          {
            path: "/users/logs",
            element: (
              <UserLogsPage
                devices={devices}
                logs={logs}
                onCommand={handleCommand}
                onRefresh={refreshLogs}
                running={runningCommand}
                loading={loadingLogs}
                loadingDevices={loadingDevices}
              />
            ),
          },
          {
            path: "/users/mcp-settings",
            element: (
              <UserMcpSettingsPage
                clients={mcpClients}
                loading={loadingMcpClients}
                onRefresh={refreshMcpClients}
                onCreate={handleCreateMcpClient}
                onToggleStatus={handleToggleMcpClientStatus}
                onRotate={handleRotateMcpClient}
                onDelete={handleDeleteMcpClient}
              />
            ),
          },
          {
            path: "/users/settings",
            element: <UserSettingsPage onSettingsSaved={refreshAll} />,
          },
          { path: "*", element: <NotFoundPage /> },
        ]}
      />
    </UserLayout>
  );
}

function AdminPanel() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [adminHubOnline, setAdminHubOnline] = useState(true);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const responses = await Promise.all([
        api.getAdminStats(),
        api.listAdminUsers(),
        api.listAdminDevices(),
        api.listAdminLogs(150),
        api.getAdminSettings(),
      ]);
      const [sRes, uRes, dRes, lRes, cfgRes] = responses;
      const anyOk = responses.some((r) => r?.ok === true || r?.status === 200);
      if (anyOk) {
        setAdminHubOnline(true);
      } else {
        const statusRes = await api.getPublicStatus().catch(() => null);
        setAdminHubOnline(Boolean(statusRes?.ok && statusRes?.service === "online"));
      }
      if (sRes?.ok && sRes.stats) setStats(sRes.stats);
      if (uRes?.ok && Array.isArray(uRes.users)) setUsers(uRes.users);
      if (dRes?.ok && Array.isArray(dRes.devices)) setDevices(dRes.devices);
      if (lRes?.ok && Array.isArray(lRes.logs)) setLogs(lRes.logs);
      if (cfgRes?.ok && cfgRes.settings) setSettings(cfgRes.settings);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleCreateUser = async (payload) => {
    const res = await api.createAdminUser(payload);
    if (res?.ok) await refreshAll();
    return res;
  };

  const handleUpdateUser = async (userId, patch) => {
    const res = await api.updateAdminUser(userId, patch);
    if (res?.ok) await refreshAll();
    return res;
  };

  const handleDeleteUser = async (userId) => {
    const res = await api.deleteAdminUser(userId);
    if (res?.ok) await refreshAll();
    return res;
  };

  const handleKillSwitch = async (deviceId, paused) => {
    const res = await api.killAdminDevice(deviceId, paused);
    if (res?.ok) await refreshAll();
    return res;
  };

  const handleSaveSettings = async (nextSettings) => {
    const res = await api.updateAdminSettings(nextSettings);
    if (res?.ok && res.settings) setSettings(res.settings);
    return res;
  };

  return (
    <AdminLayout online={adminHubOnline}>
      <Routes
        routes={[
          { path: "/admin/login", element: <RedirectTo to="/admin/dashboard" /> },
          {
            path: "/admin",
            element: (
              <AdminDashboardPage stats={stats} loading={loading} onRefresh={refreshAll} />
            ),
          },
          {
            path: "/admin/dashboard",
            element: (
              <AdminDashboardPage stats={stats} loading={loading} onRefresh={refreshAll} />
            ),
          },
          {
            path: "/admin/users",
            element: (
              <AdminUsersPage
                users={users}
                currentUserId={user?.id || ""}
                loading={loading}
                onRefresh={refreshAll}
                onCreateUser={handleCreateUser}
                onUpdateUser={handleUpdateUser}
                onDeleteUser={handleDeleteUser}
              />
            ),
          },
          {
            path: "/admin/devices",
            element: (
              <AdminDevicesPage
                devices={devices}
                loading={loading}
                onRefresh={refreshAll}
                onKillSwitch={handleKillSwitch}
              />
            ),
          },
          {
            path: "/admin/logs",
            element: <AdminLogsPage logs={logs} loading={loading} onRefresh={refreshAll} />,
          },
          {
            path: "/admin/settings",
            element: <AdminSettingsPage settings={settings} onSave={handleSaveSettings} />,
          },
          { path: "*", element: <NotFoundPage /> },
        ]}
      />
    </AdminLayout>
  );
}

function PublicShell() {
  const [publicStatus, setPublicStatus] = useState(null);

  useEffect(() => {
    let active = true;
    api
      .getPublicStatus()
      .then((res) => {
        if (!active) return;
        if (res && res.ok && res.service === "online") {
          setPublicStatus(res);
        } else {
          setPublicStatus({
            ok: false,
            service: "offline",
            active_agents: 0,
            total_devices: 0,
            registration_enabled: res?.registration_enabled,
          });
        }
      })
      .catch(() => {
        if (active) {
          setPublicStatus({ ok: false, service: "offline", active_agents: 0, total_devices: 0 });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const publicOnline = Boolean(publicStatus?.ok && publicStatus?.service === "online");

  return (
    <PublicLayout online={publicOnline}>
      <Routes
        routes={[
          { path: "/", element: <HomePage status={publicStatus} /> },
          { path: "*", element: <NotFoundPage /> },
        ]}
      />
    </PublicLayout>
  );
}

function TierRouter() {
  const { tier, pathname } = useLocation();
  const { ready, initialized, authError, refreshSession, user, isAdmin } = useAuth();

  return (
    <SetupGuard
      ready={ready}
      initialized={initialized}
      isAdmin={isAdmin}
      authError={authError}
      onRetry={refreshSession}
    >
      {tier === "setup" ? (
        <AdminSetupPage />
      ) : tier === "public" ? (
        <PublicShell />
      ) : !ready ? (
        <div className="auth-shell">
          <Text as="span" variant="caption">Checking session...</Text>
        </div>
      ) : tier === "users" ? (
        !user ? (
          pathname === "/users/register" ? <UserRegisterPage /> : <UserLoginPage />
        ) : (
          <UserWorkspace />
        )
      ) : tier === "admin" ? (
        !user || user.role !== "admin" ? <AdminLoginPage /> : <AdminPanel />
      ) : null}
    </SetupGuard>
  );
}

export default function App() {
  return (
    <RouterProvider>
      <AuthProvider>
        <TierRouter />
        <ToastHost />
      </AuthProvider>
    </RouterProvider>
  );
}
