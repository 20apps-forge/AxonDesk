import test from "node:test";
import assert from "node:assert/strict";
import {
  buildHubMcpInstructions,
  formatAvailableDevices,
  normalizeNicknameKey,
  resolveUserDevice,
  validateDeviceNickname,
} from "./deviceNickname.js";

test("validateDeviceNickname enforces trimming, 2-32 length, and allowed charset", () => {
  assert.deepEqual(validateDeviceNickname("  Home-PC  "), { ok: true, value: "Home-PC" });
  assert.deepEqual(validateDeviceNickname("Office_Laptop 01"), { ok: true, value: "Office_Laptop 01" });
  assert.equal(validateDeviceNickname("A").ok, false);
  assert.equal(validateDeviceNickname("   ").ok, false);
  assert.equal(validateDeviceNickname("a".repeat(33)).ok, false);
  assert.equal(validateDeviceNickname("Bad@Name!").ok, false);
});

test("resolveUserDevice handles auto-select, nickname normalization, ID fallback, and exact errors", () => {
  const singleOnline = [
    { id: "pc-1", nickname: "Home-PC", status: "online", paused: false },
    { id: "pc-2", nickname: "Office-PC", status: "offline", paused: false },
  ];

  // Auto-select single online device when omitted
  assert.equal(resolveUserDevice(singleOnline, undefined).id, "pc-1");
  assert.equal(resolveUserDevice(singleOnline, "   ").id, "pc-1");

  // Case-insensitive & space/hyphen normalized matching
  assert.equal(resolveUserDevice(singleOnline, "home-pc").id, "pc-1");
  assert.equal(resolveUserDevice(singleOnline, "home pc").id, "pc-1");
  assert.equal(resolveUserDevice(singleOnline, "HOME_PC").id, "pc-1");

  // ID fallback
  assert.equal(resolveUserDevice(singleOnline, "pc-1").id, "pc-1");

  // Offline / paused exact error
  assert.throws(
    () => resolveUserDevice(singleOnline, "Office-PC"),
    /DeviceUnavailable: "Office-PC" is currently offline\./
  );

  const pausedDevice = [{ id: "pc-3", nickname: "Studio-Rig", status: "paused", paused: true }];
  assert.throws(
    () => resolveUserDevice(pausedDevice, "studio rig"),
    /DeviceUnavailable: "Studio-Rig" is currently paused\./
  );

  // Multiple online devices with omitted target -> DeviceRequired
  const multiOnline = [
    { id: "pc-1", nickname: "Home-PC", status: "online", paused: false },
    { id: "pc-2", nickname: "Office-PC", status: "online", paused: false },
  ];
  assert.throws(
    () => resolveUserDevice(multiOnline, undefined),
    /DeviceRequired: Specify a device nickname\. Available devices: Home-PC \(online\), Office-PC \(online\)\./
  );

  // Unknown device -> DeviceNotFound
  assert.throws(
    () => resolveUserDevice(multiOnline, "Missing-Box"),
    /DeviceNotFound: No device matched "Missing-Box"\. Available devices: Home-PC \(online\), Office-PC \(online\)\./
  );

  // Helper formatting & MCP instructions
  assert.equal(normalizeNicknameKey("  Home - PC "), "homepc");
  assert.equal(formatAvailableDevices(singleOnline), "Home-PC (online), Office-PC (offline)");
  assert.equal(
    buildHubMcpInstructions(singleOnline),
    'Connected user devices: Home-PC (online), Office-PC (offline). Always pass the target device nickname in the "device" argument.'
  );
});
