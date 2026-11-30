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

function RedirectTo({ to }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(to, { replace: true });
  }, [navigate, to]);
  return null;
}

function UserWorkspace() {
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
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
      } else if (res.status === 0) {
        setHubOnline(false);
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

  const refreshAll = useCallback(async () => {
    const [devRes, logRes] = await Promise.all([refreshDevices(), refreshLogs()]);
    if (devRes?.ok) return devRes;
    if (logRes?.ok) return logRes;
    return devRes;
  }, [refreshDevices, refreshLogs]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleRegisterDevice = async (payload) => {
    const res = await api.registerUserDevice(payload);
    if (res.ok) await refreshDevices();
    return res;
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

  return (
    <UserLayout online={hubOnline}>
      <Routes
        routes={[
          { path: "/users/login", element: <RedirectTo to="/users/dashboard" /> },
          { path: "/users/register", element: <RedirectTo to="/users/dashboard" /> },
          {
            path: "/users",
            element: (
              <UserDashboardPage
                devices={devices}
                loading={loadingDevices}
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
                onRefresh={refreshDevices}
                onRegister={handleRegisterDevice}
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
                onRefresh={refreshDevices}
                onRegister={handleRegisterDevice}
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
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(false);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, uRes, dRes, lRes, cfgRes] = await Promise.all([
        api.getAdminStats(),
        api.listAdminUsers(),
        api.listAdminDevices(),
        api.listAdminLogs(150),
        api.getAdminSettings(),
      ]);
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

  const handleUpdateUser = async (userId, patch) => {
    const res = await api.updateAdminUser(userId, patch);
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
    <AdminLayout online>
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
                loading={loading}
                onRefresh={refreshAll}
                onUpdateUser={handleUpdateUser}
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

function TierRouter() {
  const { tier, pathname } = useLocation();
  const { ready, initialized, user, isAdmin } = useAuth();

  return (
    <SetupGuard ready={ready} initialized={initialized} isAdmin={isAdmin}>
      {tier === "setup" ? (
        <AdminSetupPage />
      ) : tier === "public" ? (
        <PublicLayout online>
          <Routes
            routes={[
              { path: "/", element: <HomePage /> },
              { path: "*", element: <NotFoundPage /> },
            ]}
          />
        </PublicLayout>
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
