import "./layout.css";
import { useState } from "react";
import { Navbar } from "./Navbar";
import { Sidebar } from "./Sidebar";
import { Footer } from "./Footer";

const USER_NAV = [
  { to: "/users/dashboard", label: "Dashboard", shortLabel: "Home", icon: "dashboard" },
  { to: "/users/devices", label: "Devices", shortLabel: "Devices", icon: "devices" },
  { to: "/users/mcp-settings", label: "MCP Settings", shortLabel: "MCP", icon: "link" },
  { to: "/users/files", label: "Files", shortLabel: "Files", icon: "files" },
  { to: "/users/logs", label: "Command logs", shortLabel: "Logs", icon: "logs" },
  { to: "/users/settings", label: "Settings", shortLabel: "Settings", icon: "settings" },
];

export function UserLayout({ children, online = true }) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="layout">
      <Navbar
        tier="users"
        online={online}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen((v) => !v)}
      />
      <div className="app-body">
        <Sidebar
          label="Workspace"
          items={USER_NAV}
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
        />
        <main className="main">
          <div className="main__inner">{children}</div>
        </main>
      </div>
      <Footer />
    </div>
  );
}
