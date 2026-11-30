/**
 * Global toast + exact-report dispatcher.
 *
 * RULE (AGENTS.md §G): always pass the EXACT, unmodified message returned by
 * the backend/desktop agent. Never paraphrase or mask errors.
 *
 * Usage:
 *   import { toast } from "../lib/toast";
 *   toast.success(result.message);
 *   toast.error(err.message);
 *   toast.report({ action: "file.push", deviceId, status: "ok", message });
 */

const listeners = new Set();
let nextId = 1;

/** Subscribe a ToastHost component. Returns unsubscribe fn. */
export function subscribeToasts(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(type, message, meta = {}) {
  const entry = { id: nextId++, type, message, meta, createdAt: Date.now() };
  listeners.forEach((fn) => fn(entry));
  logReport(entry);
  return entry;
}

/** Append an exact execution report to the in-memory report log. */
function logReport(entry) {
  try {
    const key = "axondesk.reports";
    const prev = JSON.parse(sessionStorage.getItem(key) || "[]");
    prev.push(entry);
    sessionStorage.setItem(key, JSON.stringify(prev.slice(-200)));
  } catch {
    /* storage unavailable — ignore */
  }
}

export const toast = {
  success: (message, meta) => emit("success", message, meta),
  warning: (message, meta) => emit("warning", message, meta),
  error: (message, meta) => emit("error", message, meta),
  info: (message, meta) => emit("info", message, meta),

  /**
   * Standard reporting entry point for actions/transfers/commands.
   * Maps status -> toast type and displays `message` verbatim.
   */
  report({ action, deviceId, status, message }) {
    const type =
      status === "ok" || status === "success"
        ? "success"
        : status === "warning"
          ? "warning"
          : "error";
    return emit(type, message, { action, deviceId, status });
  },
};

/** Read recent exact execution reports (newest first). */
export function getReports(limit = 50) {
  try {
    const prev = JSON.parse(sessionStorage.getItem("axondesk.reports") || "[]");
    return prev.slice(-limit).reverse();
  } catch {
    return [];
  }
}
