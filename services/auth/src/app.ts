import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import type { AuthConfig } from './config.js';
import {
  ACCESS_COOKIE_NAME,
  AuthError,
  AuthService,
  REFRESH_COOKIE_NAME,
} from './services/authService.js';
import { LoginRequestSchema, RegisterRequestSchema } from './types/auth.js';

export function createApp(config: AuthConfig, authService: AuthService): express.Express {
  const app = express();
  const startedAt = Date.now();

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());

  app.get('/health', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const deps = await authService.getHealth();
      const healthy = deps.postgres && deps.redis;
      res.status(healthy ? 200 : 503).json({
        status: healthy ? 'ok' : 'degraded',
        service: 'geowarn-auth',
        version: '0.1.0',
        port: config.port,
        uptime_seconds: Math.floor((Date.now() - startedAt) / 1000),
        dependencies: {
          postgres: deps.postgres ? 'connected' : 'disconnected',
          redis: deps.redis ? 'connected' : 'disconnected',
        },
        security: {
          password_hashing: 'bcrypt',
          cookies: 'HttpOnly',
          token_cache: 'redis',
          access_ttl_seconds: config.jwtAccessTtlSeconds,
          refresh_ttl_seconds: config.jwtRefreshTtlSeconds,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/v1/auth/register', async (req: Request, res: Response, next: NextFunction) => {
    if (!config.allowRegistration) {
      res.status(403).json({ error: 'REGISTRATION_CLOSED', message: 'El registro de cuentas está cerrado.' });
      return;
    }
    try {
      const input = RegisterRequestSchema.parse(req.body);
      const issued = await authService.register(input);

      res.cookie(ACCESS_COOKIE_NAME, issued.accessToken, authService.getAccessCookieOptions());
      res.cookie(REFRESH_COOKIE_NAME, issued.refreshToken, authService.getRefreshCookieOptions());

      res.status(201).json({
        user: issued.user,
        expires_in: config.jwtAccessTtlSeconds,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/v1/auth/login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = LoginRequestSchema.parse(req.body);
      const issued = await authService.login(input);

      res.cookie(ACCESS_COOKIE_NAME, issued.accessToken, authService.getAccessCookieOptions());
      res.cookie(REFRESH_COOKIE_NAME, issued.refreshToken, authService.getRefreshCookieOptions());

      res.status(200).json({
        user: issued.user,
        expires_in: config.jwtAccessTtlSeconds,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/v1/auth/refresh', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      const issued = await authService.refresh(refreshToken);

      res.cookie(ACCESS_COOKIE_NAME, issued.accessToken, authService.getAccessCookieOptions());
      res.cookie(REFRESH_COOKIE_NAME, issued.refreshToken, authService.getRefreshCookieOptions());

      res.status(200).json({
        user: issued.user,
        expires_in: config.jwtAccessTtlSeconds,
      });
    } catch (error) {
      res.clearCookie(ACCESS_COOKIE_NAME, authService.getClearAccessCookieOptions());
      res.clearCookie(REFRESH_COOKIE_NAME, authService.getClearRefreshCookieOptions());
      next(error);
    }
  });

  app.post('/api/v1/auth/logout', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const accessToken = req.cookies?.[ACCESS_COOKIE_NAME] as string | undefined;
      const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      await authService.logout(accessToken, refreshToken);

      res.clearCookie(ACCESS_COOKIE_NAME, authService.getClearAccessCookieOptions());
      res.clearCookie(REFRESH_COOKIE_NAME, authService.getClearRefreshCookieOptions());

      res.status(200).json({ status: 'logged_out' });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/v1/auth/me', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const accessToken = req.cookies?.[ACCESS_COOKIE_NAME] as string | undefined;
      const user = await authService.verifyAccessToken(accessToken);
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: err.issues[0]?.message ?? 'Datos inválidos.',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    if (err instanceof AuthError) {
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({
      error: 'INTERNAL_ERROR',
      message,
    });
  });

  return app;
}
