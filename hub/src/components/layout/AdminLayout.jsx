import "./layout.css";
import { useState } from "react";
import { Navbar } from "./Navbar";
import { Sidebar } from "./Sidebar";
import { Footer } from "./Footer";

const ADMIN_NAV = [
  { to: "/admin/dashboard", label: "Overview", shortLabel: "Home", icon: "dashboard" },
  { to: "/admin/users", label: "Users", shortLabel: "Users", icon: "users" },
  { to: "/admin/devices", label: "Fleet", shortLabel: "Fleet", icon: "devices" },
  { to: "/admin/logs", label: "Audit logs", shortLabel: "Logs", icon: "logs" },
  { to: "/admin/settings", label: "Guardrails", shortLabel: "Settings", icon: "settings" },
];

export function AdminLayout({ children, online = true }) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="layout">
      <Navbar
        tier="admin"
        online={online}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen((v) => !v)}
      />
      <div className="app-body">
        <Sidebar
          label="Admin"
          items={ADMIN_NAV}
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
