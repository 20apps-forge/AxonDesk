import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const devHubTarget = process.env.VITE_DEV_HUB_TARGET || "http://127.0.0.1:8788";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    headers: {
      "Cache-Control": "no-store",
    },
    proxy: {
      "/api": {
        target: devHubTarget,
        changeOrigin: true,
      },
      "/mcp": {
        target: devHubTarget,
        changeOrigin: true,
      },
      "/ws": {
        target: devHubTarget,
        ws: true,
        changeOrigin: true,
      },
      "/.well-known": {
        target: devHubTarget,
        changeOrigin: true,
      },
    },
  },
});
