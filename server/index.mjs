import { serve } from "@hono/node-server";
import { Hono } from "hono";
import fs from "node:fs";
import path from "node:path";
import { createAuthDb } from "./authDb.mjs";
import { createAuthRoutes } from "./authRoutes.mjs";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const DIST_DIR = path.resolve(process.cwd(), "hub", "dist");
const port = Number(process.env.PORT || 3000);
const authDb = createAuthDb();

const app = new Hono();

app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
});

app.route("/api/auth", createAuthRoutes(authDb));

app.get("/api/health", (c) => {
  return c.json({ ok: true, mode: "production", ...authDb.getStatus() });
});

app.get("*", async (c) => {
  const reqPath = c.req.path;
  if (reqPath.startsWith("/api/")) {
    return c.json({ ok: false, message: "Not found." }, 404);
  }

  if (!fs.existsSync(DIST_DIR)) {
    return c.text("Production bundle not found. Run `npm run build` first.", 503);
  }

  const normalized = path.posix.normalize(reqPath).replace(/^\/+/, "");
  const candidate = path.resolve(DIST_DIR, normalized);
  const insideDist = candidate === DIST_DIR || candidate.startsWith(DIST_DIR + path.sep);

  if (insideDist && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    const ext = path.extname(candidate).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const body = fs.readFileSync(candidate);
    const cache = candidate.includes(`${path.sep}assets${path.sep}`)
      ? "public, max-age=31536000, immutable"
      : "no-cache";
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": cache,
      },
    });
  }

  const indexFile = path.join(DIST_DIR, "index.html");
  if (!fs.existsSync(indexFile)) {
    return c.text("index.html not found in hub/dist.", 503);
  }
  const html = fs.readFileSync(indexFile, "utf-8");
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
});

serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.log(`AxonDesk production server listening on http://0.0.0.0:${info.port}`);
});
