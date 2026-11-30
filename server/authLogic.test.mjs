import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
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

test("Multi-device nickname CRUD, 409 conflict, and Unified /mcp/hub routing", async () => {
  const authDb = createAuthDb({ dbPath: ":memory:", getAdminKey: () => "prod-admin-key" });
  const broker = createAgentBroker(authDb);
  const app = createProductionApp({
    authDb,
    broker,
    getAdminKey: () => "prod-admin-key",
    getAllowedOrigins: () => "",
  });

  // Setup admin and register a standard user
  await app.request("http://localhost/api/auth/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "admin@hub.local", password: "RootPass#2026" }),
  });
  const regRes = await app.request("http://localhost/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ name: "Multi User", email: "multi@hub.local", password: "UserPass#2026" }),
  });
  assert.equal(regRes.status, 201);
  const { token: userToken } = await regRes.json();

  // 1. Register first device with nickname
  const dev1Res = await app.request("http://localhost/api/users/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ id: "dev-home-01", nickname: "Home-PC" }),
  });
  assert.equal(dev1Res.status, 201);
  const dev1Json = await dev1Res.json();
  assert.equal(dev1Json.device.nickname, "Home-PC");
  assert.ok(dev1Json.device_token.startsWith("axd_"));
  assert.equal(dev1Json.device_token, dev1Json.token);

  // 2. Duplicate nickname (case-insensitive) -> 409 NicknameConflict
  const dupRes = await app.request("http://localhost/api/users/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ id: "dev-dup-01", nickname: "  home-pc  " }),
  });
  assert.equal(dupRes.status, 409);
  const dupJson = await dupRes.json();
  assert.equal(dupJson.message, 'NicknameConflict: Device nickname "home-pc" is already in use.');

  // 3. Register second device with unique nickname
  const dev2Res = await app.request("http://localhost/api/users/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ id: "dev-office-02", nickname: "Office-Laptop" }),
  });
  assert.equal(dev2Res.status, 201);

  // 4. PATCH /api/users/devices/:id rejects case-insensitive conflict with another device
  const patchConflict = await app.request("http://localhost/api/users/devices/dev-office-02", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ nickname: "HOME-PC" }),
  });
  assert.equal(patchConflict.status, 409);
  const patchConflictJson = await patchConflict.json();
  assert.equal(
    patchConflictJson.message,
    'NicknameConflict: Device nickname "HOME-PC" is already in use.'
  );

  // 5. PATCH /api/users/devices/:id renames device cleanly
  const patchOk = await app.request("http://localhost/api/users/devices/dev-home-01", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ nickname: "Studio-PC" }),
  });
  assert.equal(patchOk.status, 200);
  const patchOkJson = await patchOk.json();
  assert.equal(patchOkJson.device.nickname, "Studio-PC");
  assert.equal(patchOkJson.message, 'Nickname saved: "Studio-PC"');

  // 6. GET /api/users/mcp-hub returns personal Unified MCP URL
  const hubRes = await app.request("http://localhost/api/users/mcp-hub", {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(hubRes.status, 200);
  const hubJson = await hubRes.json();
  assert.ok(hubJson.mcp_token.startsWith("axm_"));
  assert.ok(hubJson.mcp_url.includes(`/mcp/hub?token=${hubJson.mcp_token}`));

  // 7. POST /mcp/hub without token -> 401
  const unauthHub = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
  });
  assert.equal(unauthHub.status, 401);

  // 8. POST /mcp/hub?token=... initialize injects live nicknames in instructions
  const hubInit = await app.request(
    `http://localhost/mcp/hub?token=${encodeURIComponent(hubJson.mcp_token)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    }
  ).then((r) => r.json());
  assert.ok(hubInit.result.instructions.includes("Studio-PC"));
  assert.ok(hubInit.result.instructions.includes("Office-Laptop"));

  // 9. tools/list returns list_devices + 6 tools with optional `device` argument
  const hubTools = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hubJson.mcp_token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  }).then((r) => r.json());
  assert.equal(hubTools.result.tools.length, 7);
  assert.equal(hubTools.result.tools[0].name, "list_devices");
  for (const t of hubTools.result.tools.slice(1)) {
    assert.ok(t.inputSchema.properties.device);
  }

  // 10. tools/call list_devices returns live devices with nicknames
  const listCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hubJson.mcp_token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "list_devices", arguments: {} },
    }),
  }).then((r) => r.json());
  assert.equal(listCall.result.isError, false);
  const parsedList = JSON.parse(listCall.result.content[0].text);
  assert.equal(parsedList.devices.length, 2);
  assert.ok(parsedList.devices.some((d) => d.nickname === "Studio-PC"));

  // 11. Simulate Studio-PC online in broker and call get_system_info by space/hyphen normalized nickname ("studio pc")
  authDb.markDeviceAuthenticated("dev-home-01", { osInfo: "Windows 11 Pro" });
  const origHasLive = broker.hasLiveSocket;
  const origDispatch = broker.dispatchToAgent;
  broker.hasLiveSocket = (devId) => devId === "dev-home-01";
  broker.dispatchToAgent = async (devId, _reqId, payload) => ({
    ok: true,
    result: {
      device_id: devId,
      tool: payload.tool,
      os_info: "Windows 11 Pro",
      cpu_percent: 12.5,
      ram_percent: 38.0,
    },
    message: "ok",
  });

  const infoCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hubJson.mcp_token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_system_info", arguments: { device: "studio pc" } },
    }),
  }).then((r) => r.json());
  assert.equal(infoCall.result.isError, false);
  const parsedInfo = JSON.parse(infoCall.result.content[0].text);
  assert.equal(parsedInfo.device, "Studio-PC");
  assert.equal(parsedInfo.device_id, "dev-home-01");

  // 11b. Omitting `device` auto-selects Studio-PC when it is the single online device
  const autoCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hubJson.mcp_token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 40,
      method: "tools/call",
      params: { name: "get_system_info", arguments: {} },
    }),
  }).then((r) => r.json());
  assert.equal(autoCall.result.isError, false);
  const parsedAuto = JSON.parse(autoCall.result.content[0].text);
  assert.equal(parsedAuto.device, "Studio-PC");

  broker.hasLiveSocket = origHasLive;
  broker.dispatchToAgent = origDispatch;

  // 12. Unknown nickname returns exact DeviceNotFound error
  const missingCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hubJson.mcp_token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "execute_command", arguments: { device: "Ghost-PC", command: "whoami" } },
    }),
  }).then((r) => r.json());
  assert.equal(missingCall.result.isError, true);
  assert.ok(missingCall.result.content[0].text.includes('DeviceNotFound: No device matched \\"Ghost-PC\\"') || missingCall.result.content[0].text.includes('DeviceNotFound: No device matched "Ghost-PC"'));

  // 13. Offline device returns DeviceUnavailable error on execute_command
  const offlineCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hubJson.mcp_token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "execute_command", arguments: { device: "Office-Laptop", command: "whoami" } },
    }),
  }).then((r) => r.json());
  assert.equal(offlineCall.result.isError, true);
  const offlineParsed = JSON.parse(offlineCall.result.content[0].text);
  assert.equal(offlineParsed.message, 'DeviceUnavailable: "Office-Laptop" is currently offline.');

  // 14. Rotating hub token immediately invalidates the old token
  const rotRes = await app.request("http://localhost/api/users/mcp-hub/rotate", {
    method: "POST",
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(rotRes.status, 200);
  const rotJson = await rotRes.json();
  assert.notEqual(rotJson.mcp_token, hubJson.mcp_token);

  const staleAttempt = await app.request(
    `http://localhost/mcp/hub?token=${encodeURIComponent(hubJson.mcp_token)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "initialize" }),
    }
  );
  assert.equal(staleAttempt.status, 401);

  const freshAttempt = await app.request(
    `http://localhost/mcp/hub?token=${encodeURIComponent(rotJson.mcp_token)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 8, method: "initialize" }),
    }
  );
  assert.equal(freshAttempt.status, 200);

  // 15. Per-device /mcp/:deviceId still works intact
  const perDeviceMcp = await app.request("http://localhost/mcp/dev-home-01", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${dev1Json.device_token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list" }),
  });
  assert.equal(perDeviceMcp.status, 200);

  // 16. User logs include device_nickname
  const logsRes = await app.request("http://localhost/api/users/logs", {
    headers: { Authorization: `Bearer ${userToken}` },
  }).then((r) => r.json());
  assert.ok(logsRes.logs.some((l) => l.device_nickname === "Studio-PC"));

  authDb.close();
});

test("Universal Multi-Auth MCP Clients (No Auth, Bearer, API Key, Query Token, OAuth 2.0 PKCE + DCR + Discovery)", async () => {
  const authDb = createAuthDb({ dbPath: ":memory:" });
  const broker = createAgentBroker(authDb);
  const app = createProductionApp({ authDb, broker });

  // Setup admin & register regular user + one device
  const setupRes = await app.request("http://localhost/api/auth/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "admin@example.com", password: "AdminPass#2026" }),
  });
  assert.equal(setupRes.status, 201);

  const regRes = await app.request("http://localhost/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({
      name: "OAuth Tester",
      email: "oauthuser@example.com",
      password: "UserPass#2026",
    }),
  });
  assert.equal(regRes.status, 201);
  const { token: userToken } = await regRes.json();

  await app.request("http://localhost/api/users/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ id: "dev-lab-01", nickname: "Lab-Box" }),
  });

  // 1. RFC 9728 & RFC 8414 Discovery Endpoints
  const prmRes = await app.request("http://localhost/.well-known/oauth-protected-resource");
  assert.equal(prmRes.status, 200);
  const prm = await prmRes.json();
  assert.equal(prm.resource, "http://localhost/mcp/hub");
  assert.deepEqual(prm.authorization_servers, ["http://localhost"]);

  const asRes = await app.request("http://localhost/.well-known/oauth-authorization-server");
  assert.equal(asRes.status, 200);
  const asMeta = await asRes.json();
  assert.equal(asMeta.authorization_endpoint, "http://localhost/api/oauth/authorize");
  assert.equal(asMeta.token_endpoint, "http://localhost/api/oauth/token");
  assert.equal(asMeta.registration_endpoint, "http://localhost/api/oauth/register");
  assert.ok(asMeta.code_challenge_methods_supported.includes("S256"));

  // 2. Unauthenticated /mcp/hub returns 401 with RFC 9728 WWW-Authenticate header
  const unauthRes = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
  });
  assert.equal(unauthRes.status, 401);
  const wwwAuth = unauthRes.headers.get("www-authenticate") || "";
  assert.ok(wwwAuth.includes('resource_metadata="http://localhost/.well-known/oauth-protected-resource"'));

  const listDevicesRpc = JSON.stringify({
    jsonrpc: "2.0",
    id: 10,
    method: "tools/call",
    params: { name: "list_devices", arguments: {} },
  });

  // 3. Mode 1: No-Auth isolated secret path (/mcp/c/:clientId/:secretSlug)
  const noAuthCreate = await app.request("http://localhost/api/users/mcp-clients", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ name: "ChatGPT NoAuth", auth_mode: "no_auth" }),
  });
  assert.equal(noAuthCreate.status, 201);
  const noAuthJson = await noAuthCreate.json();
  assert.equal(noAuthJson.client.auth_mode, "no_auth");
  assert.equal(noAuthJson.client.auth_type, "none");
  assert.ok(noAuthJson.endpointUrl.includes(`/mcp/c/${noAuthJson.client.id}/${noAuthJson.rawSecret}`));

  // Zero Authorization header required!
  const noAuthCall = await app.request(noAuthJson.endpointUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: listDevicesRpc,
  });
  assert.equal(noAuthCall.status, 200);
  const noAuthCallJson = await noAuthCall.json();
  assert.ok(noAuthCallJson.result.content[0].text.includes("Lab-Box"));

  // Rotate No-Auth secret invalidates old URL immediately
  const noAuthRotate = await app.request(
    `http://localhost/api/users/mcp-clients/${noAuthJson.client.id}/rotate`,
    { method: "POST", headers: { Authorization: `Bearer ${userToken}` } }
  );
  assert.equal(noAuthRotate.status, 200);
  const noAuthRotated = await noAuthRotate.json();
  assert.notEqual(noAuthRotated.rawSecret, noAuthJson.rawSecret);

  const staleNoAuth = await app.request(noAuthJson.endpointUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: listDevicesRpc,
  });
  assert.equal(staleNoAuth.status, 401);

  const freshNoAuth = await app.request(noAuthRotated.endpointUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: listDevicesRpc,
  });
  assert.equal(freshNoAuth.status, 200);

  // Revoke & Re-enable No-Auth client
  const revokeRes = await app.request(
    `http://localhost/api/users/mcp-clients/${noAuthJson.client.id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ status: "revoked" }),
    }
  );
  assert.equal(revokeRes.status, 200);
  const revokedCall = await app.request(noAuthRotated.endpointUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: listDevicesRpc,
  });
  assert.equal(revokedCall.status, 401);

  await app.request(`http://localhost/api/users/mcp-clients/${noAuthJson.client.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ status: "active" }),
  });
  const reenabledCall = await app.request(noAuthRotated.endpointUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: listDevicesRpc,
  });
  assert.equal(reenabledCall.status, 200);

  // 4. Mode 2: Bearer client
  const bearerCreate = await app.request("http://localhost/api/users/mcp-clients", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ name: "Claude Bearer", auth_mode: "auth", auth_type: "bearer" }),
  }).then((r) => r.json());
  const bearerCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${bearerCreate.rawSecret}`,
    },
    body: listDevicesRpc,
  });
  assert.equal(bearerCall.status, 200);

  // 5. Mode 3: API Key (X-API-Key header)
  const apiKeyCreate = await app.request("http://localhost/api/users/mcp-clients", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ name: "Cursor API Key", auth_mode: "auth", auth_type: "api_key" }),
  }).then((r) => r.json());
  const apiKeyCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKeyCreate.rawSecret,
    },
    body: listDevicesRpc,
  });
  assert.equal(apiKeyCall.status, 200);

  // 6. Mode 4: Query Token (?token=)
  const queryCreate = await app.request("http://localhost/api/users/mcp-clients", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ name: "Script Query", auth_mode: "auth", auth_type: "query_token" }),
  }).then((r) => r.json());
  assert.ok(queryCreate.endpointUrl.includes(`?token=${queryCreate.rawSecret}`));
  const queryCall = await app.request(queryCreate.endpointUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: listDevicesRpc,
  });
  assert.equal(queryCall.status, 200);

  // 7. Mode 5: OAuth 2.0 (RFC 7591 DCR + Authorization Code PKCE S256 + Refresh Rotation + Client Credentials)
  const dcrRes = await app.request("http://localhost/api/oauth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" }, // No CSRF header — server-to-server DCR
    body: JSON.stringify({
      client_name: "ChatGPT OAuth Connector",
      redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
    }),
  });
  assert.equal(dcrRes.status, 201);
  const dcr = await dcrRes.json();
  assert.ok(dcr.client_id.startsWith("axc_"));
  assert.ok(dcr.client_secret.startsWith("axs_"));

  const codeVerifier = "pkce_verifier_secret_value_1234567890_abcdefghijklmnopqrstuvwxyz";
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  const redirectUri = "https://chatgpt.com/connector_platform_oauth_redirect";

  // 7a. Unauthenticated authorize redirects to /users/login?next=...
  const unauthAuthz = await app.request(
    `http://localhost/api/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcr.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=xyz123&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256`
  );
  assert.equal(unauthAuthz.status, 302);
  const loginLoc = unauthAuthz.headers.get("location") || "";
  assert.ok(loginLoc.startsWith("http://localhost/users/login?next="));

  // 7b. Authenticated GET authorize renders consent HTML with CSRF token + cookie
  const consentRes = await app.request(
    `http://localhost/api/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcr.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=xyz123&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256`,
    { headers: { Authorization: `Bearer ${userToken}` } }
  );
  assert.equal(consentRes.status, 200);
  const consentHtml = await consentRes.text();
  assert.ok(consentHtml.includes("ChatGPT OAuth Connector"));
  const csrfMatch = consentHtml.match(/name="csrf_token"\s+value="([^"]+)"/);
  assert.ok(csrfMatch && csrfMatch[1].length === 64);
  const csrfToken = csrfMatch[1];
  const csrfCookieHeader = (consentRes.headers.get("set-cookie") || "").split(";")[0];
  assert.ok(csrfCookieHeader.startsWith("axondesk_oauth_csrf="));

  // 7c. Authenticated POST authorize approves and redirects with ?code=&state=
  const approveForm = new URLSearchParams({
    action: "approve",
    csrf_token: csrfToken,
    client_id: dcr.client_id,
    redirect_uri: redirectUri,
    state: "xyz123",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  const approveRes = await app.request("http://localhost/api/oauth/authorize", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Bearer ${userToken}`,
      Cookie: csrfCookieHeader,
    },
    body: approveForm.toString(),
  });
  assert.equal(approveRes.status, 302);
  const callbackUrl = new URL(approveRes.headers.get("location") || "");
  assert.equal(callbackUrl.searchParams.get("state"), "xyz123");
  const authCode = callbackUrl.searchParams.get("code") || "";
  assert.ok(authCode.startsWith("axcode_"));

  // 7d. Exchange authorization_code with valid PKCE verifier (no CSRF header — server-to-server)
  const tokenForm = new URLSearchParams({
    grant_type: "authorization_code",
    code: authCode,
    redirect_uri: redirectUri,
    client_id: dcr.client_id,
    client_secret: dcr.client_secret,
    code_verifier: codeVerifier,
  });
  const tokenRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenForm.toString(),
  });
  assert.equal(tokenRes.status, 200);
  const tokJson = await tokenRes.json();
  assert.ok(tokJson.access_token.startsWith("axat_"));
  assert.ok(tokJson.refresh_token.startsWith("axrt_"));
  assert.equal(tokJson.token_type, "Bearer");

  // Single-use code replay rejected
  const replayRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenForm.toString(),
  });
  assert.equal(replayRes.status, 400);

  // Use OAuth access_token against /mcp/hub
  const oauthMcpCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${tokJson.access_token}`,
    },
    body: listDevicesRpc,
  });
  assert.equal(oauthMcpCall.status, 200);
  const oauthMcpJson = await oauthMcpCall.json();
  assert.ok(oauthMcpJson.result.content[0].text.includes("Lab-Box"));

  // 7e. Refresh token rotation
  const refreshRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokJson.refresh_token,
      client_id: dcr.client_id,
      client_secret: dcr.client_secret,
    }).toString(),
  });
  assert.equal(refreshRes.status, 200);
  const refreshed = await refreshRes.json();
  assert.notEqual(refreshed.refresh_token, tokJson.refresh_token);

  // Old refresh token is now rejected
  const staleRefreshRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokJson.refresh_token,
      client_id: dcr.client_id,
      client_secret: dcr.client_secret,
    }).toString(),
  });
  assert.equal(staleRefreshRes.status, 400);

  // 7f. client_credentials grant using HTTP Basic auth
  const basicAuth = Buffer.from(`${dcr.client_id}:${dcr.client_secret}`).toString("base64");
  const ccRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
  });
  assert.equal(ccRes.status, 200);
  const ccJson = await ccRes.json();
  assert.ok(ccJson.access_token.startsWith("axat_"));

  const ccMcpCall = await app.request("http://localhost/mcp/hub", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ccJson.access_token}`,
    },
    body: listDevicesRpc,
  });
  assert.equal(ccMcpCall.status, 200);

  // 8. List & Delete MCP clients
  const listClientsRes = await app.request("http://localhost/api/users/mcp-clients", {
    headers: { Authorization: `Bearer ${userToken}` },
  }).then((r) => r.json());
  assert.equal(listClientsRes.clients.length, 5);

  const delRes = await app.request(
    `http://localhost/api/users/mcp-clients/${noAuthJson.client.id}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${userToken}` } }
  );
  assert.equal(delRes.status, 200);

  const afterDelCall = await app.request(noAuthRotated.endpointUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: listDevicesRpc,
  });
  assert.equal(afterDelCall.status, 401);

  authDb.close();
});

test("Phase 02 Security: OAuth redirect_uri binding, refresh_token secret, DCR limits, consent CSRF, and /.well-known/* 404", async () => {
  const authDb = createAuthDb({ dbPath: ":memory:" });
  const broker = createAgentBroker(authDb);
  const app = createProductionApp({ authDb, broker });

  await app.request("http://localhost/api/auth/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({ email: "secadmin@example.com", password: "AdminPass#2026" }),
  });

  const regRes = await app.request("http://localhost/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
    body: JSON.stringify({
      name: "Sec User",
      email: "secuser@example.com",
      password: "UserPass#2026",
    }),
  });
  const { token: userToken } = await regRes.json();

  // 1. AUDIT-16: Unmatched /.well-known/* returns 404 JSON (not 200 HTML)
  const wkUnknown = await app.request("http://localhost/.well-known/openid-configuration");
  assert.equal(wkUnknown.status, 404);
  const wkJson = await wkUnknown.json();
  assert.equal(wkJson.ok, false);

  // 2. Register confidential OAuth client via DCR
  const redirectUri = "https://claude.ai/api/mcp/auth_callback";
  const dcrRes = await app.request("http://localhost/api/oauth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
    body: JSON.stringify({
      client_name: "Confidential Connector",
      redirect_uris: [redirectUri],
    }),
  });
  assert.equal(dcrRes.status, 201);
  const dcr = await dcrRes.json();

  const verifier = "phase02_pkce_verifier_secret_value_1234567890_abcdefghijklmnop";
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

  // 3. AUDIT-06: Reject unsupported code_challenge_method on GET /authorize
  const badMethod = await app.request(
    `http://localhost/api/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcr.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=MD5`,
    { headers: { Authorization: `Bearer ${userToken}` } }
  );
  assert.equal(badMethod.status, 400);

  // 4. AUDIT-09: POST /authorize without CSRF token/cookie is rejected with 403
  const noCsrfPost = await app.request("http://localhost/api/oauth/authorize", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Bearer ${userToken}`,
    },
    body: new URLSearchParams({
      action: "approve",
      client_id: dcr.client_id,
      redirect_uri: redirectUri,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString(),
  });
  assert.equal(noCsrfPost.status, 403);

  // 4b. AUDIT-09: Cookie-authenticated browser form POST blocks cross-origin Origin (403)
  // and succeeds with valid double-submit CSRF cookie+field
  const cookieGet = await app.request(
    `http://localhost/api/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcr.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`,
    { headers: { Cookie: `axondesk_session=${encodeURIComponent(userToken)}` } }
  );
  assert.equal(cookieGet.status, 200);
  const cookieHtml = await cookieGet.text();
  const cookieCsrfTok = cookieHtml.match(/name="csrf_token"\s+value="([^"]+)"/)?.[1] || "";
  const cookieCsrfPair = (cookieGet.headers.get("set-cookie") || "").split(";")[0];
  assert.ok(cookieCsrfTok.length >= 32);

  const evilOriginPost = await app.request("http://localhost/api/oauth/authorize", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: "https://evil.example",
      Cookie: `axondesk_session=${encodeURIComponent(userToken)}; ${cookieCsrfPair}`,
    },
    body: new URLSearchParams({
      action: "approve",
      csrf_token: cookieCsrfTok,
      client_id: dcr.client_id,
      redirect_uri: redirectUri,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString(),
  });
  assert.equal(evilOriginPost.status, 403);

  const validCookiePost = await app.request("http://localhost/api/oauth/authorize", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: `axondesk_session=${encodeURIComponent(userToken)}; ${cookieCsrfPair}`,
    },
    body: new URLSearchParams({
      action: "approve",
      csrf_token: cookieCsrfTok,
      client_id: dcr.client_id,
      redirect_uri: redirectUri,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString(),
  });
  assert.equal(validCookiePost.status, 302);
  assert.ok((validCookiePost.headers.get("location") || "").includes("code="));

  // Helper to obtain a valid auth code via GET consent + POST approve
  async function obtainAuthCode(clientId, uri, ch) {
    const g = await app.request(
      `http://localhost/api/oauth/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(uri)}&code_challenge=${encodeURIComponent(ch)}&code_challenge_method=S256`,
      { headers: { Authorization: `Bearer ${userToken}` } }
    );
    assert.equal(g.status, 200);
    const html = await g.text();
    const token = html.match(/name="csrf_token"\s+value="([^"]+)"/)?.[1] || "";
    const cookie = (g.headers.get("set-cookie") || "").split(";")[0];
    const p = await app.request("http://localhost/api/oauth/authorize", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Bearer ${userToken}`,
        Cookie: cookie,
      },
      body: new URLSearchParams({
        action: "approve",
        csrf_token: token,
        client_id: clientId,
        redirect_uri: uri,
        code_challenge: ch,
        code_challenge_method: "S256",
      }).toString(),
    });
    assert.equal(p.status, 302);
    return new URL(p.headers.get("location") || "").searchParams.get("code") || "";
  }

  // 5. AUDIT-04: Omitting redirect_uri on authorization_code exchange must fail with 400
  const code1 = await obtainAuthCode(dcr.client_id, redirectUri, challenge);
  const omitRedirectRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: code1,
      client_id: dcr.client_id,
      client_secret: dcr.client_secret,
      code_verifier: verifier,
    }).toString(),
  });
  assert.equal(omitRedirectRes.status, 400);

  // 6. AUDIT-05: Confidential client refresh_token MUST reject omitted client_secret with 401
  const code2 = await obtainAuthCode(dcr.client_id, redirectUri, challenge);
  const validTokRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: code2,
      redirect_uri: redirectUri,
      client_id: dcr.client_id,
      client_secret: dcr.client_secret,
      code_verifier: verifier,
    }).toString(),
  });
  assert.equal(validTokRes.status, 200);
  const validTok = await validTokRes.json();

  const omitSecretRefresh = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: validTok.refresh_token,
      client_id: dcr.client_id,
    }).toString(),
  });
  assert.equal(omitSecretRefresh.status, 401);

  // 7. Public PKCE-only DCR client (token_endpoint_auth_method=none) works with PKCE + refresh without secret
  const pubDcrRes = await app.request("http://localhost/api/oauth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.11" },
    body: JSON.stringify({
      client_name: "Public PKCE Client",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
    }),
  });
  assert.equal(pubDcrRes.status, 201);
  const pubDcr = await pubDcrRes.json();
  assert.equal(pubDcr.client_secret, undefined);

  const pubCode = await obtainAuthCode(pubDcr.client_id, redirectUri, challenge);
  const pubTokRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: pubCode,
      redirect_uri: redirectUri,
      client_id: pubDcr.client_id,
      code_verifier: verifier,
    }).toString(),
  });
  assert.equal(pubTokRes.status, 200);
  const pubTok = await pubTokRes.json();

  const pubRefreshRes = await app.request("http://localhost/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: pubTok.refresh_token,
      client_id: pubDcr.client_id,
    }).toString(),
  });
  assert.equal(pubRefreshRes.status, 200);

  // 8. AUDIT-06: Anonymous DCR per-IP rate limit blocks on 21st request with 429
  let hitRateLimit = false;
  for (let i = 0; i < 21; i++) {
    const r = await app.request("http://localhost/api/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "198.51.100.55" },
      body: JSON.stringify({
        client_name: `Flood Client ${i}`,
        redirect_uris: [redirectUri],
      }),
    });
    if (r.status === 429) {
      hitRateLimit = true;
      break;
    }
  }
  assert.equal(hitRateLimit, true);

  authDb.close();
});

function encodeMaskedClientTextFrame(text) {
  const payload = Buffer.from(text, "utf8");
  const mask = crypto.randomBytes(4);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = 0x80 | len;
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i & 3];
  return Buffer.concat([header, mask, masked]);
}

function decodeServerWsFrames(buf) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const opcode = buf[offset] & 0x0f;
    let len = buf[offset + 1] & 0x7f;
    let headerLen = 2;
    if (len === 126) {
      if (offset + 4 > buf.length) break;
      len = buf.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (len === 127) {
      if (offset + 10 > buf.length) break;
      len = Number(buf.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }
    if (offset + headerLen + len > buf.length) break;
    const payload = buf.subarray(offset + headerLen, offset + headerLen + len);
    frames.push({ opcode, payload });
    offset += headerLen + len;
  }
  return { frames, remaining: buf.subarray(offset) };
}

function openRawWs(port, pathWithQuery) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ port, host: "127.0.0.1" }, () => {
      const key = crypto.randomBytes(16).toString("base64");
      socket.write(
        [
          `GET ${pathWithQuery} HTTP/1.1`,
          `Host: 127.0.0.1:${port}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${key}`,
          "Sec-WebSocket-Version: 13",
          "",
          "",
        ].join("\r\n")
      );
    });

    let upgraded = false;
    let rawBuf = Buffer.alloc(0);
    const messages = [];
    const waiters = [];
    let closeInfo = null;

    const pushFrame = (f) => {
      if (f.opcode === 0x1) {
        const parsed = JSON.parse(f.payload.toString("utf8"));
        messages.push(parsed);
        while (waiters.length > 0) waiters.shift()();
      } else if (f.opcode === 0x8) {
        closeInfo = {
          code: f.payload.length >= 2 ? f.payload.readUInt16BE(0) : 1005,
          reason: f.payload.length > 2 ? f.payload.subarray(2).toString("utf8") : "",
        };
        while (waiters.length > 0) waiters.shift()();
      }
    };

    socket.on("data", (chunk) => {
      rawBuf = Buffer.concat([rawBuf, chunk]);
      if (!upgraded) {
        const idx = rawBuf.indexOf("\r\n\r\n");
        if (idx === -1) return;
        const head = rawBuf.subarray(0, idx).toString("utf8");
        rawBuf = rawBuf.subarray(idx + 4);
        if (!head.startsWith("HTTP/1.1 101")) {
          socket.destroy();
          reject(new Error(`Upgrade failed: ${head.split("\r\n")[0]}`));
          return;
        }
        upgraded = true;
        const decoded = decodeServerWsFrames(rawBuf);
        rawBuf = decoded.remaining;
        for (const f of decoded.frames) pushFrame(f);
        resolve({
          socket,
          messages,
          getCloseInfo: () => closeInfo,
          sendJson: (obj) => socket.write(encodeMaskedClientTextFrame(JSON.stringify(obj))),
          waitForMessage: async (pred, timeoutMs = 2000) => {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
              const found = messages.find(pred);
              if (found) return found;
              await new Promise((r) => {
                const t = setTimeout(r, 50);
                waiters.push(() => {
                  clearTimeout(t);
                  r();
                });
              });
            }
            throw new Error("Timed out waiting for WS message");
          },
          waitForClose: async (timeoutMs = 2000) => {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
              if (closeInfo || socket.destroyed) return closeInfo;
              await new Promise((r) => {
                const t = setTimeout(r, 50);
                waiters.push(() => {
                  clearTimeout(t);
                  r();
                });
              });
            }
            throw new Error("Timed out waiting for WS close");
          },
        });
        return;
      }

      const decoded = decodeServerWsFrames(rawBuf);
      rawBuf = decoded.remaining;
      for (const f of decoded.frames) pushFrame(f);
    });
    socket.on("close", () => {
      while (waiters.length > 0) waiters.shift()();
    });
    socket.on("error", (err) => {
      if (!upgraded) reject(err);
    });
  });
}

test("Phase 03 Parity & WS Hardening: Admin Resume, Local Pause, DB Cascades, Fail-Fast Disconnect, Pre-Auth auth_ok & Payload Cap", async () => {
  const authDb = createAuthDb({ dbPath: ":memory:" });
  const broker = createAgentBroker(authDb, { authTimeoutMs: 250 });
  const app = createProductionApp({ authDb, broker });

  const server = http.createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  broker.attachToServer(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  try {
    // Bootstrap admin & register user
    const setupRes = await app.request("http://localhost/api/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
      body: JSON.stringify({ email: "p3admin@example.com", password: "AdminPass#2026" }),
    });
    assert.equal(setupRes.status, 201);
    const { token: adminToken } = await setupRes.json();

    const regRes = await app.request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Requested-With": "AxonDesk" },
      body: JSON.stringify({
        name: "Phase Three User",
        email: "p3user@example.com",
        password: "UserPass#2026",
      }),
    });
    assert.equal(regRes.status, 201);
    const { token: userToken, user: p3User } = await regRes.json();

    const devRes = await app.request("http://localhost/api/users/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ id: "p3-dev-01", nickname: "Workstation-P3" }),
    });
    assert.equal(devRes.status, 201);
    const { device_token: deviceToken } = await devRes.json();

    // 1. AUDIT-15: Pre-auth WS upgrade immediately sends auth_ok with guardrails
    const ws1 = await openRawWs(
      port,
      `/ws/agent?device_id=${encodeURIComponent("p3-dev-01")}&token=${encodeURIComponent(deviceToken)}`
    );
    const authOk = await ws1.waitForMessage((m) => m.type === "auth_ok");
    assert.equal(authOk.device_id, "p3-dev-01");
    assert.equal(authOk.paused, false);
    assert.ok(typeof authOk.guardrails?.max_ram_percent === "number");

    // 2. AUDIT-11: Local tray pause heartbeat preserves status === "paused"
    ws1.sendJson({ type: "heartbeat", paused: true, agent_state: "paused", cpu_percent: 5, ram_percent: 40 });
    await new Promise((r) => setTimeout(r, 80));
    let listDevs = await app
      .request("http://localhost/api/users/devices", {
        headers: { Authorization: `Bearer ${userToken}` },
      })
      .then((r) => r.json());
    assert.equal(listDevs.devices[0].status, "paused");

    // Local tray resume restores status === "online"
    ws1.sendJson({ type: "heartbeat", paused: false, agent_state: "online", cpu_percent: 5, ram_percent: 40 });
    await new Promise((r) => setTimeout(r, 80));
    listDevs = await app
      .request("http://localhost/api/users/devices", {
        headers: { Authorization: `Bearer ${userToken}` },
      })
      .then((r) => r.json());
    assert.equal(listDevs.devices[0].status, "online");

    // 3. AUDIT-07: Admin Resume sends control:resume to live agent and keeps status online
    const resumeRes = await app.request("http://localhost/api/admin/devices/p3-dev-01/kill", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ paused: false }),
    });
    assert.equal(resumeRes.status, 200);
    const resumeJson = await resumeRes.json();
    assert.equal(resumeJson.device.status, "online");
    const resumeFrame = await ws1.waitForMessage(
      (m) => m.type === "control" && m.action === "resume"
    );
    assert.equal(resumeFrame.action, "resume");

    // 4. AUDIT-14: In-flight dispatchToAgent fails fast on socket disconnect (< 1s, not 15s)
    const startTs = Date.now();
    const inflight = broker.dispatchToAgent(
      "p3-dev-01",
      "req-failfast-1",
      { type: "tool_call", request_id: "req-failfast-1", tool: "execute_command", args: { command: "sleep 10" } },
      15_000
    );
    ws1.socket.destroy();
    const failFastRes = await inflight;
    assert.equal(failFastRes.ok, false);
    assert.ok(failFastRes.message.includes("DeviceDisconnected"));
    assert.ok(Date.now() - startTs < 2000);

    // 5. AUDIT-15: Unauthenticated WS socket times out with 4008 & oversized >16MB fragmented message closes with 1009
    const wsIdle = await openRawWs(port, `/ws/agent?device_id=p3-dev-01`);
    const idleClose = await wsIdle.waitForClose(2000);
    assert.equal(idleClose?.code, 4008);
    wsIdle.socket.destroy();

    const wsOversized = await openRawWs(
      port,
      `/ws/agent?device_id=${encodeURIComponent("p3-dev-01")}&token=${encodeURIComponent(deviceToken)}`
    );
    await wsOversized.waitForMessage((m) => m.type === "auth_ok");
    // Send a 64-bit WS frame header declaring 17 MB payload (> 16 MB cap)
    const oversizedHeader = Buffer.alloc(14);
    oversizedHeader[0] = 0x81; // FIN + text
    oversizedHeader[1] = 0x80 | 127; // Masked + 64-bit length
    oversizedHeader.writeBigUInt64BE(BigInt(17 * 1024 * 1024), 2);
    wsOversized.socket.write(oversizedHeader);
    const closeOver = await wsOversized.waitForClose(2000);
    assert.equal(closeOver?.code, 1009);
    wsOversized.socket.destroy();

    // 6. AUDIT-08 & AUDIT-13: Suspending user via /api/auth/users/:id closes live WS & deletes oauth_tokens
    const ws2 = await openRawWs(
      port,
      `/ws/agent?device_id=${encodeURIComponent("p3-dev-01")}&token=${encodeURIComponent(deviceToken)}`
    );
    await ws2.waitForMessage((m) => m.type === "auth_ok");

    // Mint an OAuth access token for p3User via client_credentials
    const oauthClientRes = await app.request("http://localhost/api/users/mcp-clients", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({
        name: "P3 OAuth Client",
        auth_mode: "auth",
        auth_type: "oauth2",
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      }),
    });
    assert.equal(oauthClientRes.status, 201);
    const oauthClientJson = await oauthClientRes.json();
    const ccTokRes = await app.request("http://localhost/api/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: oauthClientJson.client.oauth_client_id,
        client_secret: oauthClientJson.rawSecret,
      }).toString(),
    });
    assert.equal(ccTokRes.status, 200);
    const { access_token: oauthAccessToken } = await ccTokRes.json();

    // Suspend via /api/auth/users/:id (duplicate route must still revoke WS + oauth_tokens)
    const suspendViaAuth = await app.request(
      `http://localhost/api/auth/users/${encodeURIComponent(p3User.id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: "suspended" }),
      }
    );
    assert.equal(suspendViaAuth.status, 200);
    const ws2Close = await ws2.waitForClose(2000);
    assert.equal(ws2Close?.code, 4003);
    ws2.socket.destroy();

    // OAuth token must immediately fail with 401 (deleted from oauth_tokens)
    const revokedOauthCall = await app.request("http://localhost/mcp/hub", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${oauthAccessToken}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    assert.equal(revokedOauthCall.status, 401);

    // 7. AUDIT-12: Deleting user purges command_logs as well as devices/mcp_clients/oauth_tokens/sessions
    authDb.writeLog(p3User.id, "p3-dev-01", "execute_command", "echo hi", "ok", 5, null, "hi", "Workstation-P3");
    assert.ok(authDb.listUserLogs(p3User.id).logs.length >= 1);
    const delUserRes = await app.request(
      `http://localhost/api/admin/users/${encodeURIComponent(p3User.id)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(delUserRes.status, 200);
    assert.equal(authDb.listUserLogs(p3User.id).logs.length, 0);

    // 8. AUDIT-18: Missing owner fallback max_devices is 5 (not 100)
    for (let i = 0; i < 5; i++) {
      const r = authDb.registerUserDevice({ userId: "ghost-user-quota", id: `ghost-dev-${i}`, nickname: `Ghost-${i}` });
      assert.equal(r.ok, true);
    }
    const sixth = authDb.registerUserDevice({ userId: "ghost-user-quota", id: "ghost-dev-5", nickname: "Ghost-5" });
    assert.equal(sixth.ok, false);
    assert.equal(sixth.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => setTimeout(resolve, 30));
    authDb.close();
  }
});



