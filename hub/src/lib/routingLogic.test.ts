import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyRouteTier,
  isAdminAuthRoute,
  isNavItemActive,
  isUserAuthRoute,
  normalizePathname,
  resolveSetupRedirect,
} from "./routingLogic";

test("classifyRouteTier separates /, /setup, /users/*, and /admin/*", () => {
  assert.equal(classifyRouteTier("/"), "public");
  assert.equal(classifyRouteTier("/setup"), "setup");
  assert.equal(classifyRouteTier("/users"), "users");
  assert.equal(classifyRouteTier("/users/devices/pc-01"), "users");
  assert.equal(classifyRouteTier("/admin"), "admin");
  assert.equal(classifyRouteTier("/admin/users"), "admin");
});

test("resolveSetupRedirect enforces /setup lock until initialized", () => {
  assert.equal(resolveSetupRedirect({ initialized: false, pathname: "/", isAdmin: false }), "/setup");
  assert.equal(resolveSetupRedirect({ initialized: false, pathname: "/users/login", isAdmin: false }), "/setup");
  assert.equal(resolveSetupRedirect({ initialized: false, pathname: "/admin/dashboard", isAdmin: false }), "/setup");
  assert.equal(resolveSetupRedirect({ initialized: false, pathname: "/setup", isAdmin: false }), null);

  assert.equal(resolveSetupRedirect({ initialized: true, pathname: "/setup", isAdmin: false }), "/");
  assert.equal(resolveSetupRedirect({ initialized: true, pathname: "/setup", isAdmin: true }), "/admin/dashboard");
  assert.equal(resolveSetupRedirect({ initialized: true, pathname: "/users/devices", isAdmin: false }), null);
  assert.equal(resolveSetupRedirect({ initialized: true, pathname: "/admin/users", isAdmin: true }), null);
});

test("normalizePathname trims trailing slashes except root", () => {
  assert.equal(normalizePathname("/"), "/");
  assert.equal(normalizePathname("/users/"), "/users");
  assert.equal(normalizePathname("/admin/devices/"), "/admin/devices");
});

test("isNavItemActive handles dashboard aliases and nested device paths", () => {
  assert.equal(isNavItemActive("/users", "/users/dashboard"), true);
  assert.equal(isNavItemActive("/users/dashboard", "/users/dashboard"), true);
  assert.equal(isNavItemActive("/users/devices/pc-1", "/users/devices"), true);
  assert.equal(isNavItemActive("/admin", "/admin/dashboard"), true);
  assert.equal(isNavItemActive("/admin/users", "/admin/dashboard"), false);
});

test("auth route detection identifies login/register paths", () => {
  assert.equal(isUserAuthRoute("/users/login"), true);
  assert.equal(isUserAuthRoute("/users/register"), true);
  assert.equal(isUserAuthRoute("/users/devices"), false);
  assert.equal(isAdminAuthRoute("/admin/login"), true);
  assert.equal(isAdminAuthRoute("/admin/users"), false);
});
