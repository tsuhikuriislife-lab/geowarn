import 'dotenv/config';

export type CookieSameSite = 'lax' | 'strict' | 'none';

export interface AuthConfig {
  port: number;
  logLevel: string;
  corsOrigins: string[];
  databaseUrl: string;
  redisUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  jwtAccessTtlSeconds: number;
  jwtRefreshTtlSeconds: number;
  bcryptRounds: number;
  cookieSecure: boolean;
  cookieSameSite: CookieSameSite;
  seedDemoUsers: boolean;
  /** Sin esto cualquiera podría crearse una cuenta del equipo. */
  allowRegistration: boolean;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const rawSameSite = (env.COOKIE_SAME_SITE ?? 'lax').trim().toLowerCase();
  const cookieSameSite: CookieSameSite =
    rawSameSite === 'strict' || rawSameSite === 'none' ? rawSameSite : 'lax';

  const corsOrigins = (env.CORS_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    port: parsePositiveInt(env.PORT, 8004),
    logLevel: (env.LOG_LEVEL ?? 'INFO').trim().toUpperCase(),
    corsOrigins,
    databaseUrl:
      env.DATABASE_URL?.trim() ||
      'postgresql://geowarn:geowarn_dev_pass@auth-db:5432/geowarn_auth',
    redisUrl: env.REDIS_URL?.trim() || 'redis://redis:6379',
    jwtAccessSecret:
      env.JWT_ACCESS_SECRET?.trim() || 'geowarn-dev-access-secret-change-in-prod',
    jwtRefreshSecret:
      env.JWT_REFRESH_SECRET?.trim() || 'geowarn-dev-refresh-secret-change-in-prod',
    jwtAccessTtlSeconds: parsePositiveInt(env.JWT_ACCESS_TTL_SECONDS, 900),
    jwtRefreshTtlSeconds: parsePositiveInt(env.JWT_REFRESH_TTL_SECONDS, 604800),
    bcryptRounds: Math.min(Math.max(parsePositiveInt(env.BCRYPT_ROUNDS, 12), 4), 14),
    cookieSecure: parseBoolean(env.COOKIE_SECURE, false),
    cookieSameSite,
    seedDemoUsers: parseBoolean(env.SEED_DEMO_USERS, true),
    allowRegistration: parseBoolean(env.ALLOW_REGISTRATION, false),
  };
}
