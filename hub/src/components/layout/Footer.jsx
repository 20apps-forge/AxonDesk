import "./layout.css";
import { Link } from "../../router/AppRouter";
import { Text } from "../ui";

export function Footer({ tier = "users" }) {
  return (
    <footer className="footer">
      <Text as="span" variant="caption">AxonDesk</Text>
      <div className="table-actions">
        {tier === "public" ? (
          <Text as="span" variant="caption">Streamable HTTP MCP</Text>
        ) : (
          <>
            <Link to="/users/dashboard"><Text as="span" variant="caption">Workspace</Text></Link>
            {tier === "admin" && (
              <Link to="/admin/dashboard"><Text as="span" variant="caption">Admin</Text></Link>
            )}
          </>
        )}
      </div>
    </footer>
  );
}
