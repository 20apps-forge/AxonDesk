import "./layout.css";
import { Link } from "../../router/AppRouter";
import { Text } from "../ui";

export function Footer() {
  return (
    <footer className="footer">
      <Text as="span" variant="caption">AxonDesk</Text>
      <div className="table-actions">
        <Link to="/users/login"><Text as="span" variant="caption">Workspace</Text></Link>
        <Link to="/admin/login"><Text as="span" variant="caption">Admin</Text></Link>
      </div>
    </footer>
  );
}
