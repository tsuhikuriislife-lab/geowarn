import { stat } from 'node:fs/promises';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type {
  AligeoChatMessage,
  AligeoChatRequest,
  AligeoChatResponse,
  AligeoTranslateRequest,
  AligeoTranslateResponse,
  CraftMessageRequest,
  CraftMessageResponse,
  PredictiveViabilityRequest,
  PredictiveViabilityResponse,
  QvacModelStatus,
  QvacProviderStatus,
  QvacPsyModelInfo,
  QvacPsyProvider,
  RiskBriefRequest,
  RiskBriefResponse,
} from '../types/qvac.js';
import {
  evaluateAligeoGuardrails,
  resolveToolModel,
} from './aligeoGuardrails.js';
import { routeAligeoIntent } from './aligeoRouter.js';
import {
  buildAligeoSystemPrompt,
  buildAligeoUserPrompt,
  buildCraftMessagePrompt,
  buildPredictiveViabilityPrompts,
  buildRiskBriefPrompt,
  buildTranslatePsyPrompts,
  QVAC_PSY_ALERT_SYSTEM_PROMPT,
  QVAC_PSY_RISK_BRIEF_SYSTEM_PROMPT,
} from './prompts.js';

export class QvacUnavailableError extends Error {
  public readonly statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = 'QvacUnavailableError';
  }
}

interface QvacSdkClientLike {
  complete(prompt: string, options?: Record<string, unknown>): Promise<{ text: string }>;
  close?(): Promise<void>;
}

const RawRiskBriefSchema = z.object({
  risk_classification: z.enum(['critico', 'alto', 'moderado', 'bajo']),
  plain_language_summary: z.string().min(1),
  empathy_statement: z.string().min(1),
  key_vulnerability_drivers: z.array(z.string()).default([]),
  recommendations: z
    .array(
      z.object({
        priority: z.enum(['immediate', 'short_term', 'structural']),
        title: z.string(),
        action: z.string(),
        target_group: z.string(),
      }),
    )
    .default([]),
  data_audit_callouts: z.array(z.string()).default([]),
});

const RawCraftMessageSchema = z.object({
  subject: z.string().min(1),
  body: z.string().min(1),
  short_sms_body: z.string().min(1),
  target_profiles: z.array(z.string()).default(['general_household']),
  action_steps: z.array(z.string()).default([]),
  accessibility_notes: z.array(z.string()).default([]),
});

const RawAligeoChatSchema = z.object({
  reply: z.string().min(1),
  suggested_actions: z.array(z.string()).default([]),
  guardrail_notice: z.string().optional(),
});

const RawTranslatePsySchema = z.object({
  translated_text: z.string().min(1),
  plain_language_note: z.string().default('Traducción adaptada con TranslatePsy.'),
});

const RawPredictiveViabilitySchema = z.object({
  viabilidad_general: z
    .enum(['alta', 'condicionada', 'critica_reubicacion_inmediata'])
    .default('condicionada'),
  resumen_viabilidad: z.string().min(1),
  analisis_temporal: z.string().min(1),
  analisis_inversion_recursos: z.string().min(1),
  recomendaciones_viabilidad: z.array(z.string()).default([]),
});

function extractJsonObject(rawText: string): unknown {
  const withoutThinking = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fencedMatch = withoutThinking.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() ?? withoutThinking;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    throw new Error('QVAC Psy response did not contain a JSON object.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

/**
 * LocalQvacPsyProvider integrates with Tether's QVAC local-first AI stack:
 *  1. Embedded `@qvac/sdk` (`QVACClient` backed by QVAC Fabric / llama.cpp + TurboQuant)
 *     when `@qvac/sdk` is installed and `QVAC_MODEL_PATH` points to local GGUF weights.
 *  2. Local QVAC OpenAI-compatible worker (`qvac serve openai`) when `QVAC_OPENAI_COMPAT_URL`
 *     is configured (e.g. `http://127.0.0.1:8080/v1`).
 *
 * Never sends data to external cloud APIs.
 */
export class LocalQvacPsyProvider implements QvacPsyProvider {
  public readonly mode = 'local' as const;

  private sdkClient: QvacSdkClientLike | null = null;
  private sdkDetected = false;
  private weightsAvailable = false;
  private status: QvacModelStatus = 'loading';
  private detail = 'Initializing local QVAC Psy provider...';

  constructor(private readonly config: AppConfig['qvac']) {}

  async initialize(): Promise<void> {
    this.weightsAvailable = await this.checkModelPathExists(this.config.modelPath);

    if (this.config.openAiCompatUrl) {
      this.status = 'ready';
      this.detail = `Connected to local QVAC OpenAI-compatible runtime at ${this.config.openAiCompatUrl}.`;
      return;
    }

    try {
      // Dynamic import so the service boots cleanly even when optional native @qvac/sdk is not installed.
      const sdkModuleName = '@qvac/sdk';
      const mod = (await import(sdkModuleName)) as {
        QVACClient?: new (opts?: Record<string, unknown>) => QvacSdkClientLike;
      };

      if (typeof mod.QVACClient === 'function') {
        this.sdkDetected = true;
        if (!this.weightsAvailable) {
          this.status = 'model_not_found';
          this.detail = `@qvac/sdk detected, but model weights were not found at ${this.config.modelPath}. Mount GGUF weights or set QVAC_RUNTIME_MODE=stub.`;
          return;
        }

        this.sdkClient = new mod.QVACClient({
          modelId: this.config.modelId,
          modelPath: this.config.modelPath,
          fabricBackend: this.config.fabricBackend,
          turboQuant: this.config.turboQuantMode,
          contextWindow: this.config.contextWindow,
        });
        this.status = 'ready';
        this.detail = `Loaded QVAC Psy via @qvac/sdk (QVAC Fabric backend=${this.config.fabricBackend}, TurboQuant=${this.config.turboQuantMode}).`;
        return;
      }
    } catch {
      this.sdkDetected = false;
    }

    this.status = this.weightsAvailable ? 'degraded' : 'model_not_found';
    this.detail = this.weightsAvailable
      ? `Model path ${this.config.modelPath} exists, but @qvac/sdk is not installed and QVAC_OPENAI_COMPAT_URL is unset.`
      : `Local mode active, but neither @qvac/sdk + weights at ${this.config.modelPath} nor QVAC_OPENAI_COMPAT_URL is configured.`;
  }

  private async checkModelPathExists(modelPath: string): Promise<boolean> {
    try {
      await stat(modelPath);
      return true;
    } catch {
      return false;
    }
  }

  async getStatus(): Promise<QvacProviderStatus> {
    return {
      mode: 'local',
      model_id: this.config.modelId,
      model_path: this.config.modelPath,
      status: this.status,
      ready: this.status === 'ready',
      local_inference_only: true,
      engine: this.config.openAiCompatUrl
        ? 'QVAC Local Worker (OpenAI-compatible HTTP bridge)'
        : 'QVAC Fabric (@qvac/sdk / llama.cpp + ggml)',
      fabric_backend: this.config.fabricBackend,
      turboquant_mode: this.config.turboQuantMode,
      sdk_detected: this.sdkDetected,
      openai_compat_url: this.config.openAiCompatUrl,
      detail: this.detail,
    };
  }

  async listModels(): Promise<QvacPsyModelInfo[]> {
    return [
      {
        id: this.config.modelId,
        provider: 'tether-qvac',
        family: 'QVAC Psy',
        variant: 'Local On-Device QVAC Psy (GGUF)',
        runtime_mode: 'local',
        status: this.status,
        ready: this.status === 'ready',
        context_window: this.config.contextWindow,
        quantization: `GGUF (${this.config.turboQuantMode} KV-cache)`,
        engine: 'QVAC Fabric (llama.cpp / ggml)',
        fabric_backend: this.config.fabricBackend,
        turboquant_mode: this.config.turboQuantMode,
        privacy_guarantee: 'on-device-zero-cloud',
        capabilities: [
          'risk-brief-summarization',
          'empathetic-alert-crafting',
          'vulnerable-household-adaptation',
          'offline-disaster-resilience',
        ],
        supported_languages: ['es', 'en'],
        model_path: this.config.modelPath,
      },
    ];
  }

  private async runLocalCompletion(
    systemPrompt: string,
    userPrompt: string,
    history: AligeoChatMessage[] = [],
  ): Promise<string> {
    if (this.sdkClient) {
      const historyBlock = history
        .slice(-10)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
        .join('\n');
      const combined = historyBlock
        ? `${systemPrompt}\n\nConversation history:\n${historyBlock}\n\n${userPrompt}`
        : `${systemPrompt}\n\n${userPrompt}`;
      const result = await this.sdkClient.complete(combined, {
        temperature: 0.2,
        maxTokens: 1024,
      });
      return result.text;
    }

    if (this.config.openAiCompatUrl) {
      const normalizedUrl = this.config.openAiCompatUrl.replace(/\/+$/, '');
      const endpoint = normalizedUrl.endsWith('/chat/completions')
        ? normalizedUrl
        : `${normalizedUrl}/chat/completions`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (this.config.apiKey) {
        headers.Authorization = `Bearer ${this.config.apiKey}`;
      }

      const historyMessages = history.slice(-10).map((turn) => ({
        role: turn.role,
        content: turn.content,
      }));

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.config.modelId,
          temperature: 0.2,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            ...historyMessages,
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (!response.ok) {
        const errorText = (await response.text().catch(() => '')).slice(0, 240);
        throw new QvacUnavailableError(
          `QVAC OpenAI-compatible API returned HTTP ${response.status} from ${endpoint}${errorText ? `: ${errorText}` : '.'}`,
        );
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      if (!content) {
        throw new QvacUnavailableError('QVAC OpenAI-compatible API returned an empty completion.');
      }
      return content;
    }

    throw new QvacUnavailableError(this.detail);
  }

  async generateRiskBrief(input: RiskBriefRequest): Promise<RiskBriefResponse> {
    const rawText = await this.runLocalCompletion(
      QVAC_PSY_RISK_BRIEF_SYSTEM_PROMPT,
      buildRiskBriefPrompt(input),
    );
    const parsed = RawRiskBriefSchema.parse(extractJsonObject(rawText));

    return {
      model_id: this.config.modelId,
      runtime_mode: 'local',
      zone_id: input.zone_id,
      zone_name: input.zone_name ?? input.barrio ?? input.zone_id,
      language: input.language,
      risk_classification: parsed.risk_classification,
      summary: parsed.plain_language_summary,
      plain_language_summary: parsed.plain_language_summary,
      empathy_statement: parsed.empathy_statement,
      key_vulnerability_drivers: parsed.key_vulnerability_drivers,
      recommendations: parsed.recommendations,
      data_audit_callouts: [
        ...input.data_quality_notes,
        ...parsed.data_audit_callouts,
      ],
      provider_metadata: {
        model_id: this.config.modelId,
        runtime_mode: 'local',
        local_inference_only: true,
        generated_at: new Date().toISOString(),
      },
    };
  }

  async craftAlertMessage(input: CraftMessageRequest): Promise<CraftMessageResponse> {
    const rawText = await this.runLocalCompletion(
      QVAC_PSY_ALERT_SYSTEM_PROMPT,
      buildCraftMessagePrompt(input),
    );
    const parsed = RawCraftMessageSchema.parse(extractJsonObject(rawText));
    const shortSms =
      parsed.short_sms_body.length <= 160
        ? parsed.short_sms_body
        : `${parsed.short_sms_body.slice(0, 157).trimEnd()}...`;
    const previewChannel: 'email' | 'sms' | 'whatsapp' =
      input.channel === 'llamada' ? 'sms' : input.channel;

    return {
      model_id: this.config.modelId,
      runtime_mode: 'local',
      zone_id: input.zone_id,
      channel: input.channel,
      severity: input.severity,
      language: input.language,
      subject: parsed.subject,
      message: parsed.body,
      body: parsed.body,
      short_sms_body: shortSms,
      tone: 'calm_actionable',
      target_profiles: parsed.target_profiles,
      action_steps: parsed.action_steps,
      accessibility_notes: parsed.accessibility_notes,
      notifications_payload_preview: {
        channel: previewChannel,
        subject: parsed.subject,
        message: previewChannel === 'sms' ? shortSms : parsed.body,
        severity: input.severity,
        zone_id: input.zone_id,
      },
      provider_metadata: {
        model_id: this.config.modelId,
        runtime_mode: 'local',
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
        runtime_mode: 'local',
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
          runtime_mode: 'local',
          local_inference_only: true,
          generated_at: now,
        },
      };
    }

    const effectiveInput: AligeoChatRequest = {
      ...routedInput,
      tool_mode: guardrail.effectiveToolMode,
    };

    const rawText = await this.runLocalCompletion(
      buildAligeoSystemPrompt(effectiveInput),
      buildAligeoUserPrompt(effectiveInput),
      effectiveInput.history,
    );

    let parsed: z.infer<typeof RawAligeoChatSchema>;
    try {
      parsed = RawAligeoChatSchema.parse(extractJsonObject(rawText));
    } catch {
      parsed = {
        reply: rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || 'Listo.',
        suggested_actions: [],
      };
    }

    const isDecisionTopic =
      input.role === 'funcionario' &&
      (guardrail.effectiveToolMode === 'decision_support' ||
        /decisi[oó]n|evacuar|activar|aprobar|priorizar|qu[eé]\s+hacemos/i.test(input.message));

    const guardrailNotice =
      parsed.guardrail_notice ??
      (isDecisionTopic
        ? 'Apoyo a la decisión: los criterios mostrados son informativos; la decisión final corresponde al funcionario.'
        : undefined);

    return {
      assistant: 'Aligeo',
      role: input.role,
      tool_mode: guardrail.effectiveToolMode,
      model_id: this.config.modelId,
      runtime_mode: 'local',
      reply: parsed.reply,
      suggested_actions: parsed.suggested_actions,
      guardrail_notice: guardrailNotice,
      session_id: input.session_id,
      cached_turns: input.history.length + 2,
      routed_by: route.routed_by,
      router_model: route.router_model,
      routing_reason: route.reason,
      provider_metadata: {
        model_id: this.config.modelId,
        tool_model: resolveToolModel(guardrail.effectiveToolMode),
        runtime_mode: 'local',
        local_inference_only: true,
        generated_at: now,
      },
    };
  }

  async translateWithPsy(input: AligeoTranslateRequest): Promise<AligeoTranslateResponse> {
    const prompts = buildTranslatePsyPrompts(input);
    const rawText = await this.runLocalCompletion(prompts.system, prompts.user);
    let parsed: z.infer<typeof RawTranslatePsySchema>;
    try {
      parsed = RawTranslatePsySchema.parse(extractJsonObject(rawText));
    } catch {
      parsed = {
        translated_text: rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim(),
        plain_language_note: 'Traducción generada con TranslatePsy.',
      };
    }
    return {
      tool: 'TranslatePsy',
      model_id: this.config.modelId,
      runtime_mode: 'local',
      source_language: input.source_language,
      target_language: input.target_language,
      translated_text: parsed.translated_text,
      plain_language_note: parsed.plain_language_note,
    };
  }

  async analyzePredictiveViability(
    input: PredictiveViabilityRequest,
  ): Promise<PredictiveViabilityResponse> {
    const prompts = buildPredictiveViabilityPrompts(input);
    const rawText = await this.runLocalCompletion(prompts.system, prompts.user);
    const parsed = RawPredictiveViabilitySchema.parse(extractJsonObject(rawText));

    return {
      model_id: this.config.modelId,
      runtime_mode: 'local',
      zone_id: input.zone_id,
      zone_name: input.zone_name,
      viabilidad_general: parsed.viabilidad_general,
      resumen_viabilidad: parsed.resumen_viabilidad,
      analisis_temporal: parsed.analisis_temporal,
      analisis_inversion_recursos: parsed.analisis_inversion_recursos,
      recomendaciones_viabilidad: parsed.recomendaciones_viabilidad,
      nota_decision:
        'Evaluación de viabilidad generada con QVAC Psy para apoyar la toma de decisiones del funcionario. La decisión final corresponde al gestor.',
      provider_metadata: {
        model_id: this.config.modelId,
        runtime_mode: 'local',
        local_inference_only: true,
        generated_at: new Date().toISOString(),
      },
    };
  }

  async shutdown(): Promise<void> {
    if (this.sdkClient?.close) {
      await this.sdkClient.close();
    }
    this.sdkClient = null;
  }
}
