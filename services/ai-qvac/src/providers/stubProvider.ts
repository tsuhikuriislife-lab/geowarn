import type { AppConfig } from '../config.js';
import type {
  AligeoChatRequest,
  AligeoChatResponse,
  AligeoTranslateRequest,
  AligeoTranslateResponse,
  CraftMessageRequest,
  CraftMessageResponse,
  PredictiveViabilityRequest,
  PredictiveViabilityResponse,
  QvacProviderStatus,
  QvacPsyModelInfo,
  QvacPsyProvider,
  RiskBriefRequest,
  RiskBriefResponse,
  RiskRecommendation,
} from '../types/qvac.js';
import {
  evaluateAligeoGuardrails,
  resolveToolModel,
  sanitizeContextForRole,
} from './aligeoGuardrails.js';
import { routeAligeoIntent } from './aligeoRouter.js';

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

  async chatWithAligeo(input: AligeoChatRequest): Promise<AligeoChatResponse> {
    const route = await routeAligeoIntent(input, this.config);
    const routedInput = {
      ...input,
      tool_mode: route.tool_mode,
      target_language: route.target_language ?? input.target_language,
    };
    const guardrail = evaluateAligeoGuardrails(routedInput);
    const now = new Date().toISOString();

    if (!guardrail.allowed) {
      return {
        assistant: 'Aligeo',
        role: input.role,
        tool_mode: guardrail.effectiveToolMode,
        model_id: this.config.modelId,
        runtime_mode: 'stub',
        reply: guardrail.refusalReply ?? 'Consulta fuera del alcance permitido para tu vista.',
        suggested_actions: [],
        guardrail_notice: guardrail.guardrailNotice,
        session_id: input.session_id,
        cached_turns: input.history.length,
        routed_by: route.routed_by,
        router_model: route.router_model,
        routing_reason: route.reason,
        provider_metadata: {
          model_id: this.config.modelId,
          tool_model: guardrail.toolModel,
          runtime_mode: 'stub',
          local_inference_only: true,
          generated_at: now,
        },
      };
    }

    const effectiveMode = guardrail.effectiveToolMode;
    const safeCtx = sanitizeContextForRole(input.role, input.context);
    const msg = input.message.toLowerCase();
    const priorNote =
      input.history.length > 0
        ? ` (Continuando el contexto de tus ${input.history.length} mensajes previos en caché.)`
        : '';

    let reply = '';
    let suggestedActions: string[] = [];
    let guardrailNotice: string | undefined;

    if (effectiveMode === 'translatepsy') {
      const translated = await this.translateWithPsy({
        role: input.role === 'campo' ? 'campo' : 'publico',
        text: input.message,
        source_language: 'auto',
        target_language: routedInput.target_language || 'en',
      });
      reply = `🌐 **TranslatePsy (${translated.target_language}):**\n${translated.translated_text}\n\n_${translated.plain_language_note}_`;
      suggestedActions = ['Traducir otro mensaje', 'Volver al modo general'];
    } else if (effectiveMode === 'medpsy') {
      if (msg.includes('herida') || msg.includes('sangr') || msg.includes('golpe')) {
        reply =
          '🩺 **MedPsy — Primeros auxilios (heridas/golpes):**\n1. Mantén la calma y lava tus manos o usa guantes si hay.\n2. Presiona la herida suavemente con gasa o tela limpia durante 5-10 minutos.\n3. No retires objetos incrustados ni apliques sustancias caseras.\n4. Si el sangrado no cede, hay mareo o fractura, llama de inmediato al **123** o línea **144**.' +
          priorNote;
      } else if (msg.includes('humo') || msg.includes('respir') || msg.includes('asma')) {
        reply =
          '🩺 **MedPsy — Inhalación de humo o dificultad respiratoria:**\n1. Aléjate del humo hacia un lugar ventilado y cubre nariz y boca con un paño húmedo.\n2. Si la persona usa inhalador, ayúdale a tenerlo a mano y siéntala erguida.\n3. Ante labios morados, silbido fuerte o confusión, llama de inmediato al **123**.' +
          priorNote;
      } else {
        reply =
          '🩺 **MedPsy — Orientación médica preventiva:**\nEstoy listo para darte primeros auxilios calmados en caso de emergencia (heridas, agua contaminada, hipotermia, inhalación de humo, crisis de ansiedad o manejo de medicamentos/oxígeno para adultos mayores y personas con discapacidad). Cuéntame qué síntoma o situación ocurre.\n\n⚠️ *Orientación inicial de primeros auxilios; ante urgencia vital llama al **123** o **144**.*' +
          priorNote;
      }
      suggestedActions = [
        '¿Qué hacer ante crisis de ansiedad o pánico?',
        'Cuidados de medicamentos en evacuación',
      ];
    } else if (input.role === 'funcionario') {
      const zone = safeCtx.selected_zone as Record<string, unknown> | undefined;
      const hist = Array.isArray(safeCtx.historical_events)
        ? (safeCtx.historical_events as Array<Record<string, unknown>>)
        : [];
      const rain = Array.isArray(safeCtx.rainfall_stations)
        ? (safeCtx.rainfall_stations as Array<Record<string, unknown>>)
        : [];

      if (effectiveMode === 'decision_support' || /decisi[oó]n|evacuar|activar|aprobar|priorizar/.test(msg)) {
        const alertStations = rain.filter((s) => s.estado !== 'normal');
        reply =
          `🧭 **Apoyo a la decisión (sin emitir orden automática):**\n` +
          `Para evaluar esta situación, ten en cuenta las siguientes variables actuales:\n` +
          `• **Zona en foco:** ${zone ? `${String(zone.id_zona ?? '')} · ${String(zone.nombre_zona ?? '')} (${String(zone.nivel_zona ?? 'N/D')})` : 'ninguna zona seleccionada en el mapa'}.\n` +
          `• **Estaciones pluviométricas fuera de normal:** ${alertStations.length} (${alertStations.map((s) => `${String(s.id_estacion)}: ${String(s.max_lluvia_mm_h)}/${String(s.umbral_alerta_mm_h)} mm/h`).join('; ') || 'todas en rango normal'}).\n` +
          `• **Eventos históricos registrados en contexto:** ${hist.length} registros.\n` +
          `• **Criterios a ponderar:** población vulnerable (menores <5, adultos mayores, discapacidad), construcciones 2026 sin visita técnica y capacidad de albergue/ruta.\n\n` +
          `⚖️ *Aligeo te entrega variables y escenarios de apoyo; la decisión operativa final corresponde exclusivamente al funcionario.*` +
          priorNote;
        guardrailNotice =
          'Apoyo a la decisión: Aligeo no toma ni impone decisiones por sí solo.';
      } else if (/hist[oó]r|cat[aá]strof|evento/.test(msg)) {
        const sample = hist.slice(0, 3).map(
          (e) =>
            `• ${String(e.fecha ?? '')} · **${String(e.tipo_evento ?? '')}** en ${String(e.barrio ?? e.id_zona ?? '')} (${String(e.viviendas_afectadas ?? 0)} viviendas afectadas, ${String(e.lluvia_mm_24h ?? 0)} mm/24h)`,
        );
        reply =
          `📚 **Historial de catástrofes:**\nHay **${hist.length}** eventos relevantes en tu contexto actual.` +
          (sample.length ? `\n${sample.join('\n')}` : '\nIndícame una zona (ej. ZI-01) para filtrar su historial.') +
          priorNote;
      } else {
        reply =
          `👋 Hola, soy **Aligeo (Vista Funcionario)**. Puedo ayudarte a:\n` +
          `1. **Navegar GeoWarn:** pestañas *Zonas*, *Plan* (prioridad y costos), *Casas* (910 inmuebles con filtros) y *Datos* (auditoría PySpark, lluvia, QVAC Psy y Mailpit).\n` +
          `2. **Consultar inmuebles, zonas e historial de catástrofes** (140 eventos 2015-2026).\n` +
          `3. **Apoyo a decisiones:** analizar variables de alerta y pros/contras sin decidir por ti.` +
          priorNote;
      }
      suggestedActions = [
        'Muéstrame variables para decidir sobre la zona actual',
        '¿Qué eventos históricos hay en esta zona?',
        '¿Cómo navego por la pestaña Datos?',
      ];
    } else if (input.role === 'campo') {
      const selectedHouse = safeCtx.selected_house as Record<string, unknown> | undefined;
      if (/discapacid|movilidad|silla|sord|cieg|autis/.test(msg)) {
        reply =
          `♿ **Guía de atención a personas con discapacidad en campo:**\n` +
          `• **Movilidad reducida:** verifica ancho de salida, escalones sin rampa y coordina apoyo de traslado antes de lluvias fuertes.\n` +
          `• **Discapacidad visual:** descríbete por nombre y explica cada paso de la ruta segura con referencias táctiles.\n` +
          `• **Discapacidad auditiva:** usa frases escritas cortas, señas claras o alertas visuales/vibración en WhatsApp/SMS.\n` +
          `• **Cognitiva/psicosocial:** habla pausado, una instrucción a la vez y verifica cuidador asignado.` +
          priorNote;
      } else if (/record|revisi[oó]n|checklist|visita/.test(msg)) {
        reply =
          `📋 **Recordatorio para tus revisiones de campo:**\n` +
          `1. Prioriza casas marcadas como *sin visita técnica* o con medida *vigilar*.\n` +
          `2. Verifica grietas estructurales, cercanía a cauce o talud y drenajes tapados.\n` +
          `3. Confirma contacto de emergencia, medicamentos esenciales y ruta al punto de encuentro.\n` +
          `4. Guarda la visita en la ficha de la casa y exporta el CSV al finalizar tu recorrido.` +
          priorNote;
      } else {
        reply =
          `🛠️ Hola, soy **Aligeo (Equipo de Campo)**.` +
          (selectedHouse
            ? ` Tienes seleccionada la casa **${String(selectedHouse.id_inmueble ?? '')}** en **${String(selectedHouse.barrio ?? '')}** (riesgo ${String(selectedHouse.nivel_riesgo ?? '')}, medida: ${String(selectedHouse.medida ?? '')}).`
            : ' Selecciona una casa en «Visitas» o dime una zona/duda.') +
          ` Puedo recordarte el checklist de revisión, resolver dudas sobre discapacidades, usar **TranslatePsy** o **MedPsy**.` +
          priorNote;
      }
      suggestedActions = [
        'Checklist rápido para la visita técnica',
        '¿Cómo atender a una persona con discapacidad visual o movilidad reducida?',
        'Traducir instrucciones con TranslatePsy',
      ];
    } else {
      // publico
      const ownProp = safeCtx.public_property as Record<string, unknown> | null;
      const ownZone = safeCtx.selected_zone as Record<string, unknown> | null;
      if (/emergencia|qu[eé]\s+hago|evacu|lluvia|inund|desliz|incendio/.test(msg)) {
        reply =
          `🚨 **Consejos en caso de emergencia:**\n` +
          `1. Mantén la calma y ten lista la maleta con documentos, agua, linterna y medicamentos.\n` +
          `2. Desconecta energía y gas si entra agua o hay riesgo estructural.\n` +
          `3. Nunca cruces corrientes de agua a pie ni en vehículo.\n` +
          `4. Dirígete al punto de encuentro comunitario y llama gratis al **123** o **144** si necesitas ayuda.` +
          priorNote;
      } else if (ownProp) {
        reply =
          `🏠 **Tu inmueble ${String(ownProp.id_inmueble)}:** está en la zona **${String(ownProp.nombre_zona)}** con amenaza de **${String(ownProp.tipo_amenaza)}** y nivel de riesgo **${String(ownProp.nivel_riesgo)}**.` +
          (Array.isArray(ownProp.que_hacer) && ownProp.que_hacer.length > 0
            ? `\n\n**Recomendaciones:**\n• ${(ownProp.que_hacer as string[]).join('\n• ')}`
            : '') +
          priorNote;
      } else {
        reply =
          `👋 Hola, soy **Aligeo**. Puedo ayudarte con **consejos de emergencia**, **primeros auxilios (MedPsy)**, **traducción (TranslatePsy)** y con la **zona afectada**` +
          (ownZone ? ` (${String(ownZone.nombre_zona ?? ownZone.id_zona)})` : '') +
          `. Para preguntarme sobre tu propio inmueble, consúltalo primero en la pestaña **«Mi casa»**.` +
          priorNote;
      }
      suggestedActions = [
        '¿Qué hacer en caso de emergencia?',
        'Necesito orientación médica (MedPsy)',
        'Traducir recomendaciones al inglés (TranslatePsy)',
      ];
    }

    return {
      assistant: 'Aligeo',
      role: input.role,
      tool_mode: effectiveMode,
      model_id: this.config.modelId,
      runtime_mode: 'stub',
      reply,
      suggested_actions: suggestedActions,
      guardrail_notice: guardrailNotice,
      session_id: input.session_id,
      cached_turns: input.history.length + 2,
      routed_by: route.routed_by,
      router_model: route.router_model,
      routing_reason: route.reason,
      provider_metadata: {
        model_id: this.config.modelId,
        tool_model: resolveToolModel(effectiveMode),
        runtime_mode: 'stub',
        local_inference_only: true,
        generated_at: now,
      },
    };
  }

  async translateWithPsy(input: AligeoTranslateRequest): Promise<AligeoTranslateResponse> {
    const target = input.target_language.toLowerCase();
    let translated = input.text;
    let note = `Traducción de cortesía con TranslatePsy hacia "${input.target_language}" (modo stub).`;

    if (target === 'en' || target === 'english' || target === 'ingles') {
      translated = `[EN - TranslatePsy] ${input.text
        .replace(/mantenga la calma/gi, 'stay calm')
        .replace(/evacu[eé]/gi, 'evacuate safely')
        .replace(/alerta preventiva/gi, 'preventive alert')}`;
      note = 'Adapted with calm, plain-language emergency phrasing (TranslatePsy).';
    } else if (target === 'lectura_facil') {
      translated = `[Lectura fácil] ${input.text.replace(/[;:]/g, '. ').trim()}`;
      note = 'Versión en frases cortas y lenguaje sencillo (Lectura fácil).';
    } else {
      translated = `[${input.target_language.toUpperCase()} - TranslatePsy] ${input.text}`;
    }

    return {
      tool: 'TranslatePsy',
      model_id: this.config.modelId,
      runtime_mode: 'stub',
      source_language: input.source_language,
      target_language: input.target_language,
      translated_text: translated,
      plain_language_note: note,
    };
  }

  async analyzePredictiveViability(
    input: PredictiveViabilityRequest,
  ): Promise<PredictiveViabilityResponse> {
    const pct = Math.round(input.catastrophe_probability * 1000) / 10;
    const viabilidad = input.temporary_relocation_priority
      ? 'critica_reubicacion_inmediata'
      : input.estimated_days_remaining <= 90
        ? 'condicionada'
        : 'alta';

    const resumen = input.temporary_relocation_priority
      ? `En ${input.zone_name} (${input.zone_id}), el ciclo histórico (${input.mean_interval_days} ± ${input.std_interval_days} días) deja solo ~${input.estimated_days_remaining} días estimados con una probabilidad del ${pct}%. No es viable esperar a terminar obras de mitigación; conviene priorizar la reubicación temporal de ${input.houses_to_relocate_temporarily} viviendas (${input.people_protected_first} personas) para proteger las vidas primero.`
      : `En ${input.zone_name} (${input.zone_id}), la ventana estimada de ${input.estimated_days_remaining} días (ciclo ${input.mean_interval_days} ± ${input.std_interval_days} días; probabilidad ${pct}%) hace viable ejecutar el plan base (${input.recommended_measure}) con control de cronograma.`;

    const analisisTemporal =
      `Han transcurrido ${input.days_since_last_event} días desde el último evento. ` +
      `Considerando la desviación estándar de ${input.std_interval_days} días, el evento podría adelantarse dentro de la banda inferior de confianza. ` +
      (input.estimated_days_remaining <= 60
        ? 'El margen es menor al mínimo de 60 días requerido para obra física.'
        : 'El margen supera el umbral mínimo de 60 días para obra física.');

    const analisisInversion =
      input.plan_cost_cop && input.relocate_all_cost_cop
        ? `El plan base asciende a $${Math.round(input.plan_cost_cop / 1e6)}M frente a $${Math.round(input.relocate_all_cost_cop / 1e6)}M de reubicación total. ` +
          (input.temporary_relocation_priority
            ? 'Es financieramente y humanitariamente más viable destinar primero presupuesto de emergencia a subsidios de arriendo/albergue temporal antes de comprometer obra civil en zona activa.'
            : 'Invertir en mitigación estructural en esta ventana reduce el riesgo sin requerir reubicación masiva.')
        : 'Priorizar inversión en protección de familias vulnerables y verificación de los reportes locales antes de asignar obra civil.';

    return {
      model_id: this.config.modelId,
      runtime_mode: 'stub',
      zone_id: input.zone_id,
      zone_name: input.zone_name,
      viabilidad_general: viabilidad,
      resumen_viabilidad: resumen,
      analisis_temporal: analisisTemporal,
      analisis_inversion_recursos: analisisInversion,
      recomendaciones_viabilidad: [
        input.temporary_relocation_priority
          ? `Activar de inmediato ruta de reubicación temporal para ${input.houses_to_relocate_temporarily} hogares.`
          : `Programar inicio de obra (${input.recommended_measure}) asegurando hitos antes de ${input.estimated_days_remaining} días.`,
        `Validar en terreno ${input.local_pending_reports} reportes locales pendientes y los ${input.vulnerable_in_critical} grupos vulnerables críticos.`,
        'Mantener monitoreo de lluvia y alertas tempranas mientras se ejecuta la decisión seleccionada.',
      ],
      nota_decision:
        'Evaluación de viabilidad generada con QVAC Psy para apoyar la toma de decisiones del funcionario. La decisión final corresponde al gestor.',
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
