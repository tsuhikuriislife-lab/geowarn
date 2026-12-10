import type {
  AiCraftAlertResponse,
  AiRiskBriefResponse,
  AutoDispatchSummary,
  DataQualityReport,
  HazardFeatureCollection,
  NotificationRecord,
  RainfallWarning,
  RiskSummary,
  ServiceHealth,
} from '../types/geowarn';

export const API_CONFIG = {
  dataUrl: (import.meta.env.VITE_DATA_API_URL || 'http://localhost:8001').replace(/\/+$/, ''),
  aiUrl: (import.meta.env.VITE_AI_API_URL || 'http://localhost:8002').replace(/\/+$/, ''),
  notificationsUrl: (
    import.meta.env.VITE_NOTIFICATIONS_API_URL || 'http://localhost:8003'
  ).replace(/\/+$/, ''),
};

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 2500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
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
  top_zones: [
    {
      id_zona: 'ZI-01',
      nombre_zona: 'Inundación San Isidro - La Esperanza',
      tipo_amenaza: 'inundacion',
      avg_risk_score: 78.4,
      properties_count: 84,
    },
    {
      id_zona: 'ZD-01',
      nombre_zona: 'Ladera Alto Bonito',
      tipo_amenaza: 'deslizamiento',
      avg_risk_score: 74.9,
      properties_count: 72,
    },
    {
      id_zona: 'ZI-05',
      nombre_zona: 'Inundación Villa Paraíso - El Porvenir',
      tipo_amenaza: 'inundacion',
      avg_risk_score: 71.2,
      properties_count: 68,
    },
    {
      id_zona: 'ZF-01',
      nombre_zona: 'Cobertura vegetal Villa Linda',
      tipo_amenaza: 'incendio_forestal',
      avg_risk_score: 64.5,
      properties_count: 51,
    },
  ],
};

export const FALLBACK_RAINFALL: RainfallWarning = {
  source: 'fallback',
  stations: [
    {
      id_estacion: 'EST-01',
      nombre: 'Estación Suroriente',
      max_lluvia_mm_h: 29.4,
      umbral_alerta_mm_h: 25,
      estado: 'alerta',
      zonas_cubiertas: 'ZI-01, ZI-04, ZD-01',
    },
    {
      id_estacion: 'EST-02',
      nombre: 'Estación Centro',
      max_lluvia_mm_h: 24.8,
      umbral_alerta_mm_h: 30,
      estado: 'vigilancia',
      zonas_cubiertas: 'ZI-02, ZI-03',
    },
    {
      id_estacion: 'EST-03',
      nombre: 'Estación Ladera Occidente',
      max_lluvia_mm_h: 19.2,
      umbral_alerta_mm_h: 28,
      estado: 'normal',
      zonas_cubiertas: 'ZD-02, ZD-03, ZD-04',
    },
    {
      id_estacion: 'EST-04',
      nombre: 'Estación Ribera Norte',
      max_lluvia_mm_h: 26.1,
      umbral_alerta_mm_h: 25,
      estado: 'alerta',
      zonas_cubiertas: 'ZI-06, ZI-07',
    },
  ],
};

export const FALLBACK_RISK_POINTS: HazardFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        id_inmueble: 'INM-00014',
        id_zona: 'ZI-01',
        nombre_zona: 'Inundación San Isidro - La Esperanza',
        barrio: 'San Isidro',
        tipo_amenaza: 'inundacion',
        nivel_amenaza: 'alta',
        elemento: 'punto_riesgo',
        risk_score: 86,
        risk_level: 'alto',
        num_personas: 7,
        grupo_sisben: 'A',
      },
      geometry: { type: 'Point', coordinates: [-74.7765, 10.9655] },
    },
    {
      type: 'Feature',
      properties: {
        id_inmueble: 'INM-00208',
        id_zona: 'ZD-01',
        nombre_zona: 'Ladera Alto Bonito',
        barrio: 'Alto Bonito',
        tipo_amenaza: 'deslizamiento',
        nivel_amenaza: 'alta',
        elemento: 'punto_riesgo',
        risk_score: 81,
        risk_level: 'alto',
        num_personas: 5,
        grupo_sisben: 'A',
      },
      geometry: { type: 'Point', coordinates: [-74.8215, 10.9785] },
    },
    {
      type: 'Feature',
      properties: {
        id_inmueble: 'INM-00419',
        id_zona: 'ZF-01',
        nombre_zona: 'Cobertura vegetal Villa Linda',
        barrio: 'Villa Linda',
        tipo_amenaza: 'incendio_forestal',
        nivel_amenaza: 'media',
        elemento: 'punto_riesgo',
        risk_score: 58,
        risk_level: 'medio',
        num_personas: 4,
        grupo_sisben: 'B',
      },
      geometry: { type: 'Point', coordinates: [-74.805, 11.008] },
    },
  ],
};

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
    const raw = await fetchJson<Record<string, unknown>>(
      `${API_CONFIG.dataUrl}/api/v1/early-warning/rainfall`
    );
    if (Array.isArray(raw.stations)) {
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
        };
      });
      return { source: 'live', stations: normalized };
    }
    return FALLBACK_RAINFALL;
  } catch {
    return FALLBACK_RAINFALL;
  }
}

export async function fetchRiskPointsGeoJson(): Promise<{
  source: 'live' | 'fallback';
  data: HazardFeatureCollection;
}> {
  try {
    const data = await fetchJson<HazardFeatureCollection>(
      `${API_CONFIG.dataUrl}/api/v1/geojson/risk-points`
    );
    if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
      return { source: 'live', data };
    }
    return { source: 'fallback', data: FALLBACK_RISK_POINTS };
  } catch {
    return { source: 'fallback', data: FALLBACK_RISK_POINTS };
  }
}

export async function requestAiRiskBrief(payload: {
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  nivel_amenaza: string;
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
          risk_level: payload.nivel_amenaza === 'alta' ? 'critico' : payload.nivel_amenaza || 'alto',
          metrics: {
            properties_count: 65,
            households_count: 88,
            menores_5: 24,
            adultos_mayores: 19,
            personas_discapacidad: 6,
            sisben_a_b_pct: 78.5,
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
      summary: `Zona ${payload.id_zona} (${payload.nombre_zona}) presenta amenaza ${payload.nivel_amenaza || 'alta'} por ${payload.tipo_amenaza}. Se priorizan hogares SISBEN A/B, personas mayores y construcciones recientes de 2026 sin visita técnica.`,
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
