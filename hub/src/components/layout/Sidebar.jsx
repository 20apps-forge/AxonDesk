import { Link, useLocation } from "../../router/AppRouter";
import { Icon, Text } from "../ui";
import { cn } from "../../lib/cn";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: "dashboard" },
  { to: "/devices", label: "Devices", icon: "devices" },
  { to: "/files", label: "Files", icon: "files" },
  { to: "/logs", label: "Command logs", icon: "logs" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

function isActive(pathname, to) {
  return to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(to + "/");
}

export function Sidebar() {
  const { pathname } = useLocation();
  return (
    <aside className="sidebar">
      <div className="sidebar__label">Navigate</div>
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className={cn("nav-item", isActive(pathname, item.to) && "nav-item--active")}
        >
          <Icon name={item.icon} size={15} />
          <Text as="span" variant="body">{item.label}</Text>
        </Link>
      ))}
    </aside>
  );
}
