import { Link } from "../router/AppRouter";
import { Text } from "../components/ui";

export function NotFoundPage() {
  return (
    <div className="page">
      <Text as="h1" variant="h1">404</Text>
      <Text as="p" variant="body" color="secondary">Page not found.</Text>
      <Link to="/" className="btn btn--secondary btn--sm">Back to dashboard</Link>
    </div>
  );
}
