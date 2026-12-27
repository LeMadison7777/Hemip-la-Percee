import express, { type Express } from "express";
import { registerAuthRoutes } from "./auth/routes.js";
import { registerSupabaseStorageRoutes } from "./storage/routes.js";
import { registerCommunityRoutes } from "./community/routes.js";
import { registerAdminAccountRoutes } from "./admin/account-routes.js";
import { registerAcademicRoutes } from "./academics/routes.js";
import { registerFinanceRoutes } from "./admin/finance-routes.js";
import { prisma } from "./prisma.js";

/**
 * Builds the HTTP API only (no static files, no Vite, no listen).
 * It is shared by the long-running Node server (server/_core/index.ts)
 * and by the Vercel Function (api/index.ts).
 */
export function createApp(): Express {
  const app = express();
  app.set("trust proxy", 1);

  app.get(["/healthz", "/api/health"], (_req, res) => {
    res.status(200).json({ status: "ok" });
  });
  app.get("/readyz", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "not-ready" });
    }
  });

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ limit: "1mb", extended: true }));
  registerAuthRoutes(app);
  registerSupabaseStorageRoutes(app);
  registerCommunityRoutes(app);
  registerAdminAccountRoutes(app);
  registerAcademicRoutes(app);
  registerFinanceRoutes(app);

  return app;
}
