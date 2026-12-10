import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createQvacPsyProvider } from '../src/providers/factory.js';
import { LocalQvacPsyProvider, QvacUnavailableError } from '../src/providers/localQvacProvider.js';
import { StubQvacPsyProvider } from '../src/providers/stubProvider.js';
import { CraftMessageRequestSchema, RiskBriefRequestSchema } from '../src/types/qvac.js';

describe('loadConfig and provider factory', () => {
  it('defaults to stub mode on port 8002', () => {
    const config = loadConfig({});
    expect(config.port).toBe(8002);
    expect(config.qvac.runtimeMode).toBe('stub');
    expect(config.qvac.modelId).toBe('qvac-psy');
    expect(createQvacPsyProvider(config.qvac)).toBeInstanceOf(StubQvacPsyProvider);
  });

  it('selects LocalQvacPsyProvider when QVAC_RUNTIME_MODE=local', () => {
    const config = loadConfig({
      QVAC_RUNTIME_MODE: 'local',
      QVAC_MODEL_ID: 'qvac-botpsy-800m',
      QVAC_MODEL_PATH: '/models/botpsy.gguf',
      QVAC_TURBOQUANT_MODE: 'TBQ3_0',
    });
    expect(config.qvac.runtimeMode).toBe('local');
    expect(config.qvac.turboQuantMode).toBe('TBQ3_0');
    expect(createQvacPsyProvider(config.qvac)).toBeInstanceOf(LocalQvacPsyProvider);
  });
});

describe('StubQvacPsyProvider', () => {
  it('generates empathetic Spanish risk brief with vulnerability drivers and 2026 audit callout', async () => {
    const config = loadConfig({ QVAC_RUNTIME_MODE: 'stub' });
    const provider = new StubQvacPsyProvider(config.qvac);
    await provider.initialize();

    const input = RiskBriefRequestSchema.parse({
      zone_id: 'ZI-01',
      zone_name: 'Zona Inundación San Isidro',
      language: 'es',
      hazard_metrics: {
        hazard_type: 'inundacion',
        hazard_level: 'alta',
        rainfall_mm_h: 28,
        rainfall_threshold_mm_h: 25,
      },
      socioeconomic_metrics: {
        total_households: 42,
        total_people: 165,
        children_under_5: 14,
        older_adults: 19,
        people_with_disabilities: 6,
        sisben_a_households: 21,
        new_2026_builds_count: 5,
      },
    });

    const result = await provider.generateRiskBrief(input);
    expect(result.risk_classification).toBe('critico');
    expect(result.provider_metadata.runtime_mode).toBe('stub');
    expect(result.provider_metadata.local_inference_only).toBe(true);
    expect(result.recommendations.length).toBeGreaterThanOrEqual(3);
    expect(result.data_audit_callouts.some((c) => c.includes('2026'))).toBe(true);
  });

  it('crafts panic-reducing messages tailored to elderly, children, and disability profiles with <=160 char SMS', async () => {
    const config = loadConfig({ QVAC_RUNTIME_MODE: 'stub' });
    const provider = new StubQvacPsyProvider(config.qvac);

    const input = CraftMessageRequestSchema.parse({
      zone_id: 'ZD-03',
      barrio: 'La Pradera',
      hazard_type: 'deslizamiento',
      severity: 'warning',
      channel: 'whatsapp',
      language: 'es',
      meeting_point: 'Salón Comunal La Pradera',
      household_profile: {
        elderly_count: 2,
        children_under_5_count: 1,
        disabilities_count: 1,
        sisben_group: 'A',
        needs_mobility_assistance: true,
      },
    });

    const crafted = await provider.craftAlertMessage(input);
    expect(crafted.tone).toBe('calm_actionable');
    expect(crafted.short_sms_body.length).toBeLessThanOrEqual(160);
    expect(crafted.target_profiles).toEqual(
      expect.arrayContaining([
        'elderly',
        'children_under_5',
        'people_with_disabilities',
        'sisben_a',
      ]),
    );
    expect(crafted.accessibility_notes.length).toBeGreaterThanOrEqual(3);
    expect(crafted.notifications_payload_preview.channel).toBe('whatsapp');
  });
});

describe('LocalQvacPsyProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports model_not_found and throws QvacUnavailableError when local weights and URL are missing', async () => {
    const config = loadConfig({
      QVAC_RUNTIME_MODE: 'local',
      QVAC_MODEL_PATH: '/non-existent/qvac-psy.gguf',
    });
    const provider = new LocalQvacPsyProvider(config.qvac);
    await provider.initialize();

    const status = await provider.getStatus();
    expect(status.mode).toBe('local');
    expect(status.ready).toBe(false);
    expect(status.status).toBe('model_not_found');

    const input = RiskBriefRequestSchema.parse({
      zone_id: 'ZI-01',
      hazard_metrics: { hazard_type: 'inundacion', hazard_level: 'alta' },
      socioeconomic_metrics: { total_households: 10, total_people: 35 },
    });

    await expect(provider.generateRiskBrief(input)).rejects.toBeInstanceOf(
      QvacUnavailableError,
    );
  });

  it('uses QVAC_OPENAI_COMPAT_URL when configured for local worker inference', async () => {
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  subject: '[GeoWarn] Preventive Alert',
                  body: 'Please stay calm and move to higher ground.',
                  short_sms_body: 'GeoWarn: Stay calm, move to high ground.',
                  target_profiles: ['elderly'],
                  action_steps: ['Keep medication ready.'],
                  accessibility_notes: ['Confirm receipt by phone.'],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const config = loadConfig({
      QVAC_RUNTIME_MODE: 'local',
      QVAC_OPENAI_COMPAT_URL: 'http://127.0.0.1:8080/v1',
    });
    const provider = new LocalQvacPsyProvider(config.qvac);
    await provider.initialize();

    const status = await provider.getStatus();
    expect(status.ready).toBe(true);
    expect(status.status).toBe('ready');

    const crafted = await provider.craftAlertMessage(
      CraftMessageRequestSchema.parse({
        zone_id: 'ZI-02',
        hazard_type: 'inundacion',
        severity: 'watch',
        channel: 'sms',
        language: 'en',
        household_profile: { elderly_count: 1 },
      }),
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(crafted.provider_metadata.runtime_mode).toBe('local');
    expect(crafted.notifications_payload_preview.channel).toBe('sms');
  });

  it('sends Bearer token when QVAC_API_KEY is set and strips <think> blocks from responses', async () => {
    const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: `<think>Reasoning about flood alert with {braces}</think>\n${JSON.stringify({
                  subject: '[GeoWarn] Alerta preventiva',
                  body: 'Mantenga la calma y diríjase a una zona segura.',
                  short_sms_body: 'GeoWarn: Mantenga calma, vaya a zona segura.',
                  target_profiles: ['elderly'],
                  action_steps: ['Tome sus medicamentos.'],
                  accessibility_notes: ['Apoyo de movilidad disponible.'],
                })}`,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const config = loadConfig({
      QVAC_RUNTIME_MODE: 'local',
      QVAC_OPENAI_COMPAT_URL: 'https://64.226.114.64/v1/chat/completions',
      QVAC_API_KEY: 'test-secret-token',
    });
    const provider = new LocalQvacPsyProvider(config.qvac);
    await provider.initialize();

    const crafted = await provider.craftAlertMessage(
      CraftMessageRequestSchema.parse({
        zone_id: 'ZI-01',
        hazard_type: 'inundacion',
        severity: 'warning',
        channel: 'whatsapp',
        language: 'es',
        household_profile: { elderly_count: 1 },
      }),
    );

    expect(mockFetch).toHaveBeenCalledWith(
      'https://64.226.114.64/v1/chat/completions',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-secret-token',
        }),
      }),
    );
    expect(crafted.subject).toBe('[GeoWarn] Alerta preventiva');
  });

  it('routes Aligeo messages via lightweight router model before calling main model', async () => {
    const mockFetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    route: 'medpsy',
                    target_language: null,
                    reason: 'Usuario reporta dolor y mareo',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    reply: 'Siéntate en un lugar ventilado y llama al 123 si el mareo persiste.',
                    suggested_actions: ['Solicitar ayuda médica'],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const config = loadConfig({
      QVAC_RUNTIME_MODE: 'local',
      QVAC_OPENAI_COMPAT_URL: 'http://127.0.0.1:8080/v1',
      QVAC_ROUTER_URL: 'http://127.0.0.1:8081/v1',
      QVAC_ROUTER_MODEL_ID: 'qvac-botpsy-800m',
    });
    const provider = new LocalQvacPsyProvider(config.qvac);
    await provider.initialize();

    const res = await provider.chatWithAligeo({
      session_id: 'route-test-1',
      role: 'publico',
      message: 'Me siento mareado y me falta el aire',
      tool_mode: 'auto',
      history: [],
      context: {},
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0]?.[0]).toBe('http://127.0.0.1:8081/v1/chat/completions');
    expect(mockFetch.mock.calls[1]?.[0]).toBe('http://127.0.0.1:8080/v1/chat/completions');
    expect(res.tool_mode).toBe('medpsy');
    expect(res.routed_by).toBe('lightweight-llm');
    expect(res.router_model).toBe('qvac-botpsy-800m');
    expect(res.provider_metadata.tool_model).toBe('MedPsy');
  });
});
