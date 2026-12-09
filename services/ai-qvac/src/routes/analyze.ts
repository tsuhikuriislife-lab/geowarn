import { Router } from 'express';
import { RiskBriefRequestSchema, type QvacPsyProvider } from '../types/qvac.js';

export function createAnalyzeRouter(provider: QvacPsyProvider): Router {
  const router = Router();

  router.post('/api/v1/analyze/risk-brief', async (req, res, next) => {
    try {
      const parsed = RiskBriefRequestSchema.parse(req.body);
      const brief = await provider.generateRiskBrief(parsed);
      res.status(200).json(brief);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
