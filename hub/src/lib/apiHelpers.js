/**
 * Pure, testable helpers for AxonDesk Hub API client.
 */

export function normalizeHubBaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  return rawUrl.trim().replace(/\/+$/, "");
}

export function buildApiUrl(baseUrl, path) {
  const cleanBase = normalizeHubBaseUrl(baseUrl);
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}

export function buildAdminHeaders(token, extra = {}) {
  const headers = { ...extra };
  if (token && typeof token === "string" && token.trim()) {
    headers["X-Admin-Key"] = token.trim();
  }
  return headers;
}

export function uint8ArrayToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function normalizeApiPayload(status, contentType, rawText) {
  const isJson =
    typeof contentType === "string" &&
    contentType.toLowerCase().includes("application/json");

  if (!isJson) {
    return {
      ok: false,
      status,
      message:
        status === 404 || status === 405
          ? "Hub API unavailable on this origin. Configure Hub URL and ADMIN_KEY in Settings."
          : `Unexpected response (HTTP ${status}) from Hub API.`,
    };
  }

  try {
    const parsed = JSON.parse(rawText || "{}");
    return {
      ...parsed,
      ok: parsed.ok !== undefined ? Boolean(parsed.ok) : status >= 200 && status < 300,
      status,
      message:
        parsed.message ||
        parsed.error ||
        (status >= 200 && status < 300 ? "OK" : `HTTP ${status}`),
    };
  } catch {
    return {
      ok: false,
      status,
      message: `Malformed JSON response from Hub API (HTTP ${status}).`,
    };
  }
}
