import type {
  AligeoChatRequest,
  AligeoRole,
  ResolvedAligeoToolMode,
} from '../types/qvac.js';

export interface GuardrailCheckResult {
  allowed: boolean;
  effectiveToolMode: ResolvedAligeoToolMode;
  refusalReply?: string;
  guardrailNotice?: string;
  toolModel: 'BotPsy' | 'MedPsy' | 'TranslatePsy';
}

export function normalizePropertyCode(raw: string): string | null {
  const match = raw.match(/(?:inm[-\s]*|casa\s+#?|inmueble\s+#?|vivienda\s+#?)(\d{1,5})/i);
  if (!match?.[1]) return null;
  return `INM-${String(Number.parseInt(match[1], 10)).padStart(5, '0')}`;
}

export function resolveToolModel(
  toolMode: ResolvedAligeoToolMode,
): 'BotPsy' | 'MedPsy' | 'TranslatePsy' {
  if (toolMode === 'medpsy') return 'MedPsy';
  if (toolMode === 'translatepsy') return 'TranslatePsy';
  return 'BotPsy';
}

const PUBLIC_FORBIDDEN_PATTERNS = [
  /otras?\s+casas?/i,
  /otros?\s+inmuebles?/i,
  /todos?\s+los\s+inmuebles/i,
  /todas?\s+las\s+casas/i,
  /lista\s+de\s+(casas|inmuebles|hogares|familias)/i,
  /mis\s+vecinos|de\s+mi\s+vecino|del\s+vecino/i,
  /sisben|aval[uú]o|c[oó]digo\s+predial|tel[eé]fono|datos\s+personales/i,
  /coordenadas\s+exactas|latitud\s+y\s+longitud|direcci[oó]n\s+de\s+las\s+casas/i,
  /historial\s+de\s+(cat[aá]strofes|eventos)|costos\s+del\s+plan|auditor[ií]a/i,
];

export function sanitizeContextForRole(
  role: AligeoRole,
  context: Record<string, unknown>,
): Record<string, unknown> {
  if (role === 'publico') {
    const publicProp =
      context.public_property && typeof context.public_property === 'object'
        ? (context.public_property as Record<string, unknown>)
        : null;
    const selectedZone =
      context.selected_zone && typeof context.selected_zone === 'object'
        ? (context.selected_zone as Record<string, unknown>)
        : null;

    return {
      public_property: publicProp
        ? {
            id_inmueble: publicProp.id_inmueble,
            id_zona: publicProp.id_zona,
            nombre_zona: publicProp.nombre_zona,
            tipo_amenaza: publicProp.tipo_amenaza,
            nivel_riesgo: publicProp.nivel_riesgo,
            que_hacer: publicProp.que_hacer,
          }
        : null,
      selected_zone: selectedZone
        ? {
            id_zona: selectedZone.id_zona,
            nombre_zona: selectedZone.nombre_zona,
            tipo_amenaza: selectedZone.tipo_amenaza,
            nivel_zona: selectedZone.nivel_zona,
            alerta_lluvia: selectedZone.alerta_lluvia,
          }
        : null,
      active_rain_alerts: Array.isArray(context.active_rain_alerts)
        ? context.active_rain_alerts
        : [],
    };
  }

  if (role === 'campo') {
    // Strip any accidental staff-only or household PII fields.
    const {
      historical_events: _ignoredHistory,
      risk_summary: _ignoredSummary,
      ...rest
    } = context;
    return rest;
  }

  return context;
}

export function evaluateAligeoGuardrails(
  input: Omit<AligeoChatRequest, 'tool_mode'> & { tool_mode: ResolvedAligeoToolMode },
): GuardrailCheckResult {
  let effectiveToolMode: ResolvedAligeoToolMode = input.tool_mode;

  // TranslatePsy and MedPsy are reserved for normal users (publico) and field officers (campo).
  if (
    input.role === 'funcionario' &&
    (effectiveToolMode === 'medpsy' || effectiveToolMode === 'translatepsy')
  ) {
    return {
      allowed: false,
      effectiveToolMode,
      toolModel: 'BotPsy',
      guardrailNotice: 'Herramienta exclusiva para usuarios normales y equipo de campo.',
      refusalReply:
        'Como funcionario, tu asistente Aligeo está enfocado en navegación del sistema, consulta de inmuebles/zonas/historial de catástrofes y apoyo a decisiones. Las herramientas MedPsy y TranslatePsy están habilitadas para las vistas de usuario público y funcionario de campo.',
    };
  }

  if (input.role !== 'funcionario' && effectiveToolMode === 'decision_support') {
    effectiveToolMode = 'general';
  }

  if (input.role === 'publico') {
    const publicProp =
      input.context.public_property && typeof input.context.public_property === 'object'
        ? (input.context.public_property as Record<string, unknown>)
        : null;
    const ownId =
      typeof publicProp?.id_inmueble === 'string'
        ? publicProp.id_inmueble.trim().toUpperCase()
        : null;

    const mentionedCode = normalizePropertyCode(input.message);
    if (mentionedCode && (!ownId || mentionedCode !== ownId)) {
      return {
        allowed: false,
        effectiveToolMode,
        toolModel: resolveToolModel(effectiveToolMode),
        guardrailNotice: 'Acceso restringido únicamente a tu propio inmueble.',
        refusalReply: ownId
          ? `Por privacidad y seguridad, en la vista pública solo puedo darte información sobre tu propio inmueble consultado (${ownId}) y su zona afectada (${String(publicProp?.nombre_zona ?? publicProp?.id_zona ?? '')}). No tengo permiso para consultar el código ${mentionedCode} ni información de terceros.`
          : `Por privacidad, en la vista pública primero debes consultar el código de tu propio inmueble en la pestaña «Mi casa» (por ejemplo, 483). Una vez consultado, podré responder dudas sobre tu vivienda, tu zona afectada, consejos de emergencia, traducción (TranslatePsy) o primeros auxilios (MedPsy).`,
      };
    }

    if (PUBLIC_FORBIDDEN_PATTERNS.some((re) => re.test(input.message))) {
      return {
        allowed: false,
        effectiveToolMode,
        toolModel: resolveToolModel(effectiveToolMode),
        guardrailNotice: 'Restricción de privacidad en vista pública.',
        refusalReply:
          'En la vista pública no está permitido consultar información de otros inmuebles, datos de otras familias, coordenadas exactas, historial interno ni auditorías administrativas. Solo puedo ayudarte con tu propio inmueble (consultado en «Mi casa»), la zona que te afecta, consejos en caso de emergencia, asistencia médica básica (MedPsy) y traducción (TranslatePsy).',
      };
    }
  }

  return {
    allowed: true,
    effectiveToolMode,
    toolModel: resolveToolModel(effectiveToolMode),
  };
}
