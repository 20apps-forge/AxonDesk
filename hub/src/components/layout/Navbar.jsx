import { useState } from "react";
import { Link, useNavigate } from "../../router/AppRouter";
import { useAuth } from "../../lib/auth";
import { Badge, Icon, Text } from "../ui";
import { cn } from "../../lib/cn";
import { toast } from "../../lib/toast";

export function Navbar({
  tier = "public",
  online = true,
  onMenuToggle,
  menuOpen = false,
}) {
  const { user, logout, mode } = useAuth();
  const navigate = useNavigate();
  const [theme, setTheme] = useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.getAttribute("data-theme") || "light"
      : "light"
  );

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    setTheme(next);
    try { localStorage.setItem("axondesk.theme", next); } catch {}
  };

  const handleLogout = async () => {
    const res = await logout();
    if (res?.message) toast.info(res.message);
    if (tier === "admin") navigate("/admin/login");
    else if (tier === "users") navigate("/users/login");
  };

  const brandTarget =
    tier === "admin" ? "/admin/dashboard" : tier === "users" ? "/users/dashboard" : "/";

  return (
    <header className="navbar">
      {tier !== "public" && onMenuToggle && (
        <button
          type="button"
          className="icon-btn navbar__menu-btn"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={onMenuToggle}
        >
          <Icon name={menuOpen ? "x" : "menu"} size={16} />
        </button>
      )}

      <Link to={brandTarget} className="navbar__brand">
        <Icon name={tier === "admin" ? "shield" : "monitor"} size={16} />
        <Text as="span" variant="h3">AxonDesk</Text>
      </Link>

      {tier === "admin" && <Badge tone="primary">Admin</Badge>}

      <span className="navbar__status">
        <span className={cn("navbar__status-dot", !online && "navbar__status-dot--offline")} />
        {online ? "Hub online" : "Hub offline"}
      </span>

      {import.meta.env.DEV && mode === "demo" && <Badge tone="warning">Demo</Badge>}

      <span className="navbar__spacer" />

      {user && tier !== "public" && (
        <div className="navbar__user">
          <Text as="span" variant="caption">{user.email}</Text>
          <Badge tone={user.role === "admin" ? "primary" : "neutral"}>{user.role}</Badge>
        </div>
      )}

      <div className="navbar__actions">
        <button type="button" className="icon-btn" onClick={toggleTheme} aria-label="Toggle theme">
          <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
        </button>

        {tier === "public" && (
          <>
            <Link to="/users/login" className="btn btn--secondary btn--sm">
              Login
            </Link>
            <Link to="/users/register" className="btn btn--primary btn--sm">
              Register
            </Link>
          </>
        )}

        {tier === "users" && (
          <>
            <Link to="/users/files" className="btn btn--primary btn--sm">
              <Icon name="send" size={12} />
              Send file
            </Link>
            {user && (
              <button type="button" className="icon-btn" onClick={handleLogout} aria-label="Sign out">
                <Icon name="logout" size={16} />
              </button>
            )}
          </>
        )}

        {tier === "admin" && (
          <>
            <Link to="/users/dashboard" className="btn btn--secondary btn--sm">
              Workspace
            </Link>
            {user && (
              <button type="button" className="icon-btn" onClick={handleLogout} aria-label="Sign out">
                <Icon name="logout" size={16} />
              </button>
            )}
          </>
        )}
      </div>
    </header>
  );
}
