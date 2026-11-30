import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

/**
 * Minimal dependency-free history router.
 * Refreshing on ANY route renders that exact route — no redirects.
 */

const RouterContext = createContext(null);
const ParamsContext = createContext({});

function parsePath() {
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    path: window.location.pathname + window.location.search + window.location.hash,
  };
}

/** Match "/devices/:id" style patterns. Returns params object or null. */
export function matchPath(pattern, pathname) {
  const pParts = pattern.split("/").filter(Boolean);
  const uParts = pathname.split("/").filter(Boolean);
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

export function Link({ to, children, className, ...rest }) {
  const { navigate } = useLocation();
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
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

/** First match wins; "*" is the fallback. Params exposed via useParams(). */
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
