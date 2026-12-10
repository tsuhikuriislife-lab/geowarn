import type { AddedHouse, CommunityBoardZone, CommunityZone, FamilyAccess, ZoneEmergency } from '../types/community';
import type {
  AiCraftAlertResponse,
  AiRiskBriefResponse,
  AligeoChatResponse,
  AligeoChatTurn,
  AligeoToolMode,
  AligeoTranslateResponse,
  AutoDispatchSummary,
  DataQualityReport,
  HazardFeatureCollection,
  HistoricalEvent,
  NotificationRecord,
  PredictiveCatastropheResponse,
  RainAlertZone,
  RainfallWarning,
  RiskSummary,
  ServiceHealth,
} from '../types/geowarn';
import type { PreventionPlan, PublicProperty, Role } from '../types/plan';
import type { EmergencyAlert, FamilyHome, PropertyHistory, RecordEntry, Report, ReportDraft, ZoneHistory } from '../types/records';
import type { Visit } from '../utils/visits';

function alignLoopbackHost(rawUrl: string): string {
  const cleaned = rawUrl.replace(/\/+$/, '');
  if (typeof window === 'undefined' || !window.location?.hostname) return cleaned;
  const host = window.location.hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') return cleaned;
  try {
    const parsed = new URL(cleaned);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      parsed.hostname = host;
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Keep original URL if parsing fails.
  }
  return cleaned;
}

export const API_CONFIG = {
  dataUrl: alignLoopbackHost(import.meta.env.VITE_DATA_API_URL || 'http://localhost:8001'),
  aiUrl: alignLoopbackHost(import.meta.env.VITE_AI_API_URL || 'http://localhost:8002'),
  notificationsUrl: alignLoopbackHost(
    import.meta.env.VITE_NOTIFICATIONS_API_URL || 'http://localhost:8003'
  ),
  authUrl: alignLoopbackHost(import.meta.env.VITE_AUTH_API_URL || 'http://localhost:8004'),
};

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: 'equipo' | 'campo';
}

function normalizeAuthRole(raw: string): 'equipo' | 'campo' {
  return raw === 'campo' ? 'campo' : 'equipo';
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail?: string
  ) {
    super(detail || `HTTP ${status}`);
  }
}

export const isUnauthorized = (error: unknown): boolean =>
  error instanceof HttpError && error.status === 401;

const COOKIE_AUTH_SERVICES = [API_CONFIG.dataUrl, API_CONFIG.authUrl, API_CONFIG.notificationsUrl];
// Solo en memoria cuando una familia entra con código de casa + clave.
let accessKey = '';
const SERVICIOS_CON_CLAVE = [API_CONFIG.dataUrl, API_CONFIG.notificationsUrl];
let inFlightRefresh: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${API_CONFIG.authUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      inFlightRefresh = null;
    }
  })();
  return inFlightRefresh;
}

function notifySessionExpired(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('geowarn:session-expired'));
  }
}

async function fetchJson<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = 2500,
  allowRefresh = true
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const usesCookies = COOKIE_AUTH_SERVICES.some((base) => url.startsWith(`${base}/`));
  try {
    const response = await fetch(url, {
      ...init,
      ...(usesCookies ? { credentials: 'include' as const } : {}),
      signal: controller.signal,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(accessKey && SERVICIOS_CON_CLAVE.some((base) => url.startsWith(`${base}/`)) ? { 'X-GeoWarn-Key': accessKey } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (
      response.status === 401 &&
      allowRefresh &&
      usesCookies &&
      !url.includes('/api/v1/auth/login') &&
      !url.includes('/api/v1/auth/register') &&
      !url.includes('/api/v1/auth/refresh')
    ) {
      const refreshed = await tryRefreshSession();
      if (refreshed) {
        return fetchJson<T>(url, init, timeoutMs, false);
      }
      if (!accessKey && !url.includes('/api/v1/auth/me')) {
        notifySessionExpired();
      }
    }
    if (!response.ok) {
      let detail: string | undefined;
      try {
        const errBody = (await response.json()) as { message?: string; detail?: string };
        detail = errBody.message ?? errBody.detail;
      } catch {
        // ignore non-JSON error body
      }
      throw new HttpError(response.status, detail);
    }
    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkAllServicesHealth(): Promise<ServiceHealth[]> {
  const targets = [
    { name: 'Data Processing (PySpark)', url: API_CONFIG.dataUrl },
    { name: 'AI QVAC Psy', url: API_CONFIG.aiUrl },
    { name: 'Notifications (Email/SMS/WA)', url: API_CONFIG.notificationsUrl },
    { name: 'Auth (JWT + Postgres + Redis)', url: API_CONFIG.authUrl },
  ];

  return Promise.all(
    targets.map(async (target) => {
      try {
        const payload = await fetchJson<Record<string, unknown>>(`${target.url}/health`);
        return {
          name: target.name,
          url: target.url,
          online: true,
          statusText: String(payload.status ?? 'ok'),
          details: payload,
        };
      } catch {
        return {
          name: target.name,
          url: target.url,
          online: false,
          statusText: 'sin conexión',
        };
      }
    })
  );
}

export async function fetchDataQuality(): Promise<DataQualityReport> {
  const raw = await fetchJson<Record<string, unknown>>(
    `${API_CONFIG.dataUrl}/api/v1/audit/data-quality`
  );
  const anomalies = (raw.anomalies as Record<string, number> | undefined) ?? {};
  return {
    source: 'live',
    total_properties_raw: Number(raw.total_raw_records ?? raw.total_properties_raw ?? 0),
    total_properties_cleaned: Number(
      raw.total_cleaned_records ?? raw.total_properties_cleaned ?? 0
    ),
    anomalies: {
      duplicate_rows: Number(anomalies.duplicate_rows_removed ?? anomalies.duplicate_rows ?? 0),
      inverted_coordinates: Number(
        anomalies.swapped_coordinates_fixed ?? anomalies.inverted_coordinates ?? 0
      ),
      uppercase_barrios: Number(
        anomalies.uppercase_barrios_normalized ?? anomalies.uppercase_barrios ?? 0
      ),
      missing_estado_estructural: Number(anomalies.missing_estado_estructural ?? 0),
      missing_material_predominante: Number(anomalies.missing_material_predominante ?? 0),
      new_builds_2026: Number(anomalies.new_constructions_2026 ?? anomalies.new_builds_2026 ?? 0),
    },
  };
}

export async function fetchRiskSummary(): Promise<RiskSummary> {
  const raw = await fetchJson<Record<string, unknown>>(
    `${API_CONFIG.dataUrl}/api/v1/audit/risk-summary`
  );
  const summary = (raw.summary as Record<string, unknown> | undefined) ?? raw;
  const dist =
    (raw.overall_distribution as Record<string, number> | undefined) ??
    (summary.risk_distribution as Record<string, number> | undefined) ??
    {};
  const vp = (raw.vulnerable_populations as Record<string, number> | undefined) ?? {};

  const riskDistribution = {
    critico: Number(dist.critico ?? 0),
    alto: Number(dist.alto ?? 0),
    medio: Number(dist.medio ?? 0),
    bajo: Number(dist.bajo ?? 0),
  };
  const highCount = riskDistribution.critico + riskDistribution.alto;

  const rawZones = Array.isArray(raw.by_zone)
    ? (raw.by_zone as Array<Record<string, unknown>>)
    : [];

  const hazardMap = new Map<string, RiskSummary['by_hazard_type'][number]>();
  for (const z of rawZones) {
    const tipo = String(z.tipo_amenaza ?? 'otro');
    const existing = hazardMap.get(tipo) ?? {
      tipo_amenaza: tipo,
      inmuebles: 0,
      personas: 0,
      zonas: 0,
      distribucion_riesgo: { critico: 0, alto: 0, medio: 0, bajo: 0 },
    };
    const zd = (z.distribucion_riesgo as Record<string, number> | undefined) ?? {};
    existing.inmuebles += Number(z.inmuebles ?? z.properties_count ?? 0);
    existing.personas += Number(z.personas ?? 0);
    existing.zonas += 1;
    existing.distribucion_riesgo.critico += Number(zd.critico ?? 0);
    existing.distribucion_riesgo.alto += Number(zd.alto ?? 0);
    existing.distribucion_riesgo.medio += Number(zd.medio ?? 0);
    existing.distribucion_riesgo.bajo += Number(zd.bajo ?? 0);
    hazardMap.set(tipo, existing);
  }

  const byHazardType = Array.from(hazardMap.values()).sort((a, b) => b.inmuebles - a.inmuebles);

  return {
    source: 'live',
    total_properties: Number(summary.total_properties ?? 0),
    total_households: Number(summary.total_households ?? 0),
    total_people: Number(summary.total_people ?? 0),
    average_risk_score: Number(raw.average_risk_score ?? 0),
    risk_distribution: riskDistribution,
    high_risk_properties: highCount,
    medium_risk_properties: riskDistribution.medio,
    low_risk_properties: riskDistribution.bajo,
    by_hazard_type: byHazardType,
    vulnerable_populations: {
      menores_5: Number(vp.menores_5 ?? 0),
      adultos_mayores: Number(vp.adultos_mayores ?? 0),
      personas_discapacidad: Number(vp.personas_discapacidad ?? 0),
      sisben_a_households: Number(vp.sisben_a_households ?? 0),
      informal_properties: Number(vp.informal_properties ?? 0),
    },
    top_zones:
      rawZones.length > 0
        ? (rawZones as unknown as RiskSummary['top_zones'])
        : Array.isArray(raw.top_zones)
          ? (raw.top_zones as RiskSummary['top_zones'])
          : [],
  };
}

export async function fetchRainfallWarning(): Promise<RainfallWarning> {
  const raw = await fetchJson<Record<string, unknown>>(
    `${API_CONFIG.dataUrl}/api/v1/early-warning/rainfall`
  );
  if (!Array.isArray(raw.stations)) {
    throw new Error('Formato de respuesta inválido para estaciones de lluvia');
  }

  const normalized = (raw.stations as Array<Record<string, unknown>>).map((st) => {
    const alertStatus = String(st.alert_status ?? st.estado ?? 'normal').toLowerCase();
    const estado: 'normal' | 'vigilancia' | 'alerta' =
      alertStatus === 'critical' || alertStatus === 'alerta'
        ? 'alerta'
        : alertStatus === 'warning' || alertStatus === 'vigilancia'
          ? 'vigilancia'
          : 'normal';
    const zonas = Array.isArray(st.zonas_cubiertas)
      ? (st.zonas_cubiertas as string[]).join(', ')
      : String(st.zonas_cubiertas ?? '');
    return {
      id_estacion: String(st.id_estacion ?? 'EST'),
      nombre: String(st.nombre ?? 'Estación'),
      max_lluvia_mm_h: Number(st.max_lluvia_mm_h ?? 0),
      umbral_alerta_mm_h: Number(st.umbral_alerta_mm_h ?? 25),
      estado,
      zonas_cubiertas: zonas,
      zonas_en_alerta: Array.isArray(st.zonas_en_alerta) ? (st.zonas_en_alerta as RainAlertZone[]) : [],
    };
  });
  return { source: 'live', stations: normalized };
}

const SAFE_RISK_POINT_KEYS = [
  'id_inmueble',
  'id_zona',
  'nombre_zona',
  'barrio',
  'localidad',
  'tipo_amenaza',
  'nivel_amenaza',
  'fuente',
  'elemento',
  'indice_riesgo',
  'risk_score',
  'nivel_riesgo',
  'risk_level',
  'es_construccion_nueva_2026',
  'sin_visita_tecnica',
  'es_manual',
] as const;

export function sanitizeRiskPointCollection(
  collection: HazardFeatureCollection
): HazardFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: collection.features.map((feature) => {
      const rawProps = (feature.properties ?? {}) as Record<string, unknown>;
      const safeProps: Record<string, unknown> = {};
      for (const key of SAFE_RISK_POINT_KEYS) {
        if (rawProps[key] !== undefined) {
          safeProps[key] = rawProps[key];
        }
      }
      return {
        ...feature,
        properties: safeProps,
      };
    }),
  };
}

export async function fetchRiskPointsGeoJson(): Promise<{
  source: 'live';
  data: HazardFeatureCollection;
}> {
  const data = await fetchJson<HazardFeatureCollection>(
    `${API_CONFIG.dataUrl}/api/v1/geojson/risk-points`
  );
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    throw new Error('Formato GeoJSON inválido recibido del servidor');
  }
  return { source: 'live', data: sanitizeRiskPointCollection(data) };
}

/** Casas que puede ver el rol de la clave actual. */
export function fetchHouses(): Promise<HazardFeatureCollection> {
  return fetchJson<HazardFeatureCollection>(
    `${API_CONFIG.dataUrl}/api/v1/prevention-plan/properties`,
    undefined,
    10000
  );
}

/** Plan por zona: del backend o, si está apagado, del respaldo con los mismos totales. */
export async function fetchPreventionPlan(): Promise<PreventionPlan> {
  try {
    return await fetchJson<PreventionPlan>(`${API_CONFIG.dataUrl}/api/v1/prevention-plan`);
  } catch {
    const backup = await fetchJson<{ plan: PreventionPlan }>('/data/respaldo.json', undefined, 10000);
    return backup.plan;
  }
}

/** Inicia sesión con correo y contraseña; el backend emite cookies HttpOnly (access + refresh). */
export async function login(
  email: string,
  password: string
): Promise<{ user: AuthUser; role: Role } | { error: string }> {
  accessKey = '';
  try {
    const { user } = await fetchJson<{ user: { id: string; email: string; full_name: string; role: string } }>(
      `${API_CONFIG.authUrl}/api/v1/auth/login`,
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
      6000,
      false
    );
    const normalizedRole = normalizeAuthRole(user.role);
    return { user: { ...user, role: normalizedRole }, role: normalizedRole };
  } catch (error) {
    return {
      error:
        error instanceof HttpError && error.detail
          ? error.detail
          : 'No hay conexión con el servicio de autenticación.',
    };
  }
}

/** Inicia sesión como familia usando código de casa y clave familiar entregada por el equipo. */
export async function loginFamily(house: string, key: string): Promise<{ role: Role } | { error: string }> {
  const raw = `${house.trim()}:${key.trim()}`.replace(/[^\x20-\x7e]/g, '');
  accessKey = raw;
  try {
    const { rol } = await fetchJson<{ rol: Role }>(`${API_CONFIG.dataUrl}/api/v1/session`);
    return { role: rol };
  } catch (error) {
    accessKey = '';
    return {
      error:
        error instanceof HttpError && error.status === 401
          ? 'Esos datos no son correctos. Revísalos e inténtalo de nuevo.'
          : 'No hay conexión con el servidor. Enciende el backend e inténtalo de nuevo.',
    };
  }
}

/** Verifica si existe una sesión activa vía cookie HttpOnly (y rota token si expiró). */
export async function checkSession(): Promise<AuthUser | null> {
  try {
    const { user } = await fetchJson<{ user: { id: string; email: string; full_name: string; role: string } }>(
      `${API_CONFIG.authUrl}/api/v1/auth/me`,
      undefined,
      4000,
      true
    );
    return { ...user, role: normalizeAuthRole(user.role) };
  } catch {
    return null;
  }
}

/** Cierra sesión revocando tokens en Redis y limpiando las cookies HttpOnly. */
export async function logout(): Promise<void> {
  accessKey = '';
  try {
    await fetchJson<{ status: string }>(
      `${API_CONFIG.authUrl}/api/v1/auth/logout`,
      { method: 'POST' },
      4000,
      false
    );
  } catch {
    // Si el servidor no responde, igual limpiamos el estado local.
  }
}

export async function fetchPublicProperty(
  id: string
): Promise<{ property: PublicProperty } | { error: string }> {
  try {
    return {
      property: await fetchJson<PublicProperty>(
        `${API_CONFIG.dataUrl}/api/v1/public/property/${encodeURIComponent(id)}`
      ),
    };
  } catch (error) {
    return {
      error:
        error instanceof HttpError && error.status === 404
          ? `No encontramos la casa ${id}. Revisa el código.`
          : 'La consulta no está disponible ahora. Inténtalo más tarde.',
    };
  }
}

export async function requestAiRiskBrief(payload: {
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  nivel_riesgo: string;
  inmuebles: number;
  personas: number;
}): Promise<AiRiskBriefResponse> {
  const res = await fetchJson<Record<string, unknown>>(
    `${API_CONFIG.aiUrl}/api/v1/analyze/risk-brief`,
    {
      method: 'POST',
      body: JSON.stringify({
        zone_id: payload.id_zona,
        zone_name: payload.nombre_zona,
        hazard_type: payload.tipo_amenaza,
        risk_level: payload.nivel_riesgo,
        metrics: {
          properties_count: payload.inmuebles,
          total_people: payload.personas,
        },
        language: 'es',
      }),
    },
    45000
  );
  return {
    source: 'live',
    isTemplate: res.runtime_mode === 'stub',
    model: String(res.model_id ?? res.model ?? 'qvac-psy'),
    summary: String(res.summary ?? res.brief ?? 'Resumen generado por QVAC Psy.'),
    recommendations: Array.isArray(res.recommendations)
      ? (res.recommendations as Array<string | { title?: string; action?: string }>).map((rec) =>
          typeof rec === 'string' ? rec : [rec.title, rec.action].filter(Boolean).join(': ')
        )
      : [],
  };
}

export async function requestAiCraftAlert(payload: {
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  audience: string;
  channel: 'whatsapp' | 'sms' | 'email';
}): Promise<AiCraftAlertResponse> {
  const res = await fetchJson<Record<string, unknown>>(
    `${API_CONFIG.aiUrl}/api/v1/alerts/craft-message`,
    {
      method: 'POST',
      body: JSON.stringify({
        zone_id: payload.id_zona,
        hazard_type: payload.tipo_amenaza,
        severity: 'alta',
        channel: payload.channel,
        household_profile: {
          menores_5: 1,
          adultos_mayores: 1,
          personas_discapacidad: 0,
          language: 'es',
        },
        action_instructions: 'el que indica tu ficha familiar, lejos de la zona de riesgo',
      }),
    },
    45000
  );
  return {
    source: 'live',
    model: String(res.model_id ?? res.model ?? 'qvac-psy'),
    channel: payload.channel,
    audience: payload.audience,
    message: String(res.message ?? res.crafted_message ?? ''),
  };
}

export async function sendNotification(payload: {
  channel: 'email' | 'sms' | 'whatsapp';
  recipient: string;
  severity: 'baja' | 'media' | 'alta' | 'critica';
  message: string;
  subject?: string;
  metadata?: Record<string, string>;
}): Promise<{ source: 'live'; record: NotificationRecord }> {
  const res = await fetchJson<Record<string, unknown>>(
    `${API_CONFIG.notificationsUrl}/api/v1/notifications/send`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    3500
  );
  return {
    source: 'live',
    record: {
      id: String(res.id ?? res.notification_id ?? `notif-${Date.now()}`),
      channel: payload.channel,
      recipient: payload.recipient,
      severity: payload.severity,
      status: String(res.status ?? 'simulated'),
      dry_run: Boolean(res.dry_run ?? true),
      timestamp: String(res.timestamp ?? new Date().toISOString()),
      message_preview: payload.message.slice(0, 90),
    },
  };
}

export async function triggerAutoDispatch(payload: {
  zone_id?: string;
  severity?: 'baja' | 'media' | 'alta' | 'critica';
  message?: string;
  subject?: string;
  hazard_type?: string;
  limit?: number;
}): Promise<AutoDispatchSummary> {
  return fetchJson<AutoDispatchSummary>(
    `${API_CONFIG.notificationsUrl}/api/v1/notifications/auto-dispatch`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    10000
  );
}

const DATA = `${API_CONFIG.dataUrl}/api/v1`;

function send<T>(method: 'POST' | 'PUT', path: string, body: unknown = {}): Promise<T> {
  return fetchJson<T>(`${DATA}${path}`, { method, body: JSON.stringify(body) }, 5000);
}

/** El servidor entendió la petición y la rechazó: repetirla no serviría. */
export const isRejected = (error: unknown): boolean => error instanceof HttpError && error.status === 422;

export const fetchVisits = (): Promise<Visit[]> => fetchJson<Visit[]>(`${DATA}/visits`, undefined, 5000);

export const putVisit = ({ id, ...visit }: Visit): Promise<Visit> =>
  send<Visit>('PUT', `/visits/${encodeURIComponent(id)}`, {
    tipo: visit.tipo,
    objetivo: visit.objetivo,
    estado: visit.estado,
    fecha: visit.fecha,
    resultado: visit.resultado,
    nota: visit.nota,
  });

export const fetchRecords = (): Promise<RecordEntry[]> => fetchJson<RecordEntry[]>(`${DATA}/records`, undefined, 8000);

export const fetchFamilyHome = (): Promise<FamilyHome> => fetchJson<FamilyHome>(`${DATA}/family/home`, undefined, 8000);

export const fetchZoneHistory = (id: string): Promise<ZoneHistory> =>
  fetchJson<ZoneHistory>(`${DATA}/history/zone/${encodeURIComponent(id)}`, undefined, 5000);

export const fetchPropertyHistory = (id: string): Promise<PropertyHistory> =>
  fetchJson<PropertyHistory>(`${DATA}/history/property/${encodeURIComponent(id)}`, undefined, 5000);

export async function fetchFamilyKey(id: string): Promise<string | null> {
  try {
    return (await fetchJson<{ clave: string }>(`${DATA}/family/key/${encodeURIComponent(id)}`)).clave;
  } catch {
    return null;
  }
}

export const fetchReports = (): Promise<Report[]> => fetchJson<Report[]>(`${DATA}/reports`, undefined, 5000);

/** Devuelve un mensaje de error, o null si se envió. */
export async function sendReport(report: ReportDraft): Promise<string | null> {
  try {
    await send('POST', '/reports', report);
    return null;
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 0;
    if (status === 422) return 'Revisa el punto: debe estar dentro del área de Barranquilla.';
    if (status === 429) return 'Ya enviaste varios reportes. Espera unos minutos.';
    return 'No se pudo enviar. Inténtalo más tarde.';
  }
}

async function succeeds(request: Promise<unknown>): Promise<boolean> {
  try {
    await request;
    return true;
  } catch {
    return false;
  }
}

export const resolveReport = (id: string, estado: 'aprobado' | 'descartado'): Promise<boolean> =>
  succeeds(send('POST', `/reports/${encodeURIComponent(id)}/resolve`, { estado }));

export const sendAlert = (mensaje: string): Promise<boolean> => succeeds(send('POST', '/family/alert', { mensaje }));

export const fetchAlerts = (): Promise<EmergencyAlert[]> => fetchJson<EmergencyAlert[]>(`${DATA}/alerts`, undefined, 5000);

export const resolveAlert = (id: string): Promise<boolean> =>
  succeeds(send('POST', `/alerts/${encodeURIComponent(id)}/resolve`));

/** Historial de eventos y catástrofes (solo disponible para equipo/funcionarios). */
export async function fetchHistoricalEvents(idZona?: string): Promise<HistoricalEvent[]> {
  const query = idZona ? `?id_zona=${encodeURIComponent(idZona)}` : '';
  const res = await fetchJson<{ total: number; events: HistoricalEvent[] }>(
    `${API_CONFIG.dataUrl}/api/v1/historical-events${query}`,
    undefined,
    6000
  );
  return Array.isArray(res.events) ? res.events : [];
}

/** Envía una consulta a Aligeo (QVAC Psy + caché de conversación). */
export async function sendAligeoChat(payload: {
  session_id: string;
  role: 'publico' | 'campo' | 'funcionario';
  message: string;
  tool_mode: AligeoToolMode;
  target_language?: string;
  history: AligeoChatTurn[];
  context: Record<string, unknown>;
}): Promise<AligeoChatResponse> {
  return fetchJson<AligeoChatResponse>(
    `${API_CONFIG.aiUrl}/api/v1/aligeo/chat`,
    {
      method: 'POST',
      body: JSON.stringify({
        session_id: payload.session_id,
        role: payload.role,
        message: payload.message,
        tool_mode: payload.tool_mode,
        target_language: payload.target_language,
        history: payload.history.slice(-16).map((t) => ({
          role: t.role,
          content: t.content,
          tool_mode: t.tool_mode,
          timestamp: t.timestamp,
        })),
        context: payload.context,
      }),
    },
    45000
  );
}

export async function clearAligeoServerHistory(
  role: 'publico' | 'campo' | 'funcionario',
  sessionId: string
): Promise<void> {
  try {
    await fetchJson<{ cleared: boolean }>(
      `${API_CONFIG.aiUrl}/api/v1/aligeo/history/${encodeURIComponent(role)}/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
      3000
    );
  } catch {
    // Si falla el servidor, la caché local ya se limpia.
  }
}

export async function translateWithPsy(payload: {
  role: 'publico' | 'campo';
  text: string;
  target_language: string;
}): Promise<AligeoTranslateResponse> {
  return fetchJson<AligeoTranslateResponse>(
    `${API_CONFIG.aiUrl}/api/v1/aligeo/translate`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    30000
  );
}

export async function transcribeWithPsy(payload: {
  role: 'publico' | 'campo' | 'funcionario';
  language?: string;
  transcript_hint?: string;
  audio_base64?: string;
  mime_type?: string;
}): Promise<{ transcript: string; source: string }> {
  return fetchJson<{ transcript: string; source: string }>(
    `${API_CONFIG.aiUrl}/api/v1/aligeo/transcribe`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    20000
  );
}

/** Modelo predictivo de catástrofes (muestra + reportes locales), exclusivo para gestión. */
export function fetchPredictiveCatastrophes(): Promise<PredictiveCatastropheResponse> {
  return fetchJson<PredictiveCatastropheResponse>(
    `${API_CONFIG.dataUrl}/api/v1/predictive/catastrophes`,
    undefined,
    8000
  );
}

// ---- Comunidad y familias ----

export const fetchCommunity = (): Promise<CommunityBoardZone[]> => fetchJson<CommunityBoardZone[]>(`${DATA}/community`, undefined, 8000);

export const fetchCommunityZone = (id: string): Promise<CommunityZone> =>
  fetchJson<CommunityZone>(`${DATA}/community/zones/${encodeURIComponent(id)}`, undefined, 8000);

/** Devuelve un mensaje de error, o null si se registró. */
export async function sendCommunityCode(codigo: string, simulacro: boolean): Promise<string | null> {
  try {
    await send('POST', '/community/codes', { codigo, simulacro });
    return null;
  } catch (error) {
    return isRejected(error)
      ? 'Código no válido. Escríbelo así: GW ZI-04 ROJO OK'
      : 'No hay conexión con el servidor. Anótalo en papel e inténtalo después.';
  }
}

export const closeCommunityZone = (id: string): Promise<boolean> =>
  succeeds(send('POST', `/community/zones/${encodeURIComponent(id)}/close`, {}));

export const fetchAddedHouses = (): Promise<AddedHouse[]> => fetchJson<AddedHouse[]>(`${DATA}/families`, undefined, 5000);

export async function addFamily(
  body: { id_inmueble: string } | { nueva: { barrio: string; latitud: number; longitud: number } }
): Promise<FamilyAccess | { error: string }> {
  try {
    return await fetchJson<FamilyAccess>(`${DATA}/families`, { method: 'POST', body: JSON.stringify(body) }, 8000);
  } catch (error) {
    return {
      error:
        error instanceof HttpError && (error.status === 404 || error.status === 422) && typeof error.detail === 'string'
          ? error.detail
          : 'No se pudo agregar la familia. Inténtalo de nuevo.',
    };
  }
}

export const fetchEmergencies = (): Promise<ZoneEmergency[]> => fetchJson<ZoneEmergency[]>(`${DATA}/emergencies`, undefined, 5000);

/** Devuelve la zona alertada, o un mensaje de error. */
export async function raiseEmergency(id_zona: string): Promise<{ id_zona: string } | { error: string }> {
  try {
    return await send<{ id_zona: string }>('POST', '/emergencies', { id_zona });
  } catch (error) {
    return {
      error:
        error instanceof HttpError && error.status === 429
          ? 'Ya enviaste varias alertas. Si hay peligro, llama al 123.'
          : 'No se pudo enviar. Llama al 123.',
    };
  }
}

export const closeEmergency = (id: string): Promise<boolean> =>
  succeeds(send('POST', `/emergencies/${encodeURIComponent(id)}/close`));

export const setVolunteer = (activo: boolean): Promise<boolean> => succeeds(send('PUT', '/family/volunteer', { activo }));
