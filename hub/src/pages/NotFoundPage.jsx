import { Link, useLocation } from "../router/AppRouter";
import { classifyRouteTier } from "../lib/routingLogic";
import { Text } from "../components/ui";

export function NotFoundPage() {
  const { pathname } = useLocation();
  const tier = classifyRouteTier(pathname);
  const target =
    tier === "admin"
      ? { to: "/admin/dashboard", label: "Back to admin dashboard" }
      : tier === "users"
        ? { to: "/users/dashboard", label: "Back to workspace" }
        : { to: "/", label: "Back to home" };

  return (
    <div className="page">
      <Text as="h1" variant="h1">404</Text>
      <Text as="p" variant="body" color="secondary">Page not found.</Text>
      <Link to={target.to} className="btn btn--secondary btn--sm">{target.label}</Link>
    </div>
  );
}
