import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchDataQuality,
  fetchRainfallWarning,
  fetchRiskPointsGeoJson,
  fetchRiskSummary,
  requestAiCraftAlert,
  requestAiRiskBrief,
  sanitizeRiskPointCollection,
  sendNotification,
} from '../api';
import type { HazardFeatureCollection } from '../../types/geowarn';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('sanitizeRiskPointCollection', () => {
  it('strips sensitive household and property fields while keeping map risk fields', () => {
    const raw: HazardFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'INM-00001',
          geometry: { type: 'Point', coordinates: [-74.781213, 10.967419] },
          properties: {
            id_inmueble: 'INM-00001',
            id_zona: 'ZI-01',
            barrio: 'San Isidro',
            localidad: 'Localidad Suroriente',
            tipo_amenaza: 'inundacion',
            nivel_amenaza: 'alta',
            indice_riesgo: 82.5,
            risk_score: 0.825,
            nivel_riesgo: 'critico',
            risk_level: 'critico',
            // Sensitive fields that must be stripped
            direccion_aprox: 'Calle 60 # 28-12',
            codigo_predial: '99999010137043472',
            avaluo_catastral_cop: 72692000,
            grupo_sisben: 'A',
            grupo_sisben_prioritario: 'A',
            personas_discapacidad: 1,
            menores_5: 2,
            adultos_mayores: 1,
            num_personas: 5,
            tenencia_prioritaria: 'Posesión sin título',
            canal_contacto_principal: 'WhatsApp',
            acepta_notificaciones: true,
            factores_principales: ['Hogar en SISBEN A', 'Presencia de personas con discapacidad (1)'],
          },
        },
      ],
    };

    const sanitized = sanitizeRiskPointCollection(raw);
    const props = sanitized.features[0]?.properties ?? {};

    expect(props.id_inmueble).toBe('INM-00001');
    expect(props.id_zona).toBe('ZI-01');
    expect(props.barrio).toBe('San Isidro');
    expect(props.risk_level).toBe('critico');
    expect(props.indice_riesgo).toBe(82.5);

    expect(props).not.toHaveProperty('direccion_aprox');
    expect(props).not.toHaveProperty('codigo_predial');
    expect(props).not.toHaveProperty('avaluo_catastral_cop');
    expect(props).not.toHaveProperty('grupo_sisben');
    expect(props).not.toHaveProperty('grupo_sisben_prioritario');
    expect(props).not.toHaveProperty('personas_discapacidad');
    expect(props).not.toHaveProperty('menores_5');
    expect(props).not.toHaveProperty('adultos_mayores');
    expect(props).not.toHaveProperty('num_personas');
    expect(props).not.toHaveProperty('tenencia_prioritaria');
    expect(props).not.toHaveProperty('canal_contacto_principal');
    expect(props).not.toHaveProperty('acepta_notificaciones');
    expect(props).not.toHaveProperty('factores_principales');
  });
});

describe('API error handling (no fake fallback data)', () => {
  it('rejects instead of returning fabricated data when backend is offline', async () => {
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(fetchDataQuality()).rejects.toThrow();
    await expect(fetchRiskSummary()).rejects.toThrow();
    await expect(fetchRainfallWarning()).rejects.toThrow();
    await expect(fetchRiskPointsGeoJson()).rejects.toThrow();
    await expect(
      requestAiRiskBrief({
        id_zona: 'ZI-01',
        nombre_zona: 'Zona 1',
        tipo_amenaza: 'inundacion',
        nivel_riesgo: 'alto',
        inmuebles: 1,
        personas: 1,
      })
    ).rejects.toThrow();
    await expect(
      requestAiCraftAlert({
        id_zona: 'ZI-01',
        nombre_zona: 'Zona 1',
        tipo_amenaza: 'inundacion',
        audience: 'adultos mayores',
        channel: 'whatsapp',
      })
    ).rejects.toThrow();
    await expect(
      sendNotification({
        channel: 'whatsapp',
        recipient: '+573001112233',
        severity: 'alta',
        message: 'Alerta de prueba',
      })
    ).rejects.toThrow();
  });

  it('deduplicates concurrent 401 refresh calls so refresh-token rotation never races', async () => {
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });

    let refreshed = false;
    let refreshCalls = 0;
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        refreshed = true;
        return new Response(JSON.stringify({ user: { id: '1', role: 'funcionario' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (!refreshed) {
        return new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 });
      }
      if (url.includes('/api/v1/audit/data-quality')) {
        return new Response(JSON.stringify({ total_properties_raw: 915, anomalies: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ resumen: {}, zonas: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', mockFetch);

    const { fetchPredictiveCatastrophes } = await import('../api');
    const [dq, pred] = await Promise.all([fetchDataQuality(), fetchPredictiveCatastrophes()]);

    expect(dq.total_properties_raw).toBe(915);
    expect(pred.zonas).toEqual([]);
    expect(refreshCalls).toBe(1);
  });
});
