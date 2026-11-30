import { Link, useLocation } from "../../router/AppRouter";
import { Icon, Text, ToastHost } from "../ui";
import { cn } from "../../lib/cn";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: "dashboard" },
  { to: "/devices", label: "Devices", icon: "devices" },
  { to: "/files", label: "Files", icon: "files" },
  { to: "/logs", label: "Logs", icon: "logs" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

const MOBILE_ITEMS = NAV_ITEMS.slice(0, 4);

function isActive(pathname, to) {
  return to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(to + "/");
}

export function Navbar({ online = true }) {
  const { pathname } = useLocation();

  const toggleTheme = () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("axondesk.theme", next); } catch {}
  };

  return (
    <>
      <header className="navbar">
        <Link to="/" className="navbar__brand">
          <Icon name="monitor" size={16} />
          <Text as="span" variant="h3">AxonDesk</Text>
        </Link>
        <span className="navbar__status">
          <span className={cn("navbar__status-dot", !online && "navbar__status-dot--offline")} />
          {online ? "Hub online" : "Hub offline"}
        </span>
        <span className="navbar__spacer" />
        <div className="navbar__actions">
          <button className="icon-btn navbar__menu-btn" aria-label="Menu">
            <Icon name="menu" size={16} />
          </button>
          <button className="icon-btn" onClick={toggleTheme} aria-label="Toggle theme">
            <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
          </button>
          <Link to="/files" className="btn btn--primary btn--sm">
            <Icon name="send" size={12} />
            Send file
          </Link>
        </div>
      </header>
      <nav className="bottom-nav">
        {MOBILE_ITEMS.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={cn("bottom-nav__item", isActive(pathname, item.to) && "bottom-nav__item--active")}
          >
            <Icon name={item.icon} size={18} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
