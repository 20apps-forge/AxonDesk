import { Link, useLocation } from "../../router/AppRouter";
import { Icon, Text } from "../ui";
import { cn } from "../../lib/cn";
import { isNavItemActive } from "../../lib/routingLogic";

export function Sidebar({
  items = [],
  label = "Navigate",
  open = false,
  onClose,
}) {
  const { pathname } = useLocation();
  const mobileItems = items.slice(0, 6);

  return (
    <>
      {open && <div className="sidebar-backdrop" onClick={onClose} aria-hidden="true" />}

      <aside className={cn("sidebar", open && "sidebar--open")}>
        <div className="sidebar__label">{label}</div>
        {items.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            onClick={onClose}
            className={cn("nav-item", isNavItemActive(pathname, item.to) && "nav-item--active")}
          >
            <Icon name={item.icon} size={15} />
            <Text as="span" variant="body">{item.label}</Text>
          </Link>
        ))}
      </aside>

      <nav className="bottom-nav">
        {mobileItems.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={cn("bottom-nav__item", isNavItemActive(pathname, item.to) && "bottom-nav__item--active")}
          >
            <Icon name={item.icon} size={18} />
            <span>{item.shortLabel || item.label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
