export type RouteTier = "public" | "users" | "admin" | "setup";

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === "/") return "/";
  return pathname.replace(/\/+$/, "") || "/";
}

export function classifyRouteTier(pathname: string): RouteTier {
  const clean = normalizePathname(pathname);
  if (clean === "/setup") {
    return "setup";
  }
  if (clean === "/admin" || clean.startsWith("/admin/")) {
    return "admin";
  }
  if (clean === "/users" || clean.startsWith("/users/")) {
    return "users";
  }
  return "public";
}

export function resolveSetupRedirect({
  initialized,
  pathname,
  isAdmin,
}: {
  initialized: boolean;
  pathname: string;
  isAdmin: boolean;
}): string | null {
  const clean = normalizePathname(pathname);
  if (!initialized) {
    return clean === "/setup" ? null : "/setup";
  }
  if (clean === "/setup") {
    return isAdmin ? "/admin/dashboard" : "/";
  }
  return null;
}

export function isNavItemActive(pathname: string, target: string): boolean {
  const cur = normalizePathname(pathname);
  const to = normalizePathname(target);
  if (to === "/" || to === "/users" || to === "/admin") {
    return cur === to || cur === `${to}/dashboard`;
  }
  if (to === "/users/dashboard") {
    return cur === "/users" || cur === "/users/dashboard";
  }
  if (to === "/admin/dashboard") {
    return cur === "/admin" || cur === "/admin/dashboard";
  }
  return cur === to || cur.startsWith(`${to}/`);
}

export function isUserAuthRoute(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return clean === "/users/login" || clean === "/users/register";
}

export function isAdminAuthRoute(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return clean === "/admin/login";
}
