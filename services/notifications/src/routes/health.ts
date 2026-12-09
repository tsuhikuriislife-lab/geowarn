import { Router } from "express";
import type { NotificationService } from "../services/notificationService.js";

export function createHealthRouter(service: NotificationService): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    res.status(200).json(service.getHealthStatus());
  });

  return router;
}
