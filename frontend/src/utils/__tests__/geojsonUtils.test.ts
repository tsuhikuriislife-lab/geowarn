import { describe, expect, it } from 'vitest';
import { computeGeoMetrics, detectZoneAtPoint, validateGeoJsonText } from '../geojsonUtils';
import { getFeatureStyle, shouldShowFeature } from '../hazardStyles';
import type { HazardFeatureCollection, LayerFilters } from '../../types/geowarn';

const SAMPLE_COLLECTION: HazardFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        id_zona: 'ZI-01',
        nombre_zona: 'Inundación San Isidro - La Esperanza',
        tipo_amenaza: 'inundacion',
        nivel_amenaza: 'alta',
        elemento: 'zona',
        umbral_lluvia_mm_h: 25,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-74.781, 10.97],
            [-74.775, 10.966],
            [-74.772, 10.96],
            [-74.777, 10.964],
            [-74.781, 10.97],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: {
        id_zona: 'ZI-01',
        nombre_zona: 'Cauce San Isidro',
        tipo_amenaza: 'inundacion',
        nivel_amenaza: null,
        elemento: 'cauce',
      },
      geometry: {
        type: 'LineString',
        coordinates: [
          [-74.782, 10.97],
          [-74.772, 10.96],
        ],
      },
    },
    {
      type: 'Feature',
      properties: {
        id_zona: 'ZF-01',
        nombre_zona: 'Cobertura vegetal Villa Linda',
        tipo_amenaza: 'incendio_forestal',
        nivel_amenaza: 'media',
        elemento: 'zona',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-74.806, 11.009],
            [-74.802, 11.009],
            [-74.802, 11.006],
            [-74.806, 11.006],
            [-74.806, 11.009],
          ],
        ],
      },
    },
  ],
};

describe('geojsonUtils', () => {
  it('validates a well-formed GeoJSON FeatureCollection', () => {
    const result = validateGeoJsonText(JSON.stringify(SAMPLE_COLLECTION));
    expect(result.valid).toBe(true);
    expect(result.data?.features).toHaveLength(3);
  });

  it('reports syntax errors on malformed JSON', () => {
    const result = validateGeoJsonText('{ "type": "FeatureCollection"');
    expect(result.valid).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it('reports RFC 7946 validation errors for unclosed polygons and out-of-range coordinates', () => {
    const invalidGeoJson = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [-74.78, 10.97],
                [-74.77, 10.96],
                [-74.76, 10.95],
                [-74.75, 10.94],
              ],
            ],
          },
        },
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Point',
            coordinates: [10.97, -95.0],
          },
        },
      ],
    });
    const result = validateGeoJsonText(invalidGeoJson);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.message.includes('closed'))).toBe(true);
    expect(result.issues.some((i) => i.message.includes('out of range'))).toBe(true);
  });

  it('computes Turf.js area, waterway length, counts, and bbox', () => {
    const metrics = computeGeoMetrics(SAMPLE_COLLECTION);
    expect(metrics.featureCount).toBe(3);
    expect(metrics.polygons).toBe(2);
    expect(metrics.lines).toBe(1);
    expect(metrics.totalAreaKm2).toBeGreaterThan(0);
    expect(metrics.totalWaterwayKm).toBeGreaterThan(0);
    expect(metrics.bbox).not.toBeNull();
    expect(metrics.byHazard.inundacion).toBe(1);
    expect(metrics.byHazard.cauces).toBe(1);
    expect(metrics.byHazard.incendio_forestal).toBe(1);
  });

  it('detects the hazard zone and severity when a point falls inside a polygon, or defaults to baja outside', () => {
    // Inside ZI-01 (inundacion, alta)
    const insideFlood = detectZoneAtPoint(-74.776, 10.965, SAMPLE_COLLECTION);
    expect(insideFlood.matched).toBe(true);
    expect(insideFlood.id_zona).toBe('ZI-01');
    expect(insideFlood.tipo_amenaza).toBe('inundacion');
    expect(insideFlood.nivel_amenaza).toBe('alta');
    expect(insideFlood.risk_level).toBe('alto');

    // Inside ZF-01 (incendio_forestal, media)
    const insideWildfire = detectZoneAtPoint(-74.804, 11.0075, SAMPLE_COLLECTION);
    expect(insideWildfire.matched).toBe(true);
    expect(insideWildfire.id_zona).toBe('ZF-01');
    expect(insideWildfire.tipo_amenaza).toBe('incendio_forestal');
    expect(insideWildfire.nivel_amenaza).toBe('media');
    expect(insideWildfire.risk_level).toBe('medio');

    // Outside all polygons
    const outside = detectZoneAtPoint(-74.9, 10.9, SAMPLE_COLLECTION);
    expect(outside.matched).toBe(false);
    expect(outside.nivel_amenaza).toBe('baja');
    expect(outside.risk_level).toBe('bajo');
  });
});

describe('hazardStyles', () => {
  const allEnabled: LayerFilters = {
    inundacion: true,
    deslizamiento: true,
    incendio_forestal: true,
    cauces: true,
    alta: true,
    media: true,
    riskPoints: true,
  };

  it('filters features according to layer and severity toggles', () => {
    const floodHigh = SAMPLE_COLLECTION.features[0];
    const waterway = SAMPLE_COLLECTION.features[1];
    const wildfireMed = SAMPLE_COLLECTION.features[2];

    expect(shouldShowFeature(floodHigh, allEnabled)).toBe(true);
    expect(shouldShowFeature(floodHigh, { ...allEnabled, inundacion: false })).toBe(false);
    expect(shouldShowFeature(floodHigh, { ...allEnabled, alta: false })).toBe(false);
    expect(shouldShowFeature(waterway, { ...allEnabled, cauces: false })).toBe(false);
    expect(shouldShowFeature(wildfireMed, { ...allEnabled, incendio_forestal: false })).toBe(false);
  });

  it('colors zones by risk level and keeps waterways dashed', () => {
    const critical = getFeatureStyle(SAMPLE_COLLECTION.features[0], false, 'critico');
    const low = getFeatureStyle(SAMPLE_COLLECTION.features[0], false, 'bajo');
    const waterwayStyle = getFeatureStyle(SAMPLE_COLLECTION.features[1]);

    expect(critical.fillColor).toBe('#d92d3a');
    expect(low.fillColor).toBe('#2e9e5b');
    expect(waterwayStyle.dashArray).toBe('6 4');
  });
});
