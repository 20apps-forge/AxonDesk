import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/globals.css";

// Theme bootstrap — color tokens only; stored preference wins, else system.
(function initTheme() {
  let theme = null;
  try {
    theme = localStorage.getItem("axondesk.theme");
  } catch {}
  if (!theme) {
    theme = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.documentElement.setAttribute("data-theme", theme);
})();

// PWA service worker: disabled in Vite dev server (cleans any stale SW/cache) and enabled in production.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    if (import.meta.env.DEV) {
      try {
        const hadController = Boolean(navigator.serviceWorker.controller);
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if (hadController && regs.length > 0 && !sessionStorage.getItem("axondesk.swCleared")) {
          sessionStorage.setItem("axondesk.swCleared", "1");
          window.location.reload();
        }
      } catch {}
      return;
    }
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
  });
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
