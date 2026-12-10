import type {
  AiCraftAlertResponse,
  AiRiskBriefResponse,
  DataQualityReport,
  HazardFeatureCollection,
  NotificationRecord,
  RainfallWarning,
  RiskSummary,
  ServiceHealth,
} from '../types/geowarn';
import type { PreventionPlan, PublicProperty, Role } from '../types/plan';

export const API_CONFIG = {
  dataUrl: (import.meta.env.VITE_DATA_API_URL || 'http://localhost:8001').replace(/\/+$/, ''),
  aiUrl: (import.meta.env.VITE_AI_API_URL || 'http://localhost:8002').replace(/\/+$/, ''),
  notificationsUrl: (
    import.meta.env.VITE_NOTIFICATIONS_API_URL || 'http://localhost:8003'
  ).replace(/\/+$/, ''),
};

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

// Solo en memoria de esta pestaña; se envía únicamente al servicio de datos.
let accessKey = '';

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 2500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(accessKey && url.startsWith(`${API_CONFIG.dataUrl}/`) ? { 'X-GeoWarn-Key': accessKey } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new HttpError(response.status);
    }
    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export const FALLBACK_DATA_QUALITY: DataQualityReport = {
  source: 'fallback',
  total_properties_raw: 915,
  total_properties_cleaned: 910,
  anomalies: {
    duplicate_rows: 5,
    inverted_coordinates: 3,
    uppercase_barrios: 6,
    missing_estado_estructural: 22,
    missing_material_predominante: 15,
    new_builds_2026: 41,
  },
};

export const FALLBACK_RISK_SUMMARY: RiskSummary = {
  source: 'fallback',
  total_properties: 910,
  total_households: 1220,
  total_people: 4560,
  average_risk_score: 59.28,
  risk_distribution: {
    critico: 78,
    alto: 515,
    medio: 305,
    bajo: 12,
  },
  high_risk_properties: 593,
  medium_risk_properties: 305,
  low_risk_properties: 12,
  by_hazard_type: [
    {
      tipo_amenaza: 'inundacion',
      inmuebles: 480,
      personas: 2498,
      zonas: 7,
      distribucion_riesgo: { critico: 42, alto: 278, medio: 153, bajo: 7 },
    },
    {
      tipo_amenaza: 'deslizamiento',
      inmuebles: 340,
      personas: 1632,
      zonas: 5,
      distribucion_riesgo: { critico: 34, alto: 203, medio: 101, bajo: 2 },
    },
    {
      tipo_amenaza: 'incendio_forestal',
      inmuebles: 90,
      personas: 430,
      zonas: 2,
      distribucion_riesgo: { critico: 2, alto: 34, medio: 51, bajo: 3 },
    },
  ],
  vulnerable_populations: {
    menores_5: 865,
    adultos_mayores: 431,
    personas_discapacidad: 85,
    sisben_a_households: 373,
    informal_properties: 380,
  },
  top_zones: [],
};

let backup: Promise<{ plan: PreventionPlan; stations: Array<Record<string, unknown>> }> | null = null;

/** Totales reales exportados del backend, para cuando está apagado. */
function fetchBackup() {
  backup ??= fetchJson<{ plan: PreventionPlan; stations: Array<Record<string, unknown>> }>(
    '/data/respaldo.json',
    undefined,
    10000
  ).catch((error) => {
    backup = null;
    throw error;
  });
  return backup;
}

export async function checkAllServicesHealth(): Promise<ServiceHealth[]> {
  const targets = [
    { name: 'Data Processing (PySpark)', url: API_CONFIG.dataUrl },
    { name: 'AI QVAC Psy', url: API_CONFIG.aiUrl },
    { name: 'Notifications (Email/SMS/WA)', url: API_CONFIG.notificationsUrl },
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
          statusText: 'offline (sample preview)',
        };
      }
    })
  );
}

export async function fetchDataQuality(): Promise<DataQualityReport> {
  try {
    const raw = await fetchJson<Record<string, unknown>>(
      `${API_CONFIG.dataUrl}/api/v1/audit/data-quality`
    );
    const anomalies = (raw.anomalies as Record<string, number> | undefined) ?? {};
    return {
      source: 'live',
      total_properties_raw: Number(raw.total_raw_records ?? raw.total_properties_raw ?? 915),
      total_properties_cleaned: Number(
        raw.total_cleaned_records ?? raw.total_properties_cleaned ?? 910
      ),
      anomalies: {
        duplicate_rows: Number(
          anomalies.duplicate_rows_removed ?? anomalies.duplicate_rows ?? 5
        ),
        inverted_coordinates: Number(
          anomalies.swapped_coordinates_fixed ?? anomalies.inverted_coordinates ?? 3
        ),
        uppercase_barrios: Number(
          anomalies.uppercase_barrios_normalized ?? anomalies.uppercase_barrios ?? 6
        ),
        missing_estado_estructural: Number(anomalies.missing_estado_estructural ?? 22),
        missing_material_predominante: Number(anomalies.missing_material_predominante ?? 15),
        new_builds_2026: Number(
          anomalies.new_constructions_2026 ?? anomalies.new_builds_2026 ?? 41
        ),
      },
    };
  } catch {
    return FALLBACK_DATA_QUALITY;
  }
}

export async function fetchRiskSummary(): Promise<RiskSummary> {
  try {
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
      critico: Number(dist.critico ?? FALLBACK_RISK_SUMMARY.risk_distribution.critico),
      alto: Number(dist.alto ?? FALLBACK_RISK_SUMMARY.risk_distribution.alto),
      medio: Number(dist.medio ?? FALLBACK_RISK_SUMMARY.risk_distribution.medio),
      bajo: Number(dist.bajo ?? FALLBACK_RISK_SUMMARY.risk_distribution.bajo),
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

    const byHazardType =
      hazardMap.size > 0
        ? Array.from(hazardMap.values()).sort((a, b) => b.inmuebles - a.inmuebles)
        : FALLBACK_RISK_SUMMARY.by_hazard_type;

    return {
      source: 'live',
      total_properties: Number(summary.total_properties ?? FALLBACK_RISK_SUMMARY.total_properties),
      total_households: Number(summary.total_households ?? FALLBACK_RISK_SUMMARY.total_households),
      total_people: Number(summary.total_people ?? FALLBACK_RISK_SUMMARY.total_people),
      average_risk_score: Number(
        raw.average_risk_score ?? FALLBACK_RISK_SUMMARY.average_risk_score
      ),
      risk_distribution: riskDistribution,
      high_risk_properties: highCount,
      medium_risk_properties: riskDistribution.medio,
      low_risk_properties: riskDistribution.bajo,
      by_hazard_type: byHazardType,
      vulnerable_populations: {
        menores_5: Number(vp.menores_5 ?? FALLBACK_RISK_SUMMARY.vulnerable_populations.menores_5),
        adultos_mayores: Number(
          vp.adultos_mayores ?? FALLBACK_RISK_SUMMARY.vulnerable_populations.adultos_mayores
        ),
        personas_discapacidad: Number(
          vp.personas_discapacidad ??
            FALLBACK_RISK_SUMMARY.vulnerable_populations.personas_discapacidad
        ),
        sisben_a_households: Number(
          vp.sisben_a_households ?? FALLBACK_RISK_SUMMARY.vulnerable_populations.sisben_a_households
        ),
        informal_properties: Number(
          vp.informal_properties ?? FALLBACK_RISK_SUMMARY.vulnerable_populations.informal_properties
        ),
      },
      top_zones:
        rawZones.length > 0
          ? (rawZones as unknown as RiskSummary['top_zones'])
          : Array.isArray(raw.top_zones)
            ? (raw.top_zones as RiskSummary['top_zones'])
            : FALLBACK_RISK_SUMMARY.top_zones,
    };
  } catch {
    return FALLBACK_RISK_SUMMARY;
  }
}

export async function fetchRainfallWarning(): Promise<RainfallWarning> {
  try {
    const raw = await fetchJson<{ stations: Array<Record<string, unknown>> }>(
      `${API_CONFIG.dataUrl}/api/v1/early-warning/rainfall`
    );
    return { source: 'live', stations: raw.stations.map(toStation) };
  } catch {
    return { source: 'fallback', stations: (await fetchBackup()).stations.map(toStation) };
  }
}

function toStation(st: Record<string, unknown>): RainfallWarning['stations'][number] {
  const status = String(st.alert_status ?? 'normal');
  return {
    id_estacion: String(st.id_estacion),
    nombre: String(st.nombre),
    max_lluvia_mm_h: Number(st.max_lluvia_mm_h ?? 0),
    umbral_alerta_mm_h: Number(st.umbral_alerta_mm_h ?? 0),
    estado: status === 'critical' ? 'alerta' : status === 'warning' ? 'vigilancia' : 'normal',
    zonas_cubiertas: Array.isArray(st.zonas_cubiertas) ? st.zonas_cubiertas.join(', ') : '',
  };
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
    return (await fetchBackup()).plan;
  }
}

/** Devuelve el rol de la clave, o un error legible. */
export async function login(key: string): Promise<{ role: Role } | { error: string }> {
  accessKey = key;
  try {
    const { rol } = await fetchJson<{ rol: Role }>(`${API_CONFIG.dataUrl}/api/v1/session`);
    return { role: rol };
  } catch (error) {
    accessKey = '';
    return {
      error:
        error instanceof HttpError && error.status === 401
          ? 'Esa clave no es válida.'
          : 'No hay conexión con el servidor. Enciende el backend e inténtalo de nuevo.',
    };
  }
}

export function logout(): void {
  accessKey = '';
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
  try {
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
      4000
    );
    return {
      source: 'live',
      model: String(res.model_id ?? res.model ?? 'qvac-psy'),
      summary: String(res.summary ?? res.brief ?? 'Resumen generado por QVAC Psy.'),
      recommendations: Array.isArray(res.recommendations)
        ? (res.recommendations as string[])
        : [],
    };
  } catch {
    return {
      source: 'fallback',
      model: 'qvac-psy (preview)',
      summary: `Zona ${payload.id_zona} (${payload.nombre_zona}) tiene riesgo ${payload.nivel_riesgo} por ${payload.tipo_amenaza}. Se priorizan hogares SISBEN A/B, personas mayores y construcciones recientes de 2026 sin visita técnica.`,
      recommendations: [
        'Programar visita técnica preventiva en viviendas construidas en 2026 dentro del polígono de amenaza alta.',
        'Activar ruta de alerta temprana comunitaria por WhatsApp y SMS con instrucciones claras de evacuación.',
        'Evaluar costo-beneficio entre mitigación estructural (drenaje/muro) y reubicación prioritaria.',
      ],
    };
  }
}

export async function requestAiCraftAlert(payload: {
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  audience: string;
  channel: 'whatsapp' | 'sms' | 'email';
}): Promise<AiCraftAlertResponse> {
  try {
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
          action_instructions: `Desplazarse con calma al punto de encuentro comunitario de ${payload.nombre_zona}.`,
        }),
      },
      4000
    );
    return {
      source: 'live',
      model: String(res.model_id ?? res.model ?? 'qvac-psy'),
      channel: payload.channel,
      audience: payload.audience,
      message: String(res.message ?? res.crafted_message ?? ''),
    };
  } catch {
    return {
      source: 'fallback',
      model: 'qvac-psy (preview)',
      channel: payload.channel,
      audience: payload.audience,
      message: `[GeoWarn Preventivo] Hola vecino/a de ${payload.nombre_zona} (${payload.id_zona}). Se pronostica incremento de riesgo por ${payload.tipo_amenaza}. Mantén la calma: ten listos documentos, medicamentos y apoya a ${payload.audience}. Si el agua o terreno cambia, dirígete al punto de encuentro comunitario.`,
    };
  }
}

export async function sendNotification(payload: {
  channel: 'email' | 'sms' | 'whatsapp';
  recipient: string;
  severity: 'baja' | 'media' | 'alta' | 'critica';
  message: string;
  subject?: string;
  metadata?: Record<string, string>;
}): Promise<{ source: 'live' | 'fallback'; record: NotificationRecord }> {
  try {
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
  } catch {
    return {
      source: 'fallback',
      record: {
        id: `preview-${Date.now()}`,
        channel: payload.channel,
        recipient: payload.recipient,
        severity: payload.severity,
        status: 'simulated (dry-run preview)',
        dry_run: true,
        timestamp: new Date().toISOString(),
        message_preview: payload.message.slice(0, 90),
      },
    };
  }
}
