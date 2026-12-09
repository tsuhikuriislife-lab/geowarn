import { Router } from 'express';
import type { QvacPsyProvider } from '../types/qvac.js';

export function createHealthRouter(provider: QvacPsyProvider): Router {
  const router = Router();

  router.get('/health', async (_req, res, next) => {
    try {
      const qvacStatus = await provider.getStatus();
      res.status(200).json({
        status: qvacStatus.ready ? 'ok' : 'degraded',
        service: 'ai-qvac',
        version: '0.1.0',
        runtime_mode: qvacStatus.mode,
        model_id: qvacStatus.model_id,
        model_ready: qvacStatus.ready,
        uptime_seconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
        qvac: {
          runtime_mode: qvacStatus.mode,
          model_id: qvacStatus.model_id,
          model_status: qvacStatus.status,
          ready: qvacStatus.ready,
          local_inference_only: qvacStatus.local_inference_only,
          engine: qvacStatus.engine,
          fabric_backend: qvacStatus.fabric_backend,
          turboquant_mode: qvacStatus.turboquant_mode,
          sdk_detected: qvacStatus.sdk_detected,
          detail: qvacStatus.detail,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
