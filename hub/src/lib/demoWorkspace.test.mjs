import test from "node:test";
import assert from "node:assert/strict";

const memoryStorage = () => {
  const store = new Map();
  return {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
  };
};

globalThis.sessionStorage = memoryStorage();

const { demoWorkspace } = await import("./demoWorkspace.js");

test("Phase 04 BUG-18: setup ownership, structured tools, pause status, regex, stats", async () => {
  globalThis.sessionStorage.clear();

  // Password > 128 rejected
  const longPw = await demoWorkspace.completeInitialSetup({
    email: "admin@test.local",
    password: "a".repeat(129),
  });
  assert.equal(longPw.ok, false);

  // Initial setup claims pc-build-02 ownership cleanly
  const setup = await demoWorkspace.completeInitialSetup({
    email: "admin@test.local",
    password: "AdminPassword#2026",
  });
  assert.equal(setup.ok, true);
  assert.equal(setup.user.role, "admin");

  const adminDevs = await demoWorkspace.userListDevices();
  assert.equal(adminDevs.ok, true);
  assert.ok(adminDevs.devices.some((d) => d.id === "pc-build-02"));

  // Pausing and resuming offline pc-build-02 preserves offline status
  const paused = await demoWorkspace.userTogglePause("pc-build-02", true);
  assert.equal(paused.ok, true);
  assert.equal(paused.device.status, "paused");

  const resumed = await demoWorkspace.userTogglePause("pc-build-02", false);
  assert.equal(resumed.ok, true);
  assert.equal(resumed.device.status, "offline");

  // Device ID regex enforced
  const badId = await demoWorkspace.userRegisterDevice({ id: "bad device id!", name: "Bad" });
  assert.equal(badId.ok, false);

  // Offline get_system_info returns cached structured payload
  const cachedInfo = await demoWorkspace.userInvokeTool({
    deviceId: "pc-build-02",
    tool: "get_system_info",
    args: {},
  });
  assert.equal(cachedInfo.ok, true);
  assert.equal(cachedInfo.data.cached, true);
  assert.equal(cachedInfo.data.device_id, "pc-build-02");

  // Login as demo user with online pc-office-01 and verify structured list_directory & write_file validation
  const userLogin = await demoWorkspace.loginUser({
    email: "user@axondesk.local",
    password: "UserDemo#2026",
  });
  assert.equal(userLogin.ok, true);

  const dirRes = await demoWorkspace.userInvokeTool({
    deviceId: "pc-office-01",
    tool: "list_directory",
    args: { path: "C:/Projects" },
  });
  assert.equal(dirRes.ok, true);
  assert.equal(dirRes.data.path, "C:/Projects");
  assert.ok(Array.isArray(dirRes.data.entries));

  const badWrite = await demoWorkspace.userInvokeTool({
    deviceId: "pc-office-01",
    tool: "write_file",
    args: { path: "C:/Projects/test.txt" },
  });
  assert.equal(badWrite.ok, false);

  // Pausing pc-office-01 excludes it from active_agents stats
  await demoWorkspace.userTogglePause("pc-office-01", true);
  await demoWorkspace.loginAdmin({ email: "admin@test.local", password: "AdminPassword#2026" });
  const stats = await demoWorkspace.adminGetStats();
  assert.equal(stats.ok, true);
  assert.equal(stats.stats.active_agents, 0);
});

test("Phase 04 BUG-19: admin user create, role toggle, delete, and self/last-admin guards", async () => {
  globalThis.sessionStorage.clear();
  const setup = await demoWorkspace.completeInitialSetup({
    email: "root@test.local",
    password: "RootPassword#2026",
  });
  assert.equal(setup.ok, true);
  const adminId = setup.user.id;

  // Self-delete blocked
  const selfDel = await demoWorkspace.adminDeleteUser(adminId);
  assert.equal(selfDel.ok, false);

  // Self-demote blocked
  const selfDemote = await demoWorkspace.adminUpdateUser(adminId, { role: "user" });
  assert.equal(selfDemote.ok, false);

  // Create second user
  const created = await demoWorkspace.adminCreateUser({
    name: "Second Operator",
    email: "op2@test.local",
    password: "OperatorPassword#2026",
    role: "user",
    max_devices: 10,
  });
  assert.equal(created.ok, true);
  assert.equal(created.user.role, "user");
  assert.equal(created.user.max_devices, 10);

  // Promote to admin, then demote back to user
  const promoted = await demoWorkspace.adminUpdateUser(created.user.id, { role: "admin" });
  assert.equal(promoted.ok, true);
  assert.equal(promoted.user.role, "admin");

  const demoted = await demoWorkspace.adminUpdateUser(created.user.id, { role: "user" });
  assert.equal(demoted.ok, true);
  assert.equal(demoted.user.role, "user");

  // Delete created user
  const deleted = await demoWorkspace.adminDeleteUser(created.user.id);
  assert.equal(deleted.ok, true);

  const listAfter = await demoWorkspace.adminListUsers();
  assert.equal(listAfter.users.some((u) => u.id === created.user.id), false);
});

test("Multi-device nickname CRUD and Unified MCP Hub URL in demoWorkspace", async () => {
  globalThis.sessionStorage.clear();
  await demoWorkspace.completeInitialSetup({
    email: "admin@test.local",
    password: "AdminPassword#2026",
  });
  await demoWorkspace.loginUser({
    email: "user@axondesk.local",
    password: "UserDemo#2026",
  });

  // Hub URL + rotate
  const hub1 = await demoWorkspace.userGetMcpHub();
  assert.equal(hub1.ok, true);
  assert.ok(hub1.mcp_url.includes("/mcp/hub?token="));
  const hub2 = await demoWorkspace.userRotateMcpHub();
  assert.equal(hub2.ok, true);
  assert.notEqual(hub2.mcp_token, hub1.mcp_token);

  // Register device with nickname
  const reg = await demoWorkspace.userRegisterDevice({ nickname: "Home-PC" });
  assert.equal(reg.ok, true);
  assert.equal(reg.device.nickname, "Home-PC");
  assert.ok(reg.device_token);

  // Case-insensitive duplicate blocked with exact NicknameConflict error
  const dup = await demoWorkspace.userRegisterDevice({ nickname: "home-pc" });
  assert.equal(dup.ok, false);
  assert.equal(dup.status, 409);
  assert.equal(dup.message, 'NicknameConflict: Device nickname "home-pc" is already in use.');

  // Rename device
  const renamed = await demoWorkspace.userUpdateDevice(reg.device.id, { nickname: "Office-Laptop" });
  assert.equal(renamed.ok, true);
  assert.equal(renamed.device.nickname, "Office-Laptop");
  assert.equal(renamed.message, 'Nickname saved: "Office-Laptop"');

  // Cannot rename to another owned device's nickname
  const conflict = await demoWorkspace.userUpdateDevice(reg.device.id, {
    nickname: "office-workstation",
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 409);
});

