import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { classifyRouteTier, normalizePathname, resolveSetupRedirect } from "../lib/routingLogic";
import { Button, Text } from "../components/ui";

/**
 * Prefix-aware history router (/, /users/*, /admin/*).
 * Refreshing on ANY route renders that exact route — never redirects to /.
 */

const RouterContext = createContext(null);
const ParamsContext = createContext({});

function parsePath() {
  const pathname = normalizePathname(window.location.pathname);
  return {
    pathname,
    tier: classifyRouteTier(pathname),
    search: window.location.search,
    hash: window.location.hash,
    path: pathname + window.location.search + window.location.hash,
  };
}

export function matchPath(pattern, pathname) {
  const cleanPattern = normalizePathname(pattern);
  const cleanPath = normalizePathname(pathname);
  const pParts = cleanPattern.split("/").filter(Boolean);
  const uParts = cleanPath.split("/").filter(Boolean);
  if (pParts.length !== uParts.length) return null;
  const params = {};
  for (let i = 0; i < pParts.length; i++) {
    if (pParts[i].startsWith(":")) {
      params[pParts[i].slice(1)] = decodeURIComponent(uParts[i]);
    } else if (pParts[i] !== uParts[i]) {
      return null;
    }
  }
  return params;
}

export function RouterProvider({ children }) {
  const [location, setLocation] = useState(parsePath);

  useEffect(() => {
    const onPop = () => setLocation(parsePath());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to, { replace = false } = {}) => {
    if (replace) window.history.replaceState(null, "", to);
    else window.history.pushState(null, "", to);
    setLocation(parsePath());
    window.scrollTo(0, 0);
  }, []);

  const value = useMemo(() => ({ ...location, navigate }), [location, navigate]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useLocation() {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error("useLocation must be used inside <RouterProvider>");
  return ctx;
}

export function useNavigate() {
  return useLocation().navigate;
}

export function useParams() {
  return useContext(ParamsContext);
}

export function Link({ to, children, className, onClick, ...rest }) {
  const { navigate } = useLocation();
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

export function SetupGuard({ ready, initialized, isAdmin, authError, onRetry, children }) {
  const { pathname, navigate } = useLocation();
  const redirectTarget =
    ready && initialized !== null
      ? resolveSetupRedirect({ initialized, pathname, isAdmin })
      : null;

  useEffect(() => {
    if (redirectTarget) {
      navigate(redirectTarget, { replace: true });
    }
  }, [redirectTarget, navigate]);

  if (ready && authError && initialized === null) {
    return (
      <div className="auth-shell">
        <Text as="span" variant="body" color="error">{authError}</Text>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    );
  }

  if (!ready || initialized === null) {
    return (
      <div className="auth-shell">
        <Text as="span" variant="caption">Checking system status...</Text>
      </div>
    );
  }

  if (redirectTarget) {
    return null;
  }

  return children;
}

export function Routes({ routes }) {
  const { pathname } = useLocation();
  for (const route of routes) {
    if (route.path === "*") {
      return <ParamsContext.Provider value={{}}>{route.element}</ParamsContext.Provider>;
    }
    const params = matchPath(route.path, pathname);
    if (params) {
      return (
        <ParamsContext.Provider value={params}>
          {route.element}
        </ParamsContext.Provider>
      );
    }
  }
  return null;
}
