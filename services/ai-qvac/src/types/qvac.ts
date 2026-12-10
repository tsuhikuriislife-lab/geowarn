import { z } from 'zod';
import type { QvacFabricBackend, QvacRuntimeMode, QvacTurboQuantMode } from '../config.js';

export type QvacModelStatus =
  | 'ready'
  | 'stub_ready'
  | 'loading'
  | 'model_not_found'
  | 'degraded';

export interface QvacProviderStatus {
  mode: QvacRuntimeMode;
  model_id: string;
  model_path: string;
  status: QvacModelStatus;
  ready: boolean;
  local_inference_only: boolean;
  engine: string;
  fabric_backend: QvacFabricBackend;
  turboquant_mode: QvacTurboQuantMode;
  sdk_detected: boolean;
  openai_compat_url?: string;
  detail?: string;
}

export interface QvacPsyModelInfo {
  id: string;
  provider: 'tether-qvac';
  family: 'QVAC Psy';
  variant: string;
  runtime_mode: QvacRuntimeMode;
  status: QvacModelStatus;
  ready: boolean;
  context_window: number;
  quantization: string;
  engine: string;
  fabric_backend: QvacFabricBackend;
  turboquant_mode: QvacTurboQuantMode;
  privacy_guarantee: 'on-device-zero-cloud';
  capabilities: string[];
  supported_languages: string[];
  model_path: string;
}

// ---------------------------------------------------------------------------
// POST /api/v1/analyze/risk-brief
// ---------------------------------------------------------------------------

export const HazardTypeSchema = z.enum([
  'inundacion',
  'deslizamiento',
  'incendio_forestal',
  'multiamenaza',
]);

export const HazardLevelSchema = z.enum(['alta', 'media', 'baja']);

export const SocioeconomicMetricsSchema = z.object({
  total_properties: z.number().int().nonnegative().optional(),
  total_households: z.number().int().nonnegative().default(0),
  total_people: z.number().int().nonnegative().default(0),
  children_under_5: z.number().int().nonnegative().default(0),
  older_adults: z.number().int().nonnegative().default(0),
  people_with_disabilities: z.number().int().nonnegative().default(0),
  sisben_a_households: z.number().int().nonnegative().default(0),
  sisben_b_households: z.number().int().nonnegative().default(0),
  informal_occupancy_pct: z.number().min(0).max(100).optional(),
  no_sewerage_pct: z.number().min(0).max(100).optional(),
  new_2026_builds_count: z.number().int().nonnegative().optional(),
  poor_structural_state_count: z.number().int().nonnegative().optional(),
});

export const HazardMetricsSchema = z.object({
  hazard_type: HazardTypeSchema.default('inundacion'),
  hazard_level: HazardLevelSchema.default('alta'),
  risk_score: z.number().min(0).max(100).optional(),
  rainfall_mm_h: z.number().nonnegative().optional(),
  rainfall_threshold_mm_h: z.number().nonnegative().optional(),
  avg_river_distance_m: z.number().nonnegative().optional(),
  avg_slope_pct: z.number().nonnegative().optional(),
  historical_events_count: z.number().int().nonnegative().optional(),
});

const FlatMetricsAliasSchema = z.object({
  properties_count: z.number().int().nonnegative().optional(),
  households_count: z.number().int().nonnegative().optional(),
  total_people: z.number().int().nonnegative().optional(),
  menores_5: z.number().int().nonnegative().optional(),
  adultos_mayores: z.number().int().nonnegative().optional(),
  personas_discapacidad: z.number().int().nonnegative().optional(),
  sisben_a_b_pct: z.number().min(0).max(100).optional(),
  new_2026_builds_count: z.number().int().nonnegative().optional(),
});

const RiskBriefRawInputSchema = z.object({
  zone_id: z.string().min(1, 'zone_id is required'),
  zone_name: z.string().min(1).optional(),
  barrio: z.string().min(1).optional(),
  localidad: z.string().min(1).optional(),
  language: z.enum(['es', 'en']).default('es'),
  audience: z
    .enum(['community', 'municipal_auditor', 'emergency_responder'])
    .default('community'),
  // Flat contract aliases (docs/api-contracts.md)
  hazard_type: HazardTypeSchema.optional(),
  risk_level: z.enum(['critico', 'alto', 'alta', 'medio', 'media', 'moderado', 'bajo', 'baja']).optional(),
  metrics: FlatMetricsAliasSchema.optional(),
  // Structured nested contract
  hazard_metrics: HazardMetricsSchema.optional(),
  socioeconomic_metrics: SocioeconomicMetricsSchema.optional(),
  data_quality_notes: z.array(z.string()).default([]),
});

export interface RiskBriefRequest {
  zone_id: string;
  zone_name?: string;
  barrio?: string;
  localidad?: string;
  language: 'es' | 'en';
  audience: 'community' | 'municipal_auditor' | 'emergency_responder';
  hazard_metrics: z.infer<typeof HazardMetricsSchema>;
  socioeconomic_metrics: z.infer<typeof SocioeconomicMetricsSchema>;
  data_quality_notes: string[];
}

export const RiskBriefRequestSchema = RiskBriefRawInputSchema.transform((raw): RiskBriefRequest => {
  const mappedHazardLevel: z.infer<typeof HazardLevelSchema> =
    raw.hazard_metrics?.hazard_level ??
    (raw.risk_level === 'bajo' || raw.risk_level === 'baja'
      ? 'baja'
      : raw.risk_level === 'medio' || raw.risk_level === 'media' || raw.risk_level === 'moderado'
        ? 'media'
        : 'alta');

  const mappedRiskScore =
    raw.hazard_metrics?.risk_score ??
    (raw.risk_level === 'critico'
      ? 85
      : raw.risk_level === 'alto' || raw.risk_level === 'alta'
        ? 70
        : raw.risk_level === 'medio' || raw.risk_level === 'media' || raw.risk_level === 'moderado'
          ? 45
          : raw.risk_level === 'bajo' || raw.risk_level === 'baja'
            ? 20
            : undefined);

  const hazard_metrics = HazardMetricsSchema.parse({
    ...(raw.hazard_metrics ?? {}),
    hazard_type: raw.hazard_metrics?.hazard_type ?? raw.hazard_type ?? 'inundacion',
    hazard_level: mappedHazardLevel,
    risk_score: mappedRiskScore,
  });

  const m = raw.metrics;
  const householdsCount =
    raw.socioeconomic_metrics?.total_households ?? m?.households_count ?? 0;
  const estimatedSisbenA =
    raw.socioeconomic_metrics?.sisben_a_households ??
    (typeof m?.sisben_a_b_pct === 'number' && householdsCount > 0
      ? Math.round((householdsCount * m.sisben_a_b_pct) / 100)
      : 0);

  const socioeconomic_metrics = SocioeconomicMetricsSchema.parse({
    ...(raw.socioeconomic_metrics ?? {}),
    total_properties: raw.socioeconomic_metrics?.total_properties ?? m?.properties_count,
    total_households: householdsCount,
    total_people:
      raw.socioeconomic_metrics?.total_people ??
      m?.total_people ??
      (householdsCount > 0 ? householdsCount * 3 : 0),
    children_under_5: raw.socioeconomic_metrics?.children_under_5 ?? m?.menores_5 ?? 0,
    older_adults: raw.socioeconomic_metrics?.older_adults ?? m?.adultos_mayores ?? 0,
    people_with_disabilities:
      raw.socioeconomic_metrics?.people_with_disabilities ?? m?.personas_discapacidad ?? 0,
    sisben_a_households: estimatedSisbenA,
    new_2026_builds_count:
      raw.socioeconomic_metrics?.new_2026_builds_count ?? m?.new_2026_builds_count,
  });

  return {
    zone_id: raw.zone_id,
    zone_name: raw.zone_name,
    barrio: raw.barrio,
    localidad: raw.localidad,
    language: raw.language,
    audience: raw.audience,
    hazard_metrics,
    socioeconomic_metrics,
    data_quality_notes: raw.data_quality_notes,
  };
});

export interface RiskRecommendation {
  priority: 'immediate' | 'short_term' | 'structural';
  title: string;
  action: string;
  target_group: string;
}

export interface RiskBriefResponse {
  model_id: string;
  runtime_mode: QvacRuntimeMode;
  zone_id: string;
  zone_name: string;
  language: 'es' | 'en';
  risk_classification: 'critico' | 'alto' | 'moderado' | 'bajo';
  summary: string;
  plain_language_summary: string;
  empathy_statement: string;
  key_vulnerability_drivers: string[];
  recommendations: RiskRecommendation[];
  data_audit_callouts: string[];
  provider_metadata: {
    model_id: string;
    runtime_mode: QvacRuntimeMode;
    local_inference_only: boolean;
    generated_at: string;
  };
}

// ---------------------------------------------------------------------------
// POST /api/v1/alerts/craft-message
// ---------------------------------------------------------------------------

export const AlertSeveritySchema = z.enum(['advisory', 'watch', 'warning', 'emergency']);
const AlertSeverityInputSchema = z
  .enum(['advisory', 'watch', 'warning', 'emergency', 'baja', 'media', 'alta', 'critico'])
  .transform((val): z.infer<typeof AlertSeveritySchema> => {
    if (val === 'baja') return 'advisory';
    if (val === 'media') return 'watch';
    if (val === 'alta') return 'warning';
    if (val === 'critico') return 'emergency';
    return val;
  });

export const AlertChannelSchema = z.enum(['whatsapp', 'sms', 'email', 'llamada']);

export const HouseholdProfileSchema = z
  .object({
    household_id: z.string().optional(),
    elderly_count: z.number().int().nonnegative().optional(),
    children_under_5_count: z.number().int().nonnegative().optional(),
    disabilities_count: z.number().int().nonnegative().optional(),
    // Spanish dataset aliases (docs/api-contracts.md)
    adultos_mayores: z.number().int().nonnegative().optional(),
    menores_5: z.number().int().nonnegative().optional(),
    personas_discapacidad: z.number().int().nonnegative().optional(),
    language: z.enum(['es', 'en']).optional(),
    sisben_group: z.enum(['A', 'B', 'C', 'D', 'Sin encuesta']).optional(),
    prefers_simple_language: z.boolean().default(true),
    needs_mobility_assistance: z.boolean().default(false),
  })
  .transform((p) => ({
    household_id: p.household_id,
    elderly_count: p.elderly_count ?? p.adultos_mayores ?? 0,
    children_under_5_count: p.children_under_5_count ?? p.menores_5 ?? 0,
    disabilities_count: p.disabilities_count ?? p.personas_discapacidad ?? 0,
    language: p.language,
    sisben_group: p.sisben_group,
    prefers_simple_language: p.prefers_simple_language,
    needs_mobility_assistance: p.needs_mobility_assistance,
  }));

export const CraftMessageRequestSchema = z
  .object({
    zone_id: z.string().min(1, 'zone_id is required'),
    zone_name: z.string().min(1).optional(),
    barrio: z.string().min(1).optional(),
    hazard_type: HazardTypeSchema.default('inundacion'),
    severity: AlertSeverityInputSchema.default('warning'),
    channel: AlertChannelSchema.default('whatsapp'),
    language: z.enum(['es', 'en']).optional(),
    meeting_point: z.string().optional(),
    action_instructions: z.string().optional(),
    emergency_contact: z.string().optional(),
    rainfall_mm_h: z.number().nonnegative().optional(),
    household_profile: HouseholdProfileSchema.default({}),
  })
  .transform((raw) => ({
    ...raw,
    language: (raw.language ?? raw.household_profile.language ?? 'es') as 'es' | 'en',
    meeting_point: raw.meeting_point ?? raw.action_instructions,
  }));

export type CraftMessageRequest = z.infer<typeof CraftMessageRequestSchema>;

export interface CraftMessageResponse {
  model_id: string;
  runtime_mode: QvacRuntimeMode;
  zone_id: string;
  channel: z.infer<typeof AlertChannelSchema>;
  severity: z.infer<typeof AlertSeveritySchema>;
  language: 'es' | 'en';
  subject: string;
  message: string;
  body: string;
  short_sms_body: string;
  tone: 'calm_actionable';
  target_profiles: string[];
  action_steps: string[];
  accessibility_notes: string[];
  notifications_payload_preview: {
    channel: 'email' | 'sms' | 'whatsapp';
    subject: string;
    message: string;
    severity: z.infer<typeof AlertSeveritySchema>;
    zone_id: string;
  };
  provider_metadata: {
    model_id: string;
    runtime_mode: QvacRuntimeMode;
    local_inference_only: boolean;
    generated_at: string;
  };
}

// ---------------------------------------------------------------------------
// Aligeo Role-Aware Assistant, TranslatePsy, MedPsy & TranscribePsy (STT)
// ---------------------------------------------------------------------------

export const AligeoRoleSchema = z.enum(['publico', 'campo', 'funcionario']);
export type AligeoRole = z.infer<typeof AligeoRoleSchema>;

export const AligeoToolModeSchema = z.enum([
  'auto',
  'general',
  'medpsy',
  'translatepsy',
  'decision_support',
]);
export type AligeoToolMode = z.infer<typeof AligeoToolModeSchema>;
export type ResolvedAligeoToolMode = Exclude<AligeoToolMode, 'auto'>;

export const AligeoChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4000),
  tool_mode: AligeoToolModeSchema.optional(),
  timestamp: z.string().optional(),
});
export type AligeoChatMessage = z.infer<typeof AligeoChatMessageSchema>;

export const AligeoChatRequestSchema = z.object({
  session_id: z.string().min(1).max(120),
  role: AligeoRoleSchema,
  message: z.string().trim().min(1, 'El mensaje es obligatorio').max(2000),
  tool_mode: AligeoToolModeSchema.default('auto'),
  target_language: z.string().trim().max(40).optional(),
  history: z.array(AligeoChatMessageSchema).max(24).default([]),
  context: z.record(z.unknown()).default({}),
});
export type AligeoChatRequest = z.infer<typeof AligeoChatRequestSchema>;

export interface AligeoChatResponse {
  assistant: 'Aligeo';
  role: AligeoRole;
  tool_mode: ResolvedAligeoToolMode;
  model_id: string;
  runtime_mode: QvacRuntimeMode;
  reply: string;
  suggested_actions: string[];
  guardrail_notice?: string;
  session_id: string;
  cached_turns: number;
  routed_by?: 'lightweight-llm' | 'lightweight-classifier' | 'explicit-tool';
  router_model?: string;
  routing_reason?: string;
  provider_metadata: {
    model_id: string;
    tool_model: 'BotPsy' | 'MedPsy' | 'TranslatePsy';
    runtime_mode: QvacRuntimeMode;
    local_inference_only: boolean;
    generated_at: string;
  };
}

export const AligeoTranslateRequestSchema = z.object({
  role: z.enum(['publico', 'campo']),
  text: z.string().trim().min(1, 'El texto a traducir es obligatorio').max(3000),
  source_language: z.string().trim().default('auto'),
  target_language: z.string().trim().min(2).max(40),
});
export type AligeoTranslateRequest = z.infer<typeof AligeoTranslateRequestSchema>;

export interface AligeoTranslateResponse {
  tool: 'TranslatePsy';
  model_id: string;
  runtime_mode: QvacRuntimeMode;
  source_language: string;
  target_language: string;
  translated_text: string;
  plain_language_note: string;
}

export const AligeoTranscribeRequestSchema = z.object({
  role: AligeoRoleSchema,
  language: z.string().trim().default('es-CO'),
  transcript_hint: z.string().trim().max(2000).optional(),
  audio_base64: z.string().max(4_000_000).optional(),
  mime_type: z.string().trim().max(80).optional(),
});
export type AligeoTranscribeRequest = z.infer<typeof AligeoTranscribeRequestSchema>;

export interface AligeoTranscribeResponse {
  tool: 'TranscribePsy';
  model_id: string;
  runtime_mode: QvacRuntimeMode;
  language: string;
  transcript: string;
  source: 'qvac-transcribepsy' | 'client-speech-fallback';
}

// ---------------------------------------------------------------------------
// POST /api/v1/analyze/predictive-viability
// ---------------------------------------------------------------------------

export const PredictiveViabilityRequestSchema = z.object({
  zone_id: z.string().min(1, 'zone_id is required'),
  zone_name: z.string().min(1),
  hazard_type: z.string().min(1),
  zone_level: z.string().min(1),
  mean_interval_days: z.number().nonnegative(),
  std_interval_days: z.number().nonnegative(),
  days_since_last_event: z.number().nonnegative(),
  estimated_days_remaining: z.number().nonnegative(),
  estimated_next_date: z.string().optional(),
  catastrophe_probability: z.number().min(0).max(1),
  recommended_measure: z.string().min(1),
  temporary_relocation_priority: z.boolean().default(false),
  houses_to_relocate_temporarily: z.number().int().nonnegative().default(0),
  people_protected_first: z.number().int().nonnegative().default(0),
  vulnerable_in_critical: z.number().int().nonnegative().default(0),
  local_approved_reports: z.number().int().nonnegative().default(0),
  local_pending_reports: z.number().int().nonnegative().default(0),
  plan_cost_cop: z.number().nonnegative().optional(),
  relocate_all_cost_cop: z.number().nonnegative().optional(),
});
export type PredictiveViabilityRequest = z.infer<typeof PredictiveViabilityRequestSchema>;

export interface PredictiveViabilityResponse {
  model_id: string;
  runtime_mode: QvacRuntimeMode;
  zone_id: string;
  zone_name: string;
  viabilidad_general: 'alta' | 'condicionada' | 'critica_reubicacion_inmediata';
  resumen_viabilidad: string;
  analisis_temporal: string;
  analisis_inversion_recursos: string;
  recomendaciones_viabilidad: string[];
  nota_decision: string;
  provider_metadata: {
    model_id: string;
    runtime_mode: QvacRuntimeMode;
    local_inference_only: boolean;
    generated_at: string;
  };
}

// ---------------------------------------------------------------------------
// QvacPsyProvider Interface
// ---------------------------------------------------------------------------

export interface QvacPsyProvider {
  readonly mode: QvacRuntimeMode;
  initialize(): Promise<void>;
  getStatus(): Promise<QvacProviderStatus>;
  listModels(): Promise<QvacPsyModelInfo[]>;
  generateRiskBrief(input: RiskBriefRequest): Promise<RiskBriefResponse>;
  craftAlertMessage(input: CraftMessageRequest): Promise<CraftMessageResponse>;
  chatWithAligeo(input: AligeoChatRequest): Promise<AligeoChatResponse>;
  translateWithPsy(input: AligeoTranslateRequest): Promise<AligeoTranslateResponse>;
  analyzePredictiveViability(
    input: PredictiveViabilityRequest,
  ): Promise<PredictiveViabilityResponse>;
  shutdown(): Promise<void>;
}
