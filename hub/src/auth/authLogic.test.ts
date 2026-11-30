import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveAuthMode,
  normalizeEmail,
  validateEmail,
  validatePassword,
  validateLoginInput,
  validateRegisterInput,
  canManageUsers,
  canModifyTargetUser,
  type AuthUser,
} from "./authLogic";

test("resolveAuthMode strictly separates dev/demo from production", () => {
  assert.equal(resolveAuthMode({ DEV: true, PROD: false }), "demo");
  assert.equal(resolveAuthMode({ DEV: false, PROD: true }), "production");
  assert.equal(resolveAuthMode({ DEV: true, PROD: true }), "demo");
  assert.equal(resolveAuthMode({}), "production");
  assert.equal(resolveAuthMode(undefined), "production");
});

test("email and password validation rejects invalid inputs", () => {
  assert.equal(normalizeEmail("  Admin@AxonDesk.IO "), "admin@axondesk.io");
  assert.equal(validateEmail(""), "Email is required.");
  assert.equal(validateEmail("not-an-email"), "Enter a valid email address.");
  assert.equal(validateEmail("ops@example.com"), null);

  assert.equal(validatePassword(""), "Password is required.");
  assert.equal(validatePassword("short"), "Password must be at least 8 characters.");
  assert.equal(validatePassword("validPass123"), null);

  assert.equal(validateLoginInput({ email: "user@example.com", password: "" }), "Password is required.");
  assert.equal(validateLoginInput({ email: "user@example.com", password: "secret" }), null);

  assert.equal(
    validateRegisterInput({ name: "A", email: "user@example.com", password: "validPass123" }),
    "Name must be between 2 and 80 characters."
  );
  assert.equal(
    validateRegisterInput({ name: "Alice", email: "alice@example.com", password: "validPass123" }),
    null
  );
});

test("RBAC guards prevent self-lockout and removing last active admin", () => {
  const admin: AuthUser = { id: "u1", name: "Admin", email: "a@x.com", role: "admin", active: true };
  const admin2: AuthUser = { id: "u2", name: "Admin 2", email: "a2@x.com", role: "admin", active: true };
  const user: AuthUser = { id: "u3", name: "User", email: "u@x.com", role: "user", active: true };

  assert.equal(canManageUsers(admin), true);
  assert.equal(canManageUsers(user), false);
  assert.equal(canManageUsers({ ...admin, active: false }), false);

  assert.equal(canModifyTargetUser(admin, admin, "delete", 2).ok, false);
  assert.equal(canModifyTargetUser(admin, admin, "disable", 2).ok, false);
  assert.equal(canModifyTargetUser(admin, admin, "demote", 2).ok, false);

  assert.equal(canModifyTargetUser(admin, admin2, "delete", 1).ok, false);
  assert.equal(canModifyTargetUser(admin, admin2, "delete", 2).ok, true);
  assert.equal(canModifyTargetUser(user, admin2, "delete", 2).ok, false);
  assert.equal(canModifyTargetUser(admin, user, "delete", 1).ok, true);
});
