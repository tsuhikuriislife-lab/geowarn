import 'dotenv/config';

export type QvacRuntimeMode = 'stub' | 'local';
export type QvacFabricBackend = 'auto' | 'cpu' | 'vulkan' | 'metal' | 'cuda' | 'rocm';
export type QvacTurboQuantMode = 'TBQ3_0' | 'TBQ4_0' | 'none';

export interface AppConfig {
  port: number;
  logLevel: string;
  corsOrigins: string[];
  redisUrl?: string;
  chatCacheTtlSeconds: number;
  qvac: {
    runtimeMode: QvacRuntimeMode;
    modelId: string;
    modelPath: string;
    fabricBackend: QvacFabricBackend;
    turboQuantMode: QvacTurboQuantMode;
    contextWindow: number;
    openAiCompatUrl?: string;
    routerUrl?: string;
    routerModelId: string;
    apiKey?: string;
  };
}

const VALID_MODES: ReadonlySet<string> = new Set(['stub', 'local']);
const VALID_BACKENDS: ReadonlySet<string> = new Set([
  'auto',
  'cpu',
  'vulkan',
  'metal',
  'cuda',
  'rocm',
]);
const VALID_TURBOQUANT: ReadonlySet<string> = new Set(['TBQ3_0', 'TBQ4_0', 'none']);

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawMode = (env.QVAC_RUNTIME_MODE ?? 'stub').trim().toLowerCase();
  const runtimeMode: QvacRuntimeMode = VALID_MODES.has(rawMode)
    ? (rawMode as QvacRuntimeMode)
    : 'stub';

  const rawBackend = (env.QVAC_FABRIC_BACKEND ?? 'auto').trim().toLowerCase();
  const fabricBackend: QvacFabricBackend = VALID_BACKENDS.has(rawBackend)
    ? (rawBackend as QvacFabricBackend)
    : 'auto';

  const rawTurbo = (env.QVAC_TURBOQUANT_MODE ?? 'TBQ4_0').trim().toUpperCase();
  const turboQuantMode: QvacTurboQuantMode =
    rawTurbo === 'NONE'
      ? 'none'
      : VALID_TURBOQUANT.has(rawTurbo)
        ? (rawTurbo as QvacTurboQuantMode)
        : 'TBQ4_0';

  const corsOrigins = (env.CORS_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const openAiCompatUrl = env.QVAC_OPENAI_COMPAT_URL?.trim() || undefined;
  const routerUrl = env.QVAC_ROUTER_URL?.trim() || undefined;
  const apiKey = env.QVAC_API_KEY?.trim() || undefined;
  const modelId = (env.QVAC_MODEL_ID ?? 'qvac-psy').trim() || 'qvac-psy';

  return {
    port: parsePositiveInt(env.PORT, 8002),
    logLevel: (env.LOG_LEVEL ?? 'INFO').trim().toUpperCase(),
    corsOrigins,
    redisUrl: env.REDIS_URL?.trim() || undefined,
    chatCacheTtlSeconds: parsePositiveInt(env.CHAT_CACHE_TTL_SECONDS, 86400),
    qvac: {
      runtimeMode,
      modelId,
      modelPath: (env.QVAC_MODEL_PATH ?? '/models/qvac-psy').trim() || '/models/qvac-psy',
      fabricBackend,
      turboQuantMode,
      contextWindow: parsePositiveInt(env.QVAC_CONTEXT_WINDOW, 8192),
      openAiCompatUrl,
      routerUrl,
      routerModelId: (env.QVAC_ROUTER_MODEL_ID ?? 'qvac-botpsy-800m').trim() || modelId,
      apiKey,
    },
  };
}
