import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createQvacPsyProvider } from '../src/providers/factory.js';

async function buildTestApp(envOverrides: NodeJS.ProcessEnv = {}) {
  const config = loadConfig({ QVAC_RUNTIME_MODE: 'stub', ...envOverrides });
  const provider = createQvacPsyProvider(config.qvac);
  await provider.initialize();
  return createApp(provider, config);
}

describe('GeoWarn ai-qvac REST API', () => {
  it('GET /health returns service and QVAC runtime status', async () => {
    const app = await buildTestApp();
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('ai-qvac');
    expect(res.body.qvac.runtime_mode).toBe('stub');
    expect(res.body.qvac.model_status).toBe('stub_ready');
    expect(res.body.qvac.local_inference_only).toBe(true);
  });

  it('GET /api/v1/models lists configured QVAC Psy capabilities', async () => {
    const app = await buildTestApp();
    const res = await request(app).get('/api/v1/models');

    expect(res.status).toBe(200);
    expect(res.body.runtime_mode).toBe('stub');
    expect(res.body.models).toHaveLength(1);
    expect(res.body.models[0].family).toBe('QVAC Psy');
    expect(res.body.models[0].privacy_guarantee).toBe('on-device-zero-cloud');
    expect(res.body.models[0].capabilities).toContain('empathetic-alert-crafting');
  });

  it('POST /api/v1/analyze/risk-brief returns plain-language brief and recommendations', async () => {
    const app = await buildTestApp();
    const res = await request(app)
      .post('/api/v1/analyze/risk-brief')
      .send({
        zone_id: 'ZI-01',
        zone_name: 'San Isidro',
        language: 'es',
        hazard_metrics: {
          hazard_type: 'inundacion',
          hazard_level: 'alta',
          risk_score: 84,
        },
        socioeconomic_metrics: {
          total_households: 30,
          total_people: 112,
          children_under_5: 9,
          older_adults: 12,
          people_with_disabilities: 4,
          sisben_a_households: 18,
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.zone_id).toBe('ZI-01');
    expect(res.body.risk_classification).toBe('critico');
    expect(res.body.plain_language_summary).toContain('San Isidro');
    expect(res.body.recommendations.length).toBeGreaterThan(0);
  });

  it('POST /api/v1/analyze/risk-brief rejects invalid payloads with 400', async () => {
    const app = await buildTestApp();
    const res = await request(app).post('/api/v1/analyze/risk-brief').send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation_error');
  });

  it('POST /api/v1/alerts/craft-message crafts accessible alert ready for notifications service', async () => {
    const app = await buildTestApp();
    const res = await request(app)
      .post('/api/v1/alerts/craft-message')
      .send({
        zone_id: 'ZF-01',
        barrio: 'El Mirador',
        hazard_type: 'incendio_forestal',
        severity: 'emergency',
        channel: 'sms',
        language: 'es',
        meeting_point: 'Parque Central',
        household_profile: {
          elderly_count: 1,
          children_under_5_count: 2,
          disabilities_count: 0,
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.tone).toBe('calm_actionable');
    expect(res.body.short_sms_body.length).toBeLessThanOrEqual(160);
    expect(res.body.notifications_payload_preview.channel).toBe('sms');
    expect(res.body.notifications_payload_preview.zone_id).toBe('ZF-01');
  });

  it('accepts docs/api-contracts.md payload aliases for risk-brief and craft-message', async () => {
    const app = await buildTestApp();

    const briefRes = await request(app)
      .post('/api/v1/analyze/risk-brief')
      .send({
        zone_id: 'ZI-01',
        zone_name: 'Zona Inundación Cauce Norte',
        hazard_type: 'inundacion',
        risk_level: 'critico',
        metrics: {
          properties_count: 65,
          households_count: 88,
          menores_5: 24,
          adultos_mayores: 19,
          personas_discapacidad: 6,
          sisben_a_b_pct: 78.5,
        },
        language: 'es',
      });

    expect(briefRes.status).toBe(200);
    expect(briefRes.body.model_id).toBe('qvac-psy');
    expect(briefRes.body.summary).toContain('Zona Inundación Cauce Norte');

    const alertRes = await request(app)
      .post('/api/v1/alerts/craft-message')
      .send({
        zone_id: 'ZI-01',
        hazard_type: 'inundacion',
        severity: 'alta',
        channel: 'whatsapp',
        household_profile: {
          menores_5: 1,
          adultos_mayores: 1,
          personas_discapacidad: 0,
          language: 'es',
        },
        action_instructions: 'Desplazarse al punto de encuentro del colegio comunitario.',
      });

    expect(alertRes.status).toBe(200);
    expect(alertRes.body.model_id).toBe('qvac-psy');
    expect(alertRes.body.message).toContain('colegio comunitario');
  });

  it('Aligeo enforces publico privacy boundaries, supports MedPsy/TranslatePsy, and caches context', async () => {
    const app = await buildTestApp();

    // Asking about another house than own property must be blocked.
    const blockedRes = await request(app)
      .post('/api/v1/aligeo/chat')
      .send({
        session_id: 'pub-sess-1',
        role: 'publico',
        message: '¿Cuál es el riesgo de la casa INM-00012?',
        context: {
          public_property: {
            id_inmueble: 'INM-00483',
            id_zona: 'ZI-01',
            nombre_zona: 'San Isidro',
            tipo_amenaza: 'inundacion',
            nivel_riesgo: 'alto',
            que_hacer: ['Suba sus documentos.'],
          },
        },
      });
    expect(blockedRes.status).toBe(200);
    expect(blockedRes.body.assistant).toBe('Aligeo');
    expect(blockedRes.body.guardrail_notice).toBeTruthy();

    // Asking about own property is allowed and cached.
    const ownRes = await request(app)
      .post('/api/v1/aligeo/chat')
      .send({
        session_id: 'pub-sess-1',
        role: 'publico',
        message: '¿Cómo está mi inmueble INM-00483?',
        context: {
          public_property: {
            id_inmueble: 'INM-00483',
            id_zona: 'ZI-01',
            nombre_zona: 'San Isidro',
            tipo_amenaza: 'inundacion',
            nivel_riesgo: 'alto',
            que_hacer: ['Suba sus documentos.'],
          },
        },
      });
    expect(ownRes.status).toBe(200);
    expect(ownRes.body.reply).toContain('INM-00483');
    expect(ownRes.body.cached_turns).toBe(4);

    // MedPsy auto-routing works for publico without manual tool_mode selection.
    const medRes = await request(app)
      .post('/api/v1/aligeo/chat')
      .send({
        session_id: 'pub-sess-1',
        role: 'publico',
        message: 'Tengo una herida en el brazo y sangra un poco',
      });
    expect(medRes.status).toBe(200);
    expect(medRes.body.tool_mode).toBe('medpsy');
    expect(medRes.body.routed_by).toBe('lightweight-classifier');
    expect(medRes.body.provider_metadata.tool_model).toBe('MedPsy');
    expect(medRes.body.reply).toContain('123');

    // TranslatePsy auto-routing detects target language automatically.
    const trAutoRes = await request(app)
      .post('/api/v1/aligeo/chat')
      .send({
        session_id: 'pub-sess-1',
        role: 'campo',
        message: 'Traduce al inglés: Mantenga la calma y evacue con cuidado',
      });
    expect(trAutoRes.status).toBe(200);
    expect(trAutoRes.body.tool_mode).toBe('translatepsy');
    expect(trAutoRes.body.provider_metadata.tool_model).toBe('TranslatePsy');

    // TranslatePsy works for campo and publico, but rejects funcionario.
    const trCampo = await request(app)
      .post('/api/v1/aligeo/translate')
      .send({
        role: 'campo',
        text: 'Mantenga la calma y evacue con cuidado.',
        target_language: 'en',
      });
    expect(trCampo.status).toBe(200);
    expect(trCampo.body.tool).toBe('TranslatePsy');

    const trStaff = await request(app)
      .post('/api/v1/aligeo/translate')
      .send({
        role: 'funcionario',
        text: 'Hola',
        target_language: 'en',
      });
    expect(trStaff.status).toBe(403);

    // Funcionario decision support auto-routes and never decides alone.
    const decRes = await request(app)
      .post('/api/v1/aligeo/chat')
      .send({
        session_id: 'staff-sess-1',
        role: 'funcionario',
        message: '¿Conviene activar alerta roja o evacuar la zona ZI-01?',
        context: {
          selected_zone: { id_zona: 'ZI-01', nombre_zona: 'San Isidro', nivel_zona: 'critico' },
          rainfall_stations: [
            { id_estacion: 'EST-01', max_lluvia_mm_h: 28, umbral_alerta_mm_h: 25, estado: 'alerta' },
          ],
          historical_events: [{ id_evento: 'EV-1', fecha: '2024-10-12', tipo_evento: 'inundacion' }],
        },
      });
    expect(decRes.status).toBe(200);
    expect(decRes.body.tool_mode).toBe('decision_support');
    expect(decRes.body.guardrail_notice).toContain('Apoyo a la decisión');

    const histRes = await request(app).get('/api/v1/aligeo/history/publico/pub-sess-1');
    expect(histRes.status).toBe(200);
    expect(histRes.body.messages.length).toBe(6);

    const clearRes = await request(app).delete('/api/v1/aligeo/history/publico/pub-sess-1');
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.cleared).toBe(true);
  });

  it('POST /api/v1/analyze/predictive-viability evaluates relocation vs mitigation viability', async () => {
    const app = await buildTestApp();
    const res = await request(app)
      .post('/api/v1/analyze/predictive-viability')
      .send({
        zone_id: 'ZI-01',
        zone_name: 'San Isidro',
        hazard_type: 'inundacion',
        zone_level: 'critico',
        mean_interval_days: 180,
        std_interval_days: 42,
        days_since_last_event: 162,
        estimated_days_remaining: 18,
        catastrophe_probability: 0.84,
        recommended_measure: 'reubicacion_temporal_primero',
        temporary_relocation_priority: true,
        houses_to_relocate_temporarily: 24,
        people_protected_first: 89,
        vulnerable_in_critical: 14,
        local_approved_reports: 2,
        local_pending_reports: 1,
        plan_cost_cop: 480000000,
        relocate_all_cost_cop: 1900000000,
      });

    expect(res.status).toBe(200);
    expect(res.body.viabilidad_general).toBe('critica_reubicacion_inmediata');
    expect(res.body.resumen_viabilidad).toContain('reubicación temporal');
    expect(res.body.recomendaciones_viabilidad.length).toBeGreaterThanOrEqual(3);
  });
});
