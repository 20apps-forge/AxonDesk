import "./layout.css";
import { Link } from "../../router/AppRouter";
import { Text } from "../ui";
import { cn } from "../../lib/cn";

export function Footer({ tier = "users", online = true }) {
  return (
    <footer className="footer">
      {tier === "public" ? (
        <>
          <Text as="span" variant="caption">
            AxonDesk — Lightweight Edge-to-PC MCP Bridge
          </Text>
          <div className="landing-footer-meta">
            <Link to="/users/login">
              <Text as="span" variant="caption" color="secondary">User Login</Text>
            </Link>
            <Link to="/users/register">
              <Text as="span" variant="caption" color="secondary">Register</Text>
            </Link>
            <span className="navbar__status">
              <span className={cn("navbar__status-dot", !online && "navbar__status-dot--offline")} />
              {online ? "Hub Online" : "Hub Offline"}
            </span>
          </div>
        </>
      ) : (
        <>
          <Text as="span" variant="caption">AxonDesk</Text>
          <div className="table-actions">
            <Link to="/users/dashboard"><Text as="span" variant="caption">Workspace</Text></Link>
            {tier === "admin" && (
              <Link to="/admin/dashboard"><Text as="span" variant="caption">Admin</Text></Link>
            )}
          </div>
        </>
      )}
    </footer>
  );
}
