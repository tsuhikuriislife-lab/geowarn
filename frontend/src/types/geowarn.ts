import type { Feature, FeatureCollection, Geometry } from 'geojson';

export type HazardType = 'inundacion' | 'deslizamiento' | 'incendio_forestal' | 'otro';
export type HazardLevel = 'alta' | 'media' | 'baja' | null;
export type ElementType = 'zona' | 'cauce' | 'punto_riesgo' | string;

export interface HazardProperties {
  id_zona?: string;
  nombre_zona?: string;
  tipo_amenaza?: HazardType | string;
  fuente?: string;
  localidad?: string;
  barrios?: string;
  umbral_lluvia_mm_h?: number | null;
  nivel_amenaza?: HazardLevel | string;
  elemento?: ElementType;
  // Optional enriched risk-point fields from data-processing service (non-sensitive only)
  id_inmueble?: string;
  barrio?: string;
  risk_score?: number;
  risk_level?: string;
  [key: string]: unknown;
}

export type HazardFeature = Feature<Geometry, HazardProperties>;
export type HazardFeatureCollection = FeatureCollection<Geometry, HazardProperties>;

export interface LayerFilters {
  inundacion: boolean;
  deslizamiento: boolean;
  incendio_forestal: boolean;
  cauces: boolean;
  alta: boolean;
  media: boolean;
  riskPoints: boolean;
}

export interface ValidationIssue {
  line: number;
  message: string;
  level: 'error' | 'message';
}

export interface GeoMetrics {
  featureCount: number;
  polygons: number;
  lines: number;
  points: number;
  totalAreaKm2: number;
  totalWaterwayKm: number;
  bbox: [number, number, number, number] | null;
  byHazard: {
    inundacion: number;
    deslizamiento: number;
    incendio_forestal: number;
    cauces: number;
    other: number;
  };
}

export interface ServiceHealth {
  name: string;
  url: string;
  online: boolean;
  statusText: string;
  details?: Record<string, unknown>;
}

export interface DataQualityReport {
  source: 'live';
  total_properties_raw: number;
  total_properties_cleaned: number;
  anomalies: {
    duplicate_rows: number;
    inverted_coordinates: number;
    uppercase_barrios: number;
    missing_estado_estructural: number;
    missing_material_predominante: number;
    new_builds_2026: number;
  };
}

export interface RiskTierCounts {
  critico: number;
  alto: number;
  medio: number;
  bajo: number;
}

export interface HazardTypeBreakdown {
  tipo_amenaza: string;
  inmuebles: number;
  personas: number;
  zonas: number;
  distribucion_riesgo: RiskTierCounts;
}

export interface RiskSummary {
  source: 'live';
  total_properties: number;
  total_households: number;
  total_people: number;
  average_risk_score: number;
  risk_distribution: RiskTierCounts;
  high_risk_properties: number;
  medium_risk_properties: number;
  low_risk_properties: number;
  by_hazard_type: HazardTypeBreakdown[];
  vulnerable_populations: {
    menores_5: number;
    adultos_mayores: number;
    personas_discapacidad: number;
    sisben_a_households: number;
    informal_properties: number;
  };
  top_zones: Array<{
    id_zona: string;
    nombre_zona: string;
    tipo_amenaza: string;
    avg_risk_score: number;
    properties_count: number;
    distribucion_riesgo?: RiskTierCounts;
  }>;
}

/** Hora de más lluvia de una zona que superó su umbral. */
export interface RainAlertZone {
  id_zona: string;
  lluvia_mm: number;
  umbral_mm_h: number;
  fecha_hora: string;
}

export interface RainfallWarning {
  source: 'live';
  stations: Array<{
    id_estacion: string;
    nombre: string;
    max_lluvia_mm_h: number;
    umbral_alerta_mm_h: number;
    estado: 'normal' | 'vigilancia' | 'alerta';
    zonas_cubiertas: string;
    zonas_en_alerta: RainAlertZone[];
  }>;
}

export interface AiRiskBriefResponse {
  source: 'live';
  model: string;
  summary: string;
  recommendations: string[];
}

export interface AiCraftAlertResponse {
  source: 'live';
  model: string;
  channel: string;
  audience: string;
  message: string;
}

export interface NotificationRecord {
  id: string;
  channel: 'email' | 'sms' | 'whatsapp';
  recipient: string;
  severity: string;
  status: string;
  dry_run: boolean;
  timestamp: string;
  message_preview: string;
}

export interface AutoDispatchSummary {
  broadcast_id: string;
  mode: 'zone' | 'rainfall_auto';
  zones: string[];
  severity: string;
  smtp_live: boolean;
  mailpit_ui_url: string;
  total_households_in_scope: number;
  processed: number;
  sent: number;
  skipped_habeas_data: number;
  escalated_field_visit: number;
  failed: number;
}

export interface HistoricalEvent {
  id_evento: string;
  fecha: string;
  tipo_evento: string;
  id_zona: string;
  barrio: string;
  lluvia_mm_24h: number;
  viviendas_afectadas: number;
  viviendas_destruidas: number;
  personas_afectadas: number;
  personas_heridas: number;
  atendido_por: string;
}

export type AligeoToolMode = 'auto' | 'general' | 'medpsy' | 'translatepsy' | 'decision_support';

export interface AligeoChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_mode?: AligeoToolMode;
  tool_model?: 'BotPsy' | 'MedPsy' | 'TranslatePsy';
  routed_by?: string;
  routing_reason?: string;
  guardrail_notice?: string;
  suggested_actions?: string[];
  timestamp: string;
}

export interface AligeoChatResponse {
  assistant: 'Aligeo';
  role: 'publico' | 'campo' | 'funcionario';
  tool_mode: Exclude<AligeoToolMode, 'auto'>;
  model_id: string;
  runtime_mode: 'stub' | 'local';
  reply: string;
  suggested_actions: string[];
  guardrail_notice?: string;
  session_id: string;
  cached_turns: number;
  routed_by?: string;
  router_model?: string;
  routing_reason?: string;
  provider_metadata: {
    model_id: string;
    tool_model: 'BotPsy' | 'MedPsy' | 'TranslatePsy';
    runtime_mode: 'stub' | 'local';
    local_inference_only: boolean;
    generated_at: string;
  };
}

export interface AligeoTranslateResponse {
  tool: 'TranslatePsy';
  model_id: string;
  runtime_mode: 'stub' | 'local';
  source_language: string;
  target_language: string;
  translated_text: string;
  plain_language_note: string;
}

export interface PredictiveZoneForecast {
  orden_predictivo: number;
  orden_plan_base: number;
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  localidad: string;
  nivel_zona: string;
  inmuebles: number;
  personas: number;
  vulnerables_en_critico: number;
  medida_plan_base: string;
  medida_predictiva: string;
  reubicacion_temporal_prioritaria: boolean;
  inmuebles_reubicacion_temporal: number;
  inmuebles_criticos_reubicar?: number;
  inmuebles_altos_reubicar?: number;
  inmuebles_excluidos_reubicacion?: number;
  personas_protegidas_temporal: number;
  eventos_historicos_analizados: number;
  reportes_locales_aprobados: number;
  reportes_locales_pendientes: number;
  promedio_dias_separacion: number;
  desviacion_estandar_dias: number;
  fecha_ultimo_evento: string | null;
  dias_desde_ultimo_evento: number;
  dias_estimados_siguiente: number;
  fecha_estimada_siguiente: string;
  ventana_confianza_dias: [number, number];
  probabilidad_catastrofe: number;
  probabilidad_pct: number;
  nivel_urgencia_temporal: 'inminente' | 'corto_plazo' | 'mediano_plazo' | 'estable';
  puntaje_prioridad_predictiva: number;
  recomendacion_plan: string;
  costos_referencia: {
    plan: number;
    canalizacion: number;
    casas_a_intervenir: number;
    reubicar_todo: number;
  };
}

export interface PredictiveCatastropheResponse {
  fecha_referencia: string;
  parametros_modelo: {
    dias_minimos_mitigacion: number;
    dias_ventana_inminente: number;
    horizonte_probabilidad_dias: number;
    probabilidad_umbral_reubicacion: number;
    fuentes: string[];
    regla_humanitaria: string;
  };
  resumen: {
    total_zonas: number;
    zonas_inminentes: number;
    zonas_reubicacion_temporal_prioritaria: number;
    inmuebles_reubicacion_temporal: number;
    personas_protegidas_primero: number;
    reportes_locales_incorporados: number;
  };
  zonas: PredictiveZoneForecast[];
}

export interface PredictiveViabilityResponse {
  model_id: string;
  runtime_mode: 'stub' | 'local';
  zone_id: string;
  zone_name: string;
  viabilidad_general: 'alta' | 'condicionada' | 'critica_reubicacion_inmediata';
  resumen_viabilidad: string;
  analisis_temporal: string;
  analisis_inversion_recursos: string;
  recomendaciones_viabilidad: string[];
  nota_decision: string;
}
