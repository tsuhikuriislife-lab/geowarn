import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type {
  AligeoChatRequest,
  AligeoRole,
  ResolvedAligeoToolMode,
} from '../types/qvac.js';

export interface AligeoRouteDecision {
  tool_mode: ResolvedAligeoToolMode;
  target_language?: string;
  routed_by: 'lightweight-llm' | 'lightweight-classifier' | 'explicit-tool';
  router_model: string;
  reason: string;
}

const RouterOutputSchema = z.object({
  route: z.enum(['general', 'medpsy', 'translatepsy', 'decision_support']),
  target_language: z.string().nullable().optional(),
  reason: z.string().optional(),
});

function clampRouteForRole(
  role: AligeoRole,
  route: ResolvedAligeoToolMode,
): ResolvedAligeoToolMode {
  if (role === 'funcionario') {
    return route === 'decision_support' ? 'decision_support' : 'general';
  }
  if (route === 'decision_support') {
    return 'general';
  }
  return route;
}

export function detectTargetLanguage(message: string): string | undefined {
  const m = message.toLowerCase();
  if (/lectura\s+f[aá]cil|lenguaje\s+sencillo|easy\s+read/.test(m)) return 'lectura_facil';
  if (/ingl[eé]s|english/.test(m)) return 'en';
  if (/franc[eé]s|french|fran[cç]ais/.test(m)) return 'fr';
  if (/portugu[eé]s|portuguese|portugu[eê]s/.test(m)) return 'pt';
  if (/espa[nñ]ol|spanish/.test(m)) return 'es';
  return undefined;
}

export function classifyIntentHeuristic(
  input: AligeoChatRequest,
  routerModel: string,
): AligeoRouteDecision {
  const m = input.message.toLowerCase();

  if (input.role === 'funcionario') {
    if (
      /decisi[oó]n|decidir|evacuar|activar|aprobar|priorizar|variables\s+de\s+alerta|conviene|escenarios/.test(
        m,
      )
    ) {
      return {
        tool_mode: 'decision_support',
        routed_by: 'lightweight-classifier',
        router_model: routerModel,
        reason: 'Solicitud de apoyo a decisión para funcionario',
      };
    }

    const lastTurn = input.history[input.history.length - 1];
    if (
      lastTurn?.tool_mode === 'decision_support' &&
      input.message.trim().length < 70 &&
      !/naveg|pesta[nñ]a|mapa|hist[oó]r|cat[aá]strof/.test(m)
    ) {
      return {
        tool_mode: 'decision_support',
        routed_by: 'lightweight-classifier',
        router_model: routerModel,
        reason: 'Continuidad de contexto en apoyo a decisión',
      };
    }

    return {
      tool_mode: 'general',
      routed_by: 'lightweight-classifier',
      router_model: routerModel,
      reason: 'Consulta general/operativa de funcionario',
    };
  }

  // publico & campo
  if (
    /traduc|translate|en\s+ingl[eé]s|al\s+ingl[eé]s|in\s+english|en\s+franc[eé]s|en\s+portugu[eé]s|lectura\s+f[aá]cil|c[oó]mo\s+se\s+dice/.test(
      m,
    )
  ) {
    return {
      tool_mode: 'translatepsy',
      target_language: input.target_language ?? detectTargetLanguage(input.message) ?? 'en',
      routed_by: 'lightweight-classifier',
      router_model: routerModel,
      reason: 'Solicitud de traducción o adaptación lingüística (TranslatePsy)',
    };
  }

  if (
    /medpsy|primeros?\s+auxilios?|herida|sangr|hemorrag|golpe|fractura|quemad|humo|respir|asma|ahog|fiebre|dolor|mareo|desmay|hipotermia|ansiedad|p[aá]nico|medicament|pastilla|ox[ií]geno|ambulancia|m[eé]dic|enferm|lesi[oó]n/.test(
      m,
    )
  ) {
    return {
      tool_mode: 'medpsy',
      routed_by: 'lightweight-classifier',
      router_model: routerModel,
      reason: 'Consulta médica, primeros auxilios o crisis emocional (MedPsy)',
    };
  }

  // Follow-up continuity from cached history
  const lastTurn = input.history[input.history.length - 1];
  if (
    (lastTurn?.tool_mode === 'medpsy' || lastTurn?.tool_mode === 'translatepsy') &&
    input.message.trim().length < 65 &&
    !/mi\s+casa|inmueble|zona|checklist|revisi[oó]n|discapacid|emergencia/.test(m)
  ) {
    return {
      tool_mode: lastTurn.tool_mode,
      target_language:
        lastTurn.tool_mode === 'translatepsy'
          ? (input.target_language ?? detectTargetLanguage(input.message) ?? 'en')
          : undefined,
      routed_by: 'lightweight-classifier',
      router_model: routerModel,
      reason: `Continuidad de contexto en ${lastTurn.tool_mode}`,
    };
  }

  return {
    tool_mode: 'general',
    routed_by: 'lightweight-classifier',
    router_model: routerModel,
    reason: 'Consulta territorial, de visita o prevención general (BotPsy)',
  };
}

function extractJson(raw: string): unknown {
  const clean = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('Router did not return JSON');
  }
  return JSON.parse(clean.slice(start, end + 1));
}

export async function routeAligeoIntent(
  input: AligeoChatRequest,
  qvacConfig: AppConfig['qvac'],
): Promise<AligeoRouteDecision> {
  if (input.tool_mode !== 'auto') {
    const clamped = clampRouteForRole(input.role, input.tool_mode);
    return {
      tool_mode: clamped,
      target_language: input.target_language,
      routed_by: 'explicit-tool',
      router_model: qvacConfig.routerModelId,
      reason: `Modo explícito: ${clamped}`,
    };
  }

  const endpointBase = qvacConfig.routerUrl ?? qvacConfig.openAiCompatUrl;
  if (qvacConfig.runtimeMode === 'local' && endpointBase) {
    const normalized = endpointBase.replace(/\/+$/, '');
    const endpoint = normalized.endsWith('/chat/completions')
      ? normalized
      : `${normalized}/chat/completions`;

    const allowedRoutes =
      input.role === 'funcionario'
        ? 'general | decision_support'
        : 'general | medpsy | translatepsy';
    const lastMode = input.history[input.history.length - 1]?.tool_mode ?? 'none';

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (qvacConfig.apiKey) {
      headers.Authorization = `Bearer ${qvacConfig.apiKey}`;
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(7000),
        body: JSON.stringify({
          model: qvacConfig.routerUrl ? qvacConfig.routerModelId : qvacConfig.modelId,
          temperature: 0,
          max_tokens: 90,
          stream: false,
          messages: [
            {
              role: 'system',
              content:
                `You are an ultra-lightweight intent router for GeoWarn. Given role="${input.role}" and previous_route="${lastMode}", classify the user message into ONE allowed route: ${allowedRoutes}. ` +
                'Use "medpsy" for medical/first-aid/symptoms/anxiety/medication. Use "translatepsy" for translation/Easy-Read requests. Use "decision_support" ONLY for funcionario operational decisions. Otherwise "general". ' +
                'Reply ONLY with JSON: {"route":"...","target_language":null,"reason":"short"}',
            },
            {
              role: 'user',
              content: input.message,
            },
          ],
        }),
      });

      if (response.ok) {
        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = payload.choices?.[0]?.message?.content;
        if (content) {
          const parsed = RouterOutputSchema.parse(extractJson(content));
          const clamped = clampRouteForRole(input.role, parsed.route);
          return {
            tool_mode: clamped,
            target_language:
              clamped === 'translatepsy'
                ? (parsed.target_language ??
                  input.target_language ??
                  detectTargetLanguage(input.message) ??
                  'en')
                : undefined,
            routed_by: 'lightweight-llm',
            router_model: qvacConfig.routerUrl ? qvacConfig.routerModelId : qvacConfig.modelId,
            reason: parsed.reason ?? `Clasificado automáticamente como ${clamped}`,
          };
        }
      }
    } catch {
      // Fast fallback to deterministic lightweight classifier if router call times out or returns invalid JSON.
    }
  }

  return classifyIntentHeuristic(input, qvacConfig.routerModelId);
}
