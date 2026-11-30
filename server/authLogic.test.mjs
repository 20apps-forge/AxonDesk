import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createAuthDb, hashPassword, verifyPassword } from "./authDb.mjs";
import { createAuthRoutes } from "./authRoutes.mjs";
import { createAgentBroker } from "./wsAgent.mjs";
import { createProductionApp } from "./index.mjs";

test("scrypt and pbkdf2 password hashing and verification", () => {
  const hash = hashPassword("StrongPass#2026");
  assert.equal(hash.startsWith("scrypt:"), true);
  assert.equal(verifyPassword("StrongPass#2026", hash), true);
  assert.equal(verifyPassword("WrongPass#2026", hash), false);

  const salt = crypto.randomBytes(16);
  const derived = crypto.pbkdf2Sync("StrongPass#2026", salt, 100_000, 32, "sha256");
  const pbkdf2Hash = `pbkdf2$100000$${salt.toString("hex")}$${derived.toString("hex")}`;
  assert.equal(verifyPassword("StrongPass#2026", pbkdf2Hash), true);
  assert.equal(verifyPassword("WrongPass#2026", pbkdf2Hash), false);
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

  // Admin cannot disable or demote self or last active admin
  const selfDisable = authDb.adminUpdateUser(boot.user, boot.user.id, { active: false });
  assert.equal(selfDisable.ok, false);
  assert.equal(selfDisable.status, 400);

  const selfDemote = authDb.adminUpdateUser(boot.user, boot.user.id, { role: "user" });
  assert.equal(selfDemote.ok, false);
  assert.equal(selfDemote.status, 400);

  // Break-glass admin-key cannot suspend or demote the last active admin
  const lastAdminSuspend = authDb.adminUpdateUser({ id: "admin-key", role: "admin" }, boot.user.id, {
    status: "suspended",
  });
  assert.equal(lastAdminSuspend.ok, false);
  assert.equal(lastAdminSuspend.status, 400);

  // Admin can disable standard user and sessions are revoked
  const disableUser = authDb.adminUpdateUser(boot.user, reg.user.id, { active: false });
  assert.equal(disableUser.ok, true);
  assert.equal(disableUser.user.status, "suspended");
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

test("BUG-06: ADMIN_KEY cannot bypass /setup or log in via /api/auth/login", async () => {
  const authDb = createAuthDb({ dbPath: ":memory:", getAdminKey: () => "prod-secret-key" });
  const app = createAuthRoutes(authDb);

  // Before setup: initialized === false
  const preStatus = await app.request("http://localhost/setup-status").then((r) => r.json());
  assert.equal(preStatus.initialized, false);

  // Before setup: /admin/login with ADMIN_KEY must be blocked (403)
  const preAdminKey = await app.request("http://localhost/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ adminKey: "prod-secret-key" }),
  });
  assert.equal(preAdminKey.status, 403);

  // Regular /login with ADMIN_KEY as password must fail (401) and never auto-create admin
  const loginBypassAttempt = await app.request("http://localhost/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "attacker@prod.local", password: "prod-secret-key" }),
  });
  assert.equal(loginBypassAttempt.status, 401);
  assert.equal(authDb.listUsers().length, 0);
  assert.equal(authDb.getSetupStatus().initialized, false);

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

  // Even after setup, regular /login rejects ADMIN_KEY as password for existing admin
  const existingAdminKeyInLogin = await app.request("http://localhost/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "root@prod.local", password: "prod-secret-key" }),
  });
  assert.equal(existingAdminKeyInLogin.status, 401);

  // After setup, /admin/login with ADMIN_KEY succeeds as virtual admin-key user
  const adminKeyLogin = await app.request("http://localhost/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ adminKey: "prod-secret-key" }),
  });
  assert.equal(adminKeyLogin.status, 200);
  const adminKeyJson = await adminKeyLogin.json();
  assert.equal(adminKeyJson.user.id, "admin-key");
  assert.equal(authDb.listUsers().length, 1);

  // Virtual admin-key profile updates return 400 cleanly
  const adminKeyProfile = await app.request("http://localhost/profile", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "AxonDesk",
      Authorization: `Bearer ${adminKeyJson.token}`,
    },
    body: JSON.stringify({ name: "Modified" }),
  });
  assert.equal(adminKeyProfile.status, 400);

  // Register user and test normal profile update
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

test("BUG-01 + BUG-02 + ERR-02 + CSRF: unified production app mounts workspace, admin, MCP, and WS guards", async () => {
  const authDb = createAuthDb({ dbPath: ":memory:", getAdminKey: () => "prod-admin-key" });
  const broker = createAgentBroker(authDb);
  const app = createProductionApp({
    authDb,
    broker,
    getAdminKey: () => "prod-admin-key",
    getAllowedOrigins: () => "https://allowed.example",
  });

  // Setup admin first
  const setupRes = await app.request("http://localhost/api/auth/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "admin@prod.local", password: "RootPass#2026" }),
  });
  assert.equal(setupRes.status, 201);
  const { token: adminToken } = await setupRes.json();

  // CSRF: missing Origin & X-Requested-With on cookie-style POST is blocked (403)
  const csrfBlocked = await app.request("http://localhost/api/auth/logout", {
    method: "POST",
  });
  assert.equal(csrfBlocked.status, 403);

  // CSRF: disallowed Origin is blocked (403)
  const evilOrigin = await app.request("http://localhost/api/auth/logout", {
    method: "POST",
    headers: { Origin: "https://evil.example", "X-Requested-With": "AxonDesk" },
  });
  assert.equal(evilOrigin.status, 403);

  // CSRF: allowlisted Origin succeeds (200)
  const corsAllowed = await app.request("http://localhost/api/auth/public-status", {
    method: "GET",
    headers: { Origin: "https://allowed.example" },
  });
  assert.equal(corsAllowed.status, 200);
  assert.equal(corsAllowed.headers.get("Access-Control-Allow-Origin"), "https://allowed.example");

  // Unauthenticated /api/users/* -> 401; /api/admin/* -> 403; /mcp/pc-1 -> 401
  assert.equal((await app.request("http://localhost/api/users/devices")).status, 401);
  assert.equal((await app.request("http://localhost/api/admin/stats")).status, 403);
  assert.equal((await app.request("http://localhost/mcp/pc-1", { method: "POST" })).status, 401);

  // HTTP GET to /ws/agent returns 426 Upgrade Required
  assert.equal((await app.request("http://localhost/ws/agent")).status, 426);

  // Unknown /api/* returns JSON 404 (not SPA HTML)
  const unknownApi = await app.request("http://localhost/api/does-not-exist");
  assert.equal(unknownApi.status, 404);
  const unknownJson = await unknownApi.json();
  assert.equal(unknownJson.ok, false);

  // Register device via /api/users/devices
  const devCreate = await app.request("http://localhost/api/users/devices", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ id: "node-pc-01", name: "Node Workstation" }),
  });
  assert.equal(devCreate.status, 201);
  const devJson = await devCreate.json();
  assert.equal(devJson.device.id, "node-pc-01");
  assert.ok(devJson.token.startsWith("axd_"));

  // MCP initialize + tools/list work with device token
  const mcpInit = await app.request("http://localhost/mcp/node-pc-01", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${devJson.token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
  });
  assert.equal(mcpInit.status, 200);
  const mcpTools = await app.request("http://localhost/mcp/node-pc-01", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${devJson.token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  }).then((r) => r.json());
  assert.equal(mcpTools.result.tools.length, 6);

  // Pausing device blocks /mcp/:deviceId with 423
  const pauseRes = await app.request("http://localhost/api/users/devices/node-pc-01/pause", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ paused: true }),
  });
  assert.equal(pauseRes.status, 200);

  const pausedMcp = await app.request("http://localhost/mcp/node-pc-01", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${devJson.token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
  });
  assert.equal(pausedMcp.status, 423);

  // Admin stats via X-Admin-Key works
  const statsRes = await app.request("http://localhost/api/admin/stats", {
    headers: { "X-Admin-Key": "prod-admin-key" },
  });
  assert.equal(statsRes.status, 200);
  const statsJson = await statsRes.json();
  assert.equal(statsJson.stats.total_devices, 1);

  // Phase 03: write_file without content or content_base64 fails cleanly with 400 / MCP isError
  const badWriteTool = await app.request("http://localhost/api/users/tools", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ deviceId: "node-pc-01", tool: "write_file", args: { path: "a.txt" } }),
  });
  assert.equal(badWriteTool.status, 400);

  // Phase 03: /api/users/files rejects > 10 MB total batch with 413
  const bigChunk = "A".repeat(5_000_000);
  const oversizedBatch = await app.request("http://localhost/api/users/files", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      deviceId: "node-pc-01",
      files: [
        { name: "f1.bin", data: bigChunk },
        { name: "f2.bin", data: bigChunk },
        { name: "f3.bin", data: bigChunk },
      ],
    }),
  });
  assert.equal(oversizedBatch.status, 413);

  authDb.close();
});
