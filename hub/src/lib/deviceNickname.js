/**
 * Pure nickname validation and smart device resolution logic.
 * Shared across frontend/dev simulation and mirrored in AxonHubDO & Node authDb.
 */

export const NICKNAME_PATTERN = /^[a-zA-Z0-9 _-]{2,32}$/;

/**
 * Validate and trim a device nickname.
 * @param {unknown} raw
 * @returns {{ ok: true, value: string } | { ok: false, message: string }}
 */
export function validateDeviceNickname(raw) {
  const clean = String(raw ?? "").trim();
  if (!clean) {
    return {
      ok: false,
      message: "Device nickname is required (2–32 characters: letters, numbers, spaces, _ or -).",
    };
  }
  if (clean.length < 2 || clean.length > 32) {
    return {
      ok: false,
      message: "Device nickname must be between 2 and 32 characters.",
    };
  }
  if (!NICKNAME_PATTERN.test(clean)) {
    return {
      ok: false,
      message: "Device nickname may only contain letters, numbers, spaces, underscores, and hyphens.",
    };
  }
  return { ok: true, value: clean };
}

/**
 * Normalize a nickname for flexible space/hyphen/underscore comparison.
 * Example: "home pc" -> "homepc", "Home-PC" -> "homepc".
 * @param {string} value
 * @returns {string}
 */
export function normalizeNicknameKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

/**
 * Format available devices for exact error messages and MCP instructions.
 * @param {Array<{ id: string, nickname?: string, name?: string, status?: string, paused?: boolean }>} devices
 * @returns {string}
 */
export function formatAvailableDevices(devices) {
  if (!Array.isArray(devices) || devices.length === 0) return "none";
  return devices
    .map((d) => {
      const label = d.nickname || d.name || d.id;
      const state = d.paused ? "paused" : d.status || "offline";
      return `${label} (${state})`;
    })
    .join(", ");
}

/**
 * Build live MCP server instructions listing the user's devices.
 * @param {Array<{ id: string, nickname?: string, name?: string, status?: string, paused?: boolean }>} devices
 * @returns {string}
 */
export function buildHubMcpInstructions(devices) {
  if (!Array.isArray(devices) || devices.length === 0) {
    return 'Connected user devices: none. Call "list_devices" after registering a device in AxonDesk.';
  }
  return `Connected user devices: ${formatAvailableDevices(devices)}. Always pass the target device nickname in the "device" argument.`;
}

/**
 * Smart device resolution helper matching AxonDesk specification:
 * - Omitted target: auto-selects when exactly 1 online device exists; otherwise throws DeviceRequired.
 * - Provided target: matches nickname case-insensitively first (exact, then space/hyphen normalized),
 *   then falls back to device ID.
 * - Throws DeviceNotFound if no device matches.
 * - Throws DeviceUnavailable if the matched device is paused or offline.
 *
 * @template T extends { id: string, nickname?: string, name?: string, status?: string, paused?: boolean }
 * @param {T[]} devices
 * @param {string | undefined | null} target
 * @returns {T}
 */
export function resolveUserDevice(devices, target) {
  const list = Array.isArray(devices) ? devices : [];
  const formattedList = formatAvailableDevices(list);
  const raw = typeof target === "string" ? target.trim() : "";

  if (!raw) {
    const online = list.filter((d) => !d.paused && d.status === "online");
    if (online.length === 1) {
      return online[0];
    }
    throw new Error(`DeviceRequired: Specify a device nickname. Available devices: ${formattedList}.`);
  }

  const lower = raw.toLowerCase();
  const normalized = normalizeNicknameKey(raw);

  // 1. Exact case-insensitive nickname match
  let matched = list.find((d) => String(d.nickname || d.name || "").trim().toLowerCase() === lower);

  // 2. Space / hyphen / underscore normalized nickname match (e.g. "home pc" -> "Home-PC")
  if (!matched && normalized) {
    matched = list.find((d) => normalizeNicknameKey(d.nickname || d.name || "") === normalized);
  }

  // 3. Fallback to device ID match (exact or case-insensitive)
  if (!matched) {
    matched = list.find((d) => d.id === raw || d.id.toLowerCase() === lower);
  }

  if (!matched) {
    throw new Error(`DeviceNotFound: No device matched "${raw}". Available devices: ${formattedList}.`);
  }

  const nickname = matched.nickname || matched.name || matched.id;
  if (matched.paused || matched.status !== "online") {
    throw new Error(
      `DeviceUnavailable: "${nickname}" is currently ${matched.paused ? "paused" : "offline"}.`
    );
  }

  return matched;
}
