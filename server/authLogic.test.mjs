import test from "node:test";
import assert from "node:assert/strict";
import { createAuthDb, hashPassword, verifyPassword } from "./authDb.mjs";
import { createAuthRoutes } from "./authRoutes.mjs";

test("scrypt password hashing and verification", () => {
  const hash = hashPassword("StrongPass#2026");
  assert.equal(hash.startsWith("scrypt:"), true);
  assert.equal(verifyPassword("StrongPass#2026", hash), true);
  assert.equal(verifyPassword("WrongPass#2026", hash), false);
});

test("production SQLite bootstrap, lock, login, RBAC, and session lifecycle", async () => {
  const authDb = createAuthDb({ dbPath: ":memory:", getAdminKey: () => "" });

  assert.deepEqual(authDb.getStatus(), {
    mode: "production",
    needsBootstrap: true,
    adminKeyConfigured: false,
  });

  const boot = authDb.bootstrapAdmin({
    name: "Root Admin",
    email: "admin@prod.local",
    password: "AdminPassword!23",
  });
  assert.equal(boot.ok, true);
  assert.equal(boot.user.role, "admin");
  assert.ok(boot.token);

  // Second bootstrap attempt must fail with 409
  const secondBoot = authDb.bootstrapAdmin({
    name: "Attacker",
    email: "attacker@prod.local",
    password: "AdminPassword!23",
  });
  assert.equal(secondBoot.ok, false);
  assert.equal(secondBoot.status, 409);

  // Status now shows needsBootstrap false
  assert.equal(authDb.getStatus().needsBootstrap, false);

  // Standard user signup creates role "user"
  const reg = authDb.registerUser({
    name: "Operator",
    email: "op@prod.local",
    password: "UserPassword!23",
  });
  assert.equal(reg.ok, true);
  assert.equal(reg.user.role, "user");

  // Standard user cannot call admin routes
  const app = createAuthRoutes(authDb);
  const denied = await app.request("http://localhost/users", {
    headers: { Authorization: `Bearer ${reg.token}` },
  });
  assert.equal(denied.status, 403);

  // Admin can list users without password hashes
  const allowed = await app.request("http://localhost/users", {
    headers: { Authorization: `Bearer ${boot.token}` },
  });
  assert.equal(allowed.status, 200);
  const listJson = await allowed.json();
  assert.equal(listJson.users.length, 2);
  assert.equal(listJson.users[0].password_hash, undefined);

  // Admin cannot disable or delete self
  const selfDisable = authDb.adminUpdateUser(boot.user, boot.user.id, { active: false });
  assert.equal(selfDisable.ok, false);

  // Admin can disable standard user and sessions are revoked
  const disableUser = authDb.adminUpdateUser(boot.user, reg.user.id, { active: false });
  assert.equal(disableUser.ok, true);
  assert.equal(authDb.verifySession(reg.token), null);

  // Disabled user cannot log in
  const disabledLogin = authDb.login({ email: "op@prod.local", password: "UserPassword!23" });
  assert.equal(disabledLogin.ok, false);
  assert.equal(disabledLogin.status, 403);

  // Admin logout revokes session
  authDb.revokeSession(boot.token);
  assert.equal(authDb.verifySession(boot.token), null);

  authDb.close();
});

test("production SQLite /setup lock, /admin/login, /profile, and register guard", async () => {
  const authDb = createAuthDb({ dbPath: ":memory:", getAdminKey: () => "prod-secret-key" });
  const app = createAuthRoutes(authDb);

  // Before setup: initialized === false, register blocked
  const preStatus = await app.request("http://localhost/setup-status").then((r) => r.json());
  assert.equal(preStatus.initialized, false);

  const preReg = await app.request("http://localhost/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ name: "User", email: "u@prod.local", password: "Password#123" }),
  });
  assert.equal(preReg.status, 403);

  // Complete initial setup -> 201 and sets initialized === true
  const setupRes = await app.request("http://localhost/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "root@prod.local", password: "RootPass#2026" }),
  });
  assert.equal(setupRes.status, 201);
  const setupJson = await setupRes.json();
  assert.equal(setupJson.ok, true);
  assert.equal(setupJson.user.role, "admin");
  assert.ok(setupJson.sessionToken);

  const postStatus = await app.request("http://localhost/setup-status").then((r) => r.json());
  assert.equal(postStatus.initialized, true);

  // Second /setup must return 403
  const lockedRes = await app.request("http://localhost/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "evil@prod.local", password: "RootPass#2026" }),
  });
  assert.equal(lockedRes.status, 403);
  const lockedJson = await lockedRes.json();
  assert.equal(lockedJson.message, "Initial admin setup is already completed.");

  // Standard user cannot use /admin/login
  const regRes = await app.request("http://localhost/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ name: "Op One", email: "op@prod.local", password: "UserPass#2026" }),
  });
  assert.equal(regRes.status, 201);
  const regJson = await regRes.json();

  const nonAdminLogin = await app.request("http://localhost/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "op@prod.local", password: "UserPass#2026" }),
  });
  assert.equal(nonAdminLogin.status, 403);

  // Admin can sign in with email/password or ADMIN_KEY and update profile
  const adminKeyLogin = await app.request("http://localhost/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ adminKey: "prod-secret-key" }),
  });
  assert.equal(adminKeyLogin.status, 200);

  const profRes = await app.request("http://localhost/profile", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "AxonDesk",
      Authorization: `Bearer ${regJson.token}`,
    },
    body: JSON.stringify({ name: "Op Updated" }),
  });
  assert.equal(profRes.status, 200);
  const profJson = await profRes.json();
  assert.equal(profJson.user.name, "Op Updated");

  authDb.close();
});
