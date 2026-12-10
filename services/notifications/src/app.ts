import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { loadConfig, type AppConfig } from "./config.js";
import { createProviderRegistry, type ProviderRegistry } from "./providers/index.js";
import { createRoleLookup, requireStaff, type RoleLookup } from "./auth.js";
import { createHealthRouter } from "./routes/health.js";
import { createNotificationsRouter } from "./routes/notifications.js";
import { NotificationService } from "./services/notificationService.js";
import { AuditLogStore } from "./store/auditLog.js";

export interface AppDependencies {
  config?: AppConfig;
  providers?: ProviderRegistry;
  auditLog?: AuditLogStore;
  roleLookup?: RoleLookup;
}

export function createApp(deps: AppDependencies = {}): {
  app: Express;
  config: AppConfig;
  service: NotificationService;
  auditLog: AuditLogStore;
} {
  const config = deps.config ?? loadConfig();
  const providers = deps.providers ?? createProviderRegistry(config);
  const auditLog = deps.auditLog ?? new AuditLogStore(config.auditLogMaxEntries);
  const service = new NotificationService(config, providers, auditLog);

  const app = express();

  app.use(
    cors({
      origin: config.corsOrigins.includes("*") ? true : config.corsOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "2mb" }));

  app.use("/health", createHealthRouter(service));
  const staffOnly = requireStaff(deps.roleLookup ?? createRoleLookup(config.dataApiUrl));
  app.use("/api/v1/notifications", staffOnly, createNotificationsRouter(service));

  // 404 handler in GeoWarn standard error format
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: "not_found",
      message: `Route ${req.method} ${req.originalUrl} not found`,
      details: {},
    });
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({
        error: "invalid_json",
        message: "Malformed JSON request body",
        details: {},
      });
      return;
    }

    const message = err instanceof Error ? err.message : "Internal server error";
    res.status(500).json({
      error: "internal_error",
      message,
      details: {},
    });
  });

  return { app, config, service, auditLog };
}
