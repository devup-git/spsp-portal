import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import path from "path";
import fs from "fs";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

// Security headers
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

// Logging
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// CORS lockdown
const ALLOWED_ORIGINS = [
  process.env.APP_URL,
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  "http://localhost:8081",
  "http://localhost:8080",
  "http://localhost:5173",
  "https://spsp.org.ng",
  "https://www.spsp.org.ng",
].filter(Boolean) as string[];

app.use(
  cors({
    credentials: true,
    origin: (origin, callback) => {
      if (
        !origin ||
        ALLOWED_ORIGINS.includes(origin) ||
        origin.endsWith(".vercel.app") ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ) {
        callback(null, true);
      } else {
        callback(new Error(`Not allowed by CORS: ${origin}`));
      }
    },
  }),
);

// Body parsing with 25mb limit for high-res photo uploads
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// Health check endpoint
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "spsp-certificate-engine",
    supabaseConfigured: Boolean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL),
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use("/api", router);

// Serve Frontend SPA static assets if built
const workspaceRoot = process.cwd().endsWith(path.join("artifacts", "api-server"))
  ? path.resolve(process.cwd(), "../..")
  : process.cwd();

const portalDistPath = path.resolve(workspaceRoot, "artifacts/spsp-portal/dist/public");
const portalIndexPath = path.join(portalDistPath, "index.html");

if (fs.existsSync(portalDistPath)) {
  app.use(express.static(portalDistPath));

  // SPA fallback for all other client routes (like /verify/:code, /certificates, etc.)
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) {
      if (fs.existsSync(portalIndexPath)) {
        return res.sendFile(portalIndexPath);
      }
    }
    next();
  });
} else {
  // If static build isn't found, redirect root to the Vite dev server port (8081)
  app.get("/", (_req, res) => {
    res.redirect("http://localhost:8081/");
  });
}

// ── Global Error Handling Middleware ──────────────────────────────────────────
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error(
    {
      err: {
        message: err.message,
        stack: err.stack,
        name: err.name,
      },
      method: req.method,
      url: req.url,
      ip: req.ip,
    },
    "Unhandled Express route error caught by global handler",
  );

  const statusCode = err.status || err.statusCode || 500;
  res.status(statusCode).json({
    error: err.message || "Internal Server Error",
    status: statusCode,
    timestamp: new Date().toISOString(),
  });
});

// Process-level safety guards to prevent sudden server termination
process.on("unhandledRejection", (reason: any) => {
  logger.error({ reason: reason?.stack || reason }, "CRITICAL: Unhandled Promise Rejection intercepted");
});

process.on("uncaughtException", (error: Error) => {
  logger.error({ err: error.stack || error.message }, "CRITICAL: Uncaught Exception intercepted");
});

export default app;
