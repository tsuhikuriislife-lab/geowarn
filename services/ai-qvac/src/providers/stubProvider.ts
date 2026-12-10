import type { AppConfig } from '../config.js';
import type {
  CraftMessageRequest,
  CraftMessageResponse,
  QvacProviderStatus,
  QvacPsyModelInfo,
  QvacPsyProvider,
  RiskBriefRequest,
  RiskBriefResponse,
  RiskRecommendation,
} from '../types/qvac.js';

const HAZARD_LABELS_ES: Record<RiskBriefRequest['hazard_metrics']['hazard_type'], string> = {
  inundacion: 'inundación por desbordamiento',
  deslizamiento: 'deslizamiento de ladera',
  incendio_forestal: 'incendio de cobertura vegetal',
  multiamenaza: 'múltiples amenazas naturales',
};

const HAZARD_LABELS_EN: Record<RiskBriefRequest['hazard_metrics']['hazard_type'], string> = {
  inundacion: 'flooding',
  deslizamiento: 'landslide',
  incendio_forestal: 'wildfire',
  multiamenaza: 'multi-hazard risk',
};

const SEVERITY_LABELS_ES: Record<CraftMessageRequest['severity'], string> = {
  advisory: 'Aviso preventivo',
  watch: 'Vigilancia activa',
  warning: 'Alerta preventiva',
  emergency: 'Acción inmediata de protección',
};

const SEVERITY_LABELS_EN: Record<CraftMessageRequest['severity'], string> = {
  advisory: 'Preventive Advisory',
  watch: 'Active Watch',
  warning: 'Preventive Warning',
  emergency: 'Immediate Safety Action',
};

function classifyRisk(input: RiskBriefRequest): RiskBriefResponse['risk_classification'] {
  const { hazard_metrics: h, socioeconomic_metrics: s } = input;

  if (typeof h.risk_score === 'number') {
    if (h.risk_score >= 80) return 'critico';
    if (h.risk_score >= 60) return 'alto';
    if (h.risk_score >= 35) return 'moderado';
    return 'bajo';
  }

  let score = h.hazard_level === 'alta' ? 55 : h.hazard_level === 'media' ? 35 : 15;
  if (
    typeof h.rainfall_mm_h === 'number' &&
    typeof h.rainfall_threshold_mm_h === 'number' &&
    h.rainfall_mm_h >= h.rainfall_threshold_mm_h
  ) {
    score += 20;
  }
  const vulnerablePeople =
    s.children_under_5 + s.older_adults + s.people_with_disabilities;
  if (vulnerablePeople > 0) score += 15;
  if (s.sisben_a_households > 0) score += 10;
  if ((s.new_2026_builds_count ?? 0) > 0) score += 5;

  if (score >= 80) return 'critico';
  if (score >= 60) return 'alto';
  if (score >= 35) return 'moderado';
  return 'bajo';
}

function truncateSms(text: string, maxLen = 160): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 3).trimEnd()}...`;
}

export class StubQvacPsyProvider implements QvacPsyProvider {
  public readonly mode = 'stub' as const;

  constructor(private readonly config: AppConfig['qvac']) {}

  async initialize(): Promise<void> {
    // Deterministic stub requires no model weight download or GPU allocation.
  }

  async getStatus(): Promise<QvacProviderStatus> {
    return {
      mode: 'stub',
      model_id: this.config.modelId,
      model_path: this.config.modelPath,
      status: 'stub_ready',
      ready: true,
      local_inference_only: true,
      engine: 'QVAC Psy Deterministic Stub (offline simulation of QVAC Fabric)',
      fabric_backend: this.config.fabricBackend,
      turboquant_mode: this.config.turboQuantMode,
      sdk_detected: false,
      detail:
        'Running deterministic local stub mode. Set QVAC_RUNTIME_MODE=local with GGUF weights or QVAC_OPENAI_COMPAT_URL to enable real QVAC Fabric inference.',
    };
  }

  async listModels(): Promise<QvacPsyModelInfo[]> {
    return [
      {
        id: this.config.modelId,
        provider: 'tether-qvac',
        family: 'QVAC Psy',
        variant: 'BotPsy / Psy-RiskComm (stub)',
        runtime_mode: 'stub',
        status: 'stub_ready',
        ready: true,
        context_window: this.config.contextWindow,
        quantization: 'GGUF-Q4_K_M (simulated)',
        engine: 'QVAC Fabric (llama.cpp / ggml compatible)',
        fabric_backend: this.config.fabricBackend,
        turboquant_mode: this.config.turboQuantMode,
        privacy_guarantee: 'on-device-zero-cloud',
        capabilities: [
          'risk-brief-summarization',
          'empathetic-alert-crafting',
          'vulnerable-household-adaptation',
          'plain-language-translation',
          'offline-disaster-resilience',
        ],
        supported_languages: ['es', 'en'],
        model_path: this.config.modelPath,
      },
    ];
  }

  async generateRiskBrief(input: RiskBriefRequest): Promise<RiskBriefResponse> {
    const classification = classifyRisk(input);
    const zoneLabel = input.zone_name ?? input.barrio ?? input.zone_id;
    const isEs = input.language === 'es';
    const hazardLabel = isEs
      ? HAZARD_LABELS_ES[input.hazard_metrics.hazard_type]
      : HAZARD_LABELS_EN[input.hazard_metrics.hazard_type];

    const s = input.socioeconomic_metrics;
    const h = input.hazard_metrics;
    const drivers: string[] = [];
    const recommendations: RiskRecommendation[] = [];
    const dataAuditCallouts: string[] = [...input.data_quality_notes];

    if (h.hazard_level === 'alta') {
      drivers.push(
        isEs
          ? `Exposición directa en polígono de amenaza alta por ${hazardLabel}.`
          : `Direct exposure inside a high-hazard ${hazardLabel} zone.`,
      );
    }

    if (
      typeof h.rainfall_mm_h === 'number' &&
      typeof h.rainfall_threshold_mm_h === 'number' &&
      h.rainfall_mm_h >= h.rainfall_threshold_mm_h
    ) {
      drivers.push(
        isEs
          ? `Lluvia horaria (${h.rainfall_mm_h} mm/h) iguala o supera el umbral crítico (${h.rainfall_threshold_mm_h} mm/h).`
          : `Hourly rainfall (${h.rainfall_mm_h} mm/h) meets or exceeds the critical threshold (${h.rainfall_threshold_mm_h} mm/h).`,
      );
    }

    if (s.children_under_5 > 0 || s.older_adults > 0 || s.people_with_disabilities > 0) {
      drivers.push(
        isEs
          ? `Población de atención prioritaria: ${s.children_under_5} menores de 5 años, ${s.older_adults} adultos mayores y ${s.people_with_disabilities} personas con discapacidad.`
          : `Priority-care population: ${s.children_under_5} children under 5, ${s.older_adults} older adults, and ${s.people_with_disabilities} people with disabilities.`,
      );
    }

    if (s.sisben_a_households > 0 || s.sisben_b_households > 0) {
      drivers.push(
        isEs
          ? `Alta vulnerabilidad socioeconómica: ${s.sisben_a_households} hogares en SISBEN A y ${s.sisben_b_households} en SISBEN B.`
          : `Elevated socioeconomic vulnerability: ${s.sisben_a_households} SISBEN A households and ${s.sisben_b_households} SISBEN B households.`,
      );
    }

    if ((s.new_2026_builds_count ?? 0) > 0) {
      dataAuditCallouts.push(
        isEs
          ? `Se detectan ${s.new_2026_builds_count} construcciones recientes (2026) en zona de amenaza que requieren visita técnica prioritaria.`
          : `${s.new_2026_builds_count} new 2026 constructions detected in a hazard zone requiring priority technical inspection.`,
      );
    }

    if (drivers.length === 0) {
      drivers.push(
        isEs
          ? `Condiciones de amenaza ${h.hazard_level} por ${hazardLabel} con seguimiento preventivo activo.`
          : `${h.hazard_level} ${hazardLabel} hazard conditions under active preventive monitoring.`,
      );
    }

    recommendations.push({
      priority: 'immediate',
      title: isEs
        ? 'Activar comunicación preventiva sin pánico'
        : 'Activate calm preventive outreach',
      action: isEs
        ? `Enviar alertas claras y accesibles a los ${s.total_households ? `${s.total_households} ` : ''}hogares de ${zoneLabel}, priorizando contacto asistido para adultos mayores y personas con discapacidad.`
        : `Send clear, accessible alerts to households in ${zoneLabel}, prioritizing assisted outreach for older adults and people with disabilities.`,
      target_group: isEs
        ? 'Hogares con adultos mayores, menores de 5 años y discapacidad'
        : 'Households with older adults, children under 5, and disabilities',
    });

    if (h.hazard_type === 'inundacion') {
      recommendations.push({
        priority: 'short_term',
        title: isEs
          ? 'Limpieza de cauces y rutas de evacuación elevadas'
          : 'Clear waterways and verify elevated evacuation routes',
        action: isEs
          ? 'Verificar alcantarillado, despejar drenajes comunitarios y señalizar puntos de encuentro en zonas altas.'
          : 'Inspect sewerage, clear community drains, and mark high-ground meeting points.',
        target_group: isEs ? 'Comunidad ribereña y brigadas locales' : 'Riverside residents and local brigades',
      });
    } else if (h.hazard_type === 'deslizamiento') {
      recommendations.push({
        priority: 'short_term',
        title: isEs
          ? 'Inspección geotécnica de laderas y muros'
          : 'Geotechnical slope and retaining-wall inspection',
        action: isEs
          ? 'Revisar grietas en taludes, manejo de aguas lluvias y viviendas sin muro de contención.'
          : 'Inspect slope cracks, stormwater runoff, and homes without retaining walls.',
        target_group: isEs ? 'Viviendas en pendiente pronunciada' : 'Homes on steep slopes',
      });
    } else {
      recommendations.push({
        priority: 'short_term',
        title: isEs
          ? 'Franjas cortafuego y vigilancia comunitaria'
          : 'Firebreaks and community watch',
        action: isEs
          ? 'Mantener perímetros libres de material combustible y coordinar respuesta rápida con bomberos.'
          : 'Keep perimeters clear of dry fuel and coordinate rapid response with fire services.',
        target_group: isEs ? 'Viviendas cercanas a cobertura vegetal' : 'Homes bordering vegetation',
      });
    }

    recommendations.push({
      priority: 'structural',
      title: isEs
        ? 'Mitigación equitativa y acompañamiento técnico'
        : 'Equitable mitigation and technical support',
      action: isEs
        ? 'Priorizar inversión en mejoramiento estructural o reubicación concertada para hogares SISBEN A/B en riesgo alto.'
        : 'Prioritize structural retrofitting or participatory relocation support for high-risk SISBEN A/B households.',
      target_group: isEs ? 'Hogares SISBEN A y B' : 'SISBEN A & B households',
    });

    const plainLanguageSummary = isEs
      ? `La zona ${zoneLabel} (${input.zone_id}) presenta un nivel de riesgo ${classification.toUpperCase()} asociado a ${hazardLabel}. ` +
        `En el área se registran ${s.total_households ? `${s.total_households} hogares y ` : ''}${s.total_people} personas, lo que exige combinar prevención técnica con apoyo social directo. ` +
        `Una intervención temprana y coordinada reduce significativamente el impacto sobre las familias más expuestas.`
      : `Zone ${zoneLabel} (${input.zone_id}) is assessed at ${classification.toUpperCase()} risk for ${hazardLabel}. ` +
        `With ${s.total_households} households (${s.total_people} people) in the area, technical mitigation must be paired with targeted social support. ` +
        `Early, coordinated action substantially reduces harm to the most exposed families.`;

    const empathyStatement = isEs
      ? 'La prevención del riesgo protege vidas y dignidad: cada familia merece información clara, oportuna y acompañamiento sin estigmas.'
      : 'Risk prevention protects lives and dignity: every family deserves clear, timely guidance and supportive outreach without stigma.';

    return {
      model_id: this.config.modelId,
      runtime_mode: 'stub',
      zone_id: input.zone_id,
      zone_name: zoneLabel,
      language: input.language,
      risk_classification: classification,
      summary: plainLanguageSummary,
      plain_language_summary: plainLanguageSummary,
      empathy_statement: empathyStatement,
      key_vulnerability_drivers: drivers,
      recommendations,
      data_audit_callouts: dataAuditCallouts,
      provider_metadata: {
        model_id: this.config.modelId,
        runtime_mode: 'stub',
        local_inference_only: true,
        generated_at: new Date().toISOString(),
      },
    };
  }

  async craftAlertMessage(input: CraftMessageRequest): Promise<CraftMessageResponse> {
    const isEs = input.language === 'es';
    const zoneLabel = input.zone_name ?? input.barrio ?? input.zone_id;
    const hazardLabel = isEs
      ? HAZARD_LABELS_ES[input.hazard_type]
      : HAZARD_LABELS_EN[input.hazard_type];
    const severityLabel = isEs
      ? SEVERITY_LABELS_ES[input.severity]
      : SEVERITY_LABELS_EN[input.severity];
    const p = input.household_profile;

    const targetProfiles: string[] = [];
    const accessibilityNotes: string[] = [];
    const actionSteps: string[] = [];

    if (p.elderly_count > 0) {
      targetProfiles.push('elderly');
      actionSteps.push(
        isEs
          ? 'Tenga a la mano medicamentos esenciales, documentos y un teléfono cargado.'
          : 'Keep essential medications, IDs, and a charged phone within reach.',
      );
      accessibilityNotes.push(
        isEs
          ? 'Usar letra clara, frases cortas y confirmar recepción mediante llamada o red vecinal.'
          : 'Use clear wording, short sentences, and confirm receipt via phone or neighbor check-in.',
      );
    }

    if (p.children_under_5_count > 0) {
      targetProfiles.push('children_under_5');
      actionSteps.push(
        isEs
          ? 'Prepare agua potable, abrigo y artículos básicos para los niños pequeños en una mochila lista.'
          : 'Pack drinking water, warm clothing, and essential baby/child items in a ready bag.',
      );
      accessibilityNotes.push(
        isEs
          ? 'Mantener tono sereno para ayudar a las familias a tranquilizar a niños pequeños.'
          : 'Maintain a calm tone to help caregivers reassure young children.',
      );
    }

    if (p.disabilities_count > 0 || p.needs_mobility_assistance) {
      targetProfiles.push('people_with_disabilities');
      actionSteps.push(
        isEs
          ? 'Si requiere apoyo de movilidad o traslado asistido, avise de inmediato a la línea comunitaria o brigada local.'
          : 'If you need mobility or assisted transport support, notify the community line or local brigade immediately.',
      );
      accessibilityNotes.push(
        isEs
          ? 'Acompañar este texto con nota de voz (WhatsApp) o llamada directa y activar apoyo de evacuación asistida.'
          : 'Pair this text with a voice note (WhatsApp) or direct call and arrange assisted evacuation support.',
      );
    }

    if (p.sisben_group === 'A' || p.sisben_group === 'B') {
      targetProfiles.push(`sisben_${p.sisben_group.toLowerCase()}`);
    }

    if (targetProfiles.length === 0) {
      targetProfiles.push('general_household');
    }

    if (input.hazard_type === 'inundacion') {
      actionSteps.unshift(
        isEs
          ? 'Aléjese de cauces y zonas bajas; desconecte la energía si nota agua ingresando a la vivienda.'
          : 'Move away from waterways and low ground; turn off electricity if water enters the home.',
      );
    } else if (input.hazard_type === 'deslizamiento') {
      actionSteps.unshift(
        isEs
          ? 'Si observa grietas nuevas, ruidos en la ladera o caída de tierra, salga con calma hacia un lugar plano y seguro.'
          : 'If you notice new cracks, slope noises, or falling soil, move calmly to flat, safe ground.',
      );
    } else {
      actionSteps.unshift(
        isEs
          ? 'Cierre ventanas ante presencia de humo y aléjese del borde de la vegetación en dirección contraria al viento.'
          : 'Close windows if smoke is present and move away from vegetation upwind.',
      );
    }

    if (input.meeting_point) {
      actionSteps.push(
        isEs
          ? `Punto de encuentro seguro: ${input.meeting_point}.`
          : `Safe meeting point: ${input.meeting_point}.`,
      );
    }

    if (input.emergency_contact) {
      actionSteps.push(
        isEs
          ? `Línea de apoyo comunitario: ${input.emergency_contact}.`
          : `Community support line: ${input.emergency_contact}.`,
      );
    }

    if (input.channel === 'llamada') {
      accessibilityNotes.push(
        isEs
          ? 'Canal preferido es llamada telefónica; usar versión corta como guion de voz y enviar respaldo SMS si es posible.'
          : 'Preferred channel is voice call; use the short summary as a voice script and send SMS backup if possible.',
      );
    }

    const subject = isEs
      ? `[GeoWarn] ${severityLabel} en ${zoneLabel} (${hazardLabel})`
      : `[GeoWarn] ${severityLabel} in ${zoneLabel} (${hazardLabel})`;

    const intro = isEs
      ? `Hola, este es un mensaje preventivo de GeoWarn para ${zoneLabel}. Mantenga la calma: estamos monitoreando condiciones de ${hazardLabel}` +
        (typeof input.rainfall_mm_h === 'number'
          ? ` (lluvia actual: ${input.rainfall_mm_h} mm/h).`
          : '.')
      : `Hello, this is a preventive GeoWarn update for ${zoneLabel}. Please stay calm: we are monitoring ${hazardLabel} conditions` +
        (typeof input.rainfall_mm_h === 'number'
          ? ` (current rainfall: ${input.rainfall_mm_h} mm/h).`
          : '.');

    const numberedSteps = actionSteps.map((step, idx) => `${idx + 1}. ${step}`).join('\n');
    const closing = isEs
      ? 'No está solo: las brigadas locales siguen atentas para acompañarle.'
      : 'You are not alone: local brigades are monitoring and ready to assist.';

    const body = `${intro}\n\n${numberedSteps}\n\n${closing}`;

    const smsBase = isEs
      ? `GeoWarn ${severityLabel} (${zoneLabel}): Mantenga calma por ${hazardLabel}. ${actionSteps[0] ?? ''}` +
        (input.meeting_point ? ` Punto: ${input.meeting_point}.` : '')
      : `GeoWarn ${severityLabel} (${zoneLabel}): Stay calm (${hazardLabel}). ${actionSteps[0] ?? ''}` +
        (input.meeting_point ? ` Meet: ${input.meeting_point}.` : '');

    const shortSmsBody = truncateSms(smsBase, 160);
    const previewChannel: 'email' | 'sms' | 'whatsapp' =
      input.channel === 'llamada' ? 'sms' : input.channel;

    return {
      model_id: this.config.modelId,
      runtime_mode: 'stub',
      zone_id: input.zone_id,
      channel: input.channel,
      severity: input.severity,
      language: input.language,
      subject,
      message: body,
      body,
      short_sms_body: shortSmsBody,
      tone: 'calm_actionable',
      target_profiles: targetProfiles,
      action_steps: actionSteps,
      accessibility_notes: accessibilityNotes,
      notifications_payload_preview: {
        channel: previewChannel,
        subject,
        message: previewChannel === 'sms' ? shortSmsBody : body,
        severity: input.severity,
        zone_id: input.zone_id,
      },
      provider_metadata: {
        model_id: this.config.modelId,
        runtime_mode: 'stub',
        local_inference_only: true,
        generated_at: new Date().toISOString(),
      },
    };
  }

  async shutdown(): Promise<void> {
    // Nothing to release in stub mode.
  }
}
