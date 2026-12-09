import { Router } from 'express';
import { CraftMessageRequestSchema, type QvacPsyProvider } from '../types/qvac.js';

export function createAlertsRouter(provider: QvacPsyProvider): Router {
  const router = Router();

  router.post('/api/v1/alerts/craft-message', async (req, res, next) => {
    try {
      const parsed = CraftMessageRequestSchema.parse(req.body);
      const crafted = await provider.craftAlertMessage(parsed);
      res.status(200).json(crafted);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
