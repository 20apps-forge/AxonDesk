import { serve } from "@hono/node-server";
import { Hono } from "hono";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAuthDb } from "./authDb.mjs";
import {
  createAuthRoutes,
  extractBearer,
  extractToken,
  getAllowedOrigin,
  resolvePublicOrigin,
  verifySameOriginOrHeader,
} from "./authRoutes.mjs";
import { createAgentBroker } from "./wsAgent.mjs";
import { createAdminWorkspaceRoutes, createUserWorkspaceRoutes } from "./workspaceRoutes.mjs";
import { createMcpRoutes } from "./mcpRoutes.mjs";
import { createOAuthRoutes, createWellKnownRoutes } from "./oauthRoutes.mjs";

const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS =
  "Content-Type, Authorization, X-Admin-Key, X-API-Key, X-Requested-With, Mcp-Session-Id";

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

function safeEqualText(a, b) {
  const da = crypto.createHash("sha256").update(String(a)).digest();
  const db = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(da, db);
}

export function createProductionApp({
  authDb,
  broker,
  distDir = path.resolve(process.cwd(), "hub", "dist"),
  getAdminKey = () => process.env.ADMIN_KEY || "",
  getAllowedOrigins = () => process.env.ALLOWED_ORIGINS || "",
} = {}) {
  const app = new Hono();

  app.use("*", async (c, next) => {
    const allowedOrigin = getAllowedOrigin(c, getAllowedOrigins());
    if (c.req.method === "OPTIONS") {
      const headers = new Headers({
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
      });
      if (allowedOrigin) {
        headers.set("Access-Control-Allow-Origin", allowedOrigin);
        headers.set("Access-Control-Allow-Credentials", "true");
        headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
        headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
        headers.set("Vary", "Origin");
      }
      return new Response(null, { status: 204, headers });
    }

    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    if (allowedOrigin) {
      c.header("Access-Control-Allow-Origin", allowedOrigin);
      c.header("Access-Control-Allow-Credentials", "true");
      c.header("Access-Control-Allow-Methods", ALLOWED_METHODS);
      c.header("Access-Control-Allow-Headers", ALLOWED_HEADERS);
      c.header("Vary", "Origin");
    }
  });

  // CSRF guard on all /api/* state-changing methods (exempt OAuth server-to-server endpoints;
  // /api/oauth/authorize enforces its own double-submit CSRF cookie+field and still blocks mismatched Origins)
  app.use("/api/*", async (c, next) => {
    const p = c.req.path;
    if (
      p !== "/api/oauth/register" &&
      p !== "/api/oauth/token" &&
      c.req.method !== "GET" &&
      c.req.method !== "HEAD" &&
      c.req.method !== "OPTIONS"
    ) {
      if (p === "/api/oauth/authorize") {
        const origin = c.req.header("origin");
        if (origin && !getAllowedOrigin(c, getAllowedOrigins())) {
          return c.json({ ok: false, message: "Cross-origin state mutation blocked." }, 403);
        }
      } else if (!verifySameOriginOrHeader(c, getAllowedOrigins())) {
        return c.json({ ok: false, message: "Cross-origin state mutation blocked." }, 403);
      }
    }
    await next();
  });

  // Populate sessionUser / adminKeyValid for protected API and MCP endpoints
  app.use("*", async (c, next) => {
    const p = c.req.path;
    if (!p.startsWith("/api/") && !p.startsWith("/mcp/")) {
      return next();
    }

    const token = extractToken(c);
    const user = token ? authDb.verifySession(token) : null;
    const configuredKey = String(getAdminKey() || "").trim();
    const providedKey = (c.req.header("x-admin-key") || "").trim() || extractBearer(c);
    const adminKeyValid = Boolean(
      configuredKey && providedKey && safeEqualText(providedKey, configuredKey)
    );

    c.set("sessionToken", token || "");
    c.set("sessionUser", user);
    c.set("adminKeyValid", adminKeyValid);

    if (p.startsWith("/api/users")) {
      if (!user) {
        return c.json({ ok: false, message: "User authentication required." }, 401);
      }
      if (user.id === "admin-key") {
        return c.json(
          { ok: false, message: "Workspace requires a registered user or admin email account." },
          403
        );
      }
    }

    if (p.startsWith("/api/admin")) {
      if (user?.role !== "admin" && !adminKeyValid) {
        return c.json({ ok: false, message: "Administrator authentication required." }, 403);
      }
    }

    if (p.startsWith("/mcp/")) {
      const parts = p.split("/").filter(Boolean);
      const target = parts[1] ? decodeURIComponent(parts[1]) : "";
      if (target === "hub") {
        const bearerToken = extractBearer(c);
        const apiKey = (c.req.header("x-api-key") || "").trim();
        const queryToken = (c.req.query("token") || "").trim();
        const check = authDb.authenticateMcpRequest({ bearerToken, apiKey, queryToken });
        if (!check.ok) {
          const status = check.status || 401;
          if (status === 401) {
            const origin = resolvePublicOrigin(c);
            c.header(
              "WWW-Authenticate",
              `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`
            );
          }
          return c.json({ ok: false, message: check.message }, status);
        }
        c.set("mcpHubUserId", check.userId);
        c.set("mcpClientName", check.clientName);
        c.set("mcpAuthType", check.authType);
      } else if (target === "c") {
        const clientId = parts[2] ? decodeURIComponent(parts[2]) : "";
        const secretSlug = parts[3] ? decodeURIComponent(parts[3]) : "";
        const check = authDb.authenticateMcpRequest({ clientId, secretSlug });
        if (!check.ok) {
          return c.json({ ok: false, message: check.message }, check.status || 401);
        }
        c.set("mcpHubUserId", check.userId);
        c.set("mcpClientName", check.clientName);
        c.set("mcpAuthType", check.authType);
      } else {
        const devToken = (c.req.query("token") || extractBearer(c)).trim();
        if (!target || !devToken) {
          return c.json(
            { ok: false, message: "Device ID and device token (?token= or Bearer) are required." },
            401
          );
        }
        const check = authDb.verifyMcpAccess(target, devToken);
        if (!check.ok) {
          return c.json({ ok: false, message: check.message }, check.status || 401);
        }
      }
    }

    return next();
  });

  app.route("/.well-known", createWellKnownRoutes());
  app.route("/api/oauth", createOAuthRoutes(authDb));
  app.route(
    "/api/auth",
    createAuthRoutes(authDb, {
      hasLiveSocket: (id) => broker.hasLiveSocket(id),
      getAllowedOrigins,
      skipCsrfGuard: true,
    })
  );
  app.route("/api/users", createUserWorkspaceRoutes(authDb, broker));
  app.route("/api/admin", createAdminWorkspaceRoutes(authDb, broker));
  app.route("/mcp", createMcpRoutes(authDb, broker));

  app.get("/api/health", (c) => {
    return c.json({
      ok: true,
      mode: "production",
      ...authDb.getStatus(),
      ...authDb.getPublicStatus((id) => broker.hasLiveSocket(id)),
    });
  });

  app.all("/ws/*", (c) => {
    return c.json({ ok: false, message: "Expected Upgrade: websocket header." }, 426);
  });

  app.all("/api/*", (c) => {
    return c.json({ ok: false, message: "Not found." }, 404);
  });

  app.all("/mcp/*", (c) => {
    return c.json({ ok: false, message: "Not found." }, 404);
  });

  app.all("/.well-known/*", (c) => {
    return c.json({ ok: false, message: "Not found." }, 404);
  });

  app.get("*", async (c) => {
    try {
      await fs.promises.access(distDir);
    } catch {
      return c.text("Production bundle not found. Run `npm run build` first.", 503);
    }

    const reqPath = c.req.path;
    const normalized = path.posix.normalize(reqPath).replace(/^\/+/, "");
    const candidate = path.resolve(distDir, normalized);
    const insideDist = candidate === distDir || candidate.startsWith(distDir + path.sep);

    if (insideDist) {
      const stat = await fs.promises.stat(candidate).catch(() => null);
      if (stat && stat.isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        const contentType = MIME_TYPES[ext] || "application/octet-stream";
        const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
        const ifNoneMatch = (c.req.header("if-none-match") || "").trim();
        const cache = candidate.includes(`${path.sep}assets${path.sep}`)
          ? "public, max-age=31536000, immutable"
          : "no-cache";
        if (ifNoneMatch && ifNoneMatch === etag) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: etag,
              "Cache-Control": cache,
            },
          });
        }
        const body = await fs.promises.readFile(candidate);
        return new Response(body, {
          status: 200,
          headers: {
            "Content-Type": contentType,
            "Cache-Control": cache,
            ETag: etag,
          },
        });
      }
    }

    const indexFile = path.join(distDir, "index.html");
    const indexStat = await fs.promises.stat(indexFile).catch(() => null);
    if (!indexStat || !indexStat.isFile()) {
      return c.text("index.html not found in hub/dist.", 503);
    }
    const indexEtag = `W/"${indexStat.size.toString(16)}-${Math.floor(indexStat.mtimeMs).toString(16)}"`;
    const ifNoneMatch = (c.req.header("if-none-match") || "").trim();
    if (ifNoneMatch && ifNoneMatch === indexEtag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: indexEtag,
          "Cache-Control": "no-cache",
        },
      });
    }
    const html = await fs.promises.readFile(indexFile, "utf-8");
    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
        ETag: indexEtag,
      },
    });
  });

  return app;
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  const port = Number(process.env.PORT || 3000);
  const authDb = createAuthDb();
  const broker = createAgentBroker(authDb);
  const app = createProductionApp({ authDb, broker });

  const httpServer = serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
    console.log(`AxonDesk production server listening on http://0.0.0.0:${info.port}`);
  });
  broker.attachToServer(httpServer);

  let shuttingDown = false;
  const gracefulShutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down AxonDesk production server...`);
    try {
      broker.shutdown?.();
    } catch {
      /* ignore */
    }
    httpServer.close(() => {
      try {
        authDb.close?.();
      } catch {
        /* ignore */
      }
      process.exit(0);
    });
    setTimeout(() => {
      try {
        authDb.close?.();
      } catch {
        /* ignore */
      }
      process.exit(0);
    }, 3000).unref?.();
  };

  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
}
