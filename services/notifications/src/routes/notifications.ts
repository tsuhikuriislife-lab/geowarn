import { Router } from "express";
import { ZodError } from "zod";
import { credentialHeaders, sessionToken } from "../auth.js";
import type { NotificationService } from "../services/notificationService.js";
import { listAlertTemplates } from "../templates.js";
import {
  autoDispatchSchema,
  broadcastSchema,
  historyQuerySchema,
  sendNotificationSchema,
} from "../validation.js";

function formatZodError(error: ZodError) {
  return {
    error: "validation_error",
    message: "Invalid request payload or query parameters",
    details: error.flatten(),
  };
}

export function createNotificationsRouter(service: NotificationService): Router {
  const router = Router();

  router.post("/send", async (req, res, next) => {
    try {
      const parsed = sendNotificationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(formatZodError(parsed.error));
        return;
      }

      const record = await service.sendSingle(parsed.data);
      const statusCode = record.status === "failed" ? 502 : 201;
      res.status(statusCode).json(record);
    } catch (error) {
      next(error);
    }
  });

  router.post("/broadcast", async (req, res, next) => {
    try {
      const parsed = broadcastSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(formatZodError(parsed.error));
        return;
      }

      const summary = await service.broadcast(parsed.data);
      res.status(200).json(summary);
    } catch (error) {
      next(error);
    }
  });

  router.post("/auto-dispatch", async (req, res, next) => {
    try {
      const parsed = autoDispatchSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json(formatZodError(parsed.error));
        return;
      }

      const summary = await service.autoDispatch(
        parsed.data,
        credentialHeaders(req.get("X-GeoWarn-Key"), sessionToken(req.get("Cookie"))),
      );
      res.status(200).json(summary);
    } catch (error) {
      next(error);
    }
  });

  router.get("/history", (req, res, next) => {
    try {
      const parsed = historyQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json(formatZodError(parsed.error));
        return;
      }

      const history = service.getHistory(parsed.data);
      res.status(200).json(history);
    } catch (error) {
      next(error);
    }
  });

  router.get("/templates", (_req, res) => {
    res.status(200).json({
      templates: listAlertTemplates(),
    });
  });

  return router;
}
