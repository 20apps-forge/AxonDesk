import { RouterProvider, Routes } from "./router/AppRouter";
import { MainLayout } from "./components/layout/MainLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { DevicesPage } from "./pages/DevicesPage";
import { DeviceDetailPage } from "./pages/DeviceDetailPage";
import { FilesPage } from "./pages/FilesPage";
import { LogsPage } from "./pages/LogsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { NotFoundPage } from "./pages/NotFoundPage";

// Backend wiring points — injected later; safe empty defaults for now.
const devices = [];
const logs = [];

export default function App() {
  return (
    <RouterProvider>
      <MainLayout online>
        <Routes
          routes={[
            { path: "/", element: <DashboardPage devices={devices} /> },
            { path: "/devices", element: <DevicesPage devices={devices} /> },
            { path: "/devices/:id", element: <DeviceDetailPage devices={devices} /> },
            { path: "/files", element: <FilesPage devices={devices} /> },
            { path: "/logs", element: <LogsPage logs={logs} /> },
            { path: "/settings", element: <SettingsPage /> },
            { path: "*", element: <NotFoundPage /> },
          ]}
        />
      </MainLayout>
    </RouterProvider>
  );
}
