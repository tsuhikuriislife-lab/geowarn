import { Router } from 'express';
import type { QvacPsyProvider } from '../types/qvac.js';

export function createModelsRouter(provider: QvacPsyProvider): Router {
  const router = Router();

  router.get('/api/v1/models', async (_req, res, next) => {
    try {
      const [status, models] = await Promise.all([
        provider.getStatus(),
        provider.listModels(),
      ]);

      res.status(200).json({
        runtime_mode: status.mode,
        local_inference_only: status.local_inference_only,
        ready: status.ready,
        active_model_id: status.model_id,
        models,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
