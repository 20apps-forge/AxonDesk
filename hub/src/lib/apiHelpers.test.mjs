import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAdminHeaders,
  buildApiUrl,
  normalizeApiPayload,
  normalizeHubBaseUrl,
  uint8ArrayToBase64,
} from "./apiHelpers.js";

test("normalizeHubBaseUrl strips trailing slashes", () => {
  assert.equal(normalizeHubBaseUrl("https://hub.example.com///"), "https://hub.example.com");
  assert.equal(normalizeHubBaseUrl(""), "");
});

test("buildApiUrl joins baseUrl and path cleanly", () => {
  assert.equal(buildApiUrl("https://hub.example.com/", "/api/devices"), "https://hub.example.com/api/devices");
  assert.equal(buildApiUrl("", "api/logs"), "/api/logs");
});

test("buildAdminHeaders attaches X-Admin-Key when token present", () => {
  assert.deepEqual(buildAdminHeaders("secret-key", { Accept: "application/json" }), {
    Accept: "application/json",
    "X-Admin-Key": "secret-key",
  });
  assert.deepEqual(buildAdminHeaders(""), {});
});

test("uint8ArrayToBase64 encodes binary payloads accurately", () => {
  const bytes = new TextEncoder().encode("AxonDesk");
  assert.equal(uint8ArrayToBase64(bytes), "QXhvbkRlc2s=");
});

test("normalizeApiPayload passes exact backend message and handles HTML fallback", () => {
  const okRes = normalizeApiPayload(
    200,
    "application/json",
    JSON.stringify({ ok: true, message: "Device 'pc-01' paused." })
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.message, "Device 'pc-01' paused.");

  const htmlRes = normalizeApiPayload(404, "text/html", "<html>404</html>");
  assert.equal(htmlRes.ok, false);
  assert.match(htmlRes.message, /Settings/);
});
