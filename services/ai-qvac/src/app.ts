import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { InMemoryChatCache, type ChatCache } from './cache/chatCache.js';
import type { AppConfig } from './config.js';
import { QvacUnavailableError } from './providers/localQvacProvider.js';
import { createAlertsRouter } from './routes/alerts.js';
import { createAligeoRouter } from './routes/aligeo.js';
import { createAnalyzeRouter } from './routes/analyze.js';
import { createHealthRouter } from './routes/health.js';
import { createModelsRouter } from './routes/models.js';
import type { QvacPsyProvider } from './types/qvac.js';

export function createApp(
  provider: QvacPsyProvider,
  config: AppConfig,
  chatCache: ChatCache = new InMemoryChatCache(),
): Express {
  const app = express();

  app.use(
    cors({
      origin: config.corsOrigins.includes('*') ? true : config.corsOrigins,
    }),
  );
  app.use(express.json({ limit: '5mb' }));

  app.use(createHealthRouter(provider));
  app.use(createModelsRouter(provider));
  app.use(createAnalyzeRouter(provider));
  app.use(createAlertsRouter(provider));
  app.use(createAligeoRouter(provider, chatCache, config));

  app.use((_req, res) => {
    res.status(404).json({
      error: 'not_found',
      message: 'Endpoint not found in ai-qvac service.',
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'validation_error',
        message: 'Invalid request payload.',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    if (err instanceof QvacUnavailableError) {
      res.status(err.statusCode).json({
        error: 'qvac_runtime_unavailable',
        message: err.message,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({
      error: 'internal_error',
      message,
    });
  });

  return app;
}
