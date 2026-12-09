import {
  area as turfArea,
  bbox as turfBbox,
  booleanPointInPolygon,
  length as turfLength,
  point as turfPoint,
} from '@turf/turf';
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from 'geojson';
import type {
  GeoMetrics,
  HazardFeature,
  HazardFeatureCollection,
  ValidationIssue,
} from '../types/geowarn';

export interface GeoJsonParseResult {
  valid: boolean;
  data: HazardFeatureCollection | null;
  issues: ValidationIssue[];
}

const GEOMETRY_TYPES = new Set([
  'Point',
  'MultiPoint',
  'LineString',
  'MultiLineString',
  'Polygon',
  'MultiPolygon',
  'GeometryCollection',
]);

function isFinitePosition(pos: unknown): pos is [number, number, ...number[]] {
  return (
    Array.isArray(pos) &&
    pos.length >= 2 &&
    typeof pos[0] === 'number' &&
    typeof pos[1] === 'number' &&
    Number.isFinite(pos[0]) &&
    Number.isFinite(pos[1])
  );
}

function validatePosition(pos: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isFinitePosition(pos)) {
    issues.push({
      line: 1,
      message: `${path}: position must be [longitude, latitude] of finite numbers.`,
      level: 'error',
    });
    return;
  }
  const [lng, lat] = pos;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
    issues.push({
      line: 1,
      message: `${path}: WGS84 coordinate [${lng}, ${lat}] out of range (expected lng in [-180,180], lat in [-90,90]).`,
      level: 'error',
    });
  }
}

function validateLinearRing(ring: unknown, path: string, issues: ValidationIssue[]): void {
  if (!Array.isArray(ring) || ring.length < 4) {
    issues.push({
      line: 1,
      message: `${path}: polygon linear ring must have at least 4 positions.`,
      level: 'error',
    });
    return;
  }
  ring.forEach((pos, idx) => validatePosition(pos, `${path}[${idx}]`, issues));
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (
    isFinitePosition(first) &&
    isFinitePosition(last) &&
    (first[0] !== last[0] || first[1] !== last[1])
  ) {
    issues.push({
      line: 1,
      message: `${path}: polygon linear ring must be closed (first and last positions must match).`,
      level: 'error',
    });
  }
}

function validateGeometry(geom: unknown, path: string, issues: ValidationIssue[]): void {
  if (geom === null) return;
  if (!geom || typeof geom !== 'object') {
    issues.push({ line: 1, message: `${path}: geometry must be an object or null.`, level: 'error' });
    return;
  }

  const g = geom as { type?: unknown; coordinates?: unknown; geometries?: unknown };
  if (typeof g.type !== 'string' || !GEOMETRY_TYPES.has(g.type)) {
    issues.push({
      line: 1,
      message: `${path}: unsupported or missing geometry type "${String(g.type)}".`,
      level: 'error',
    });
    return;
  }

  if (g.type === 'GeometryCollection') {
    if (!Array.isArray(g.geometries)) {
      issues.push({
        line: 1,
        message: `${path}: GeometryCollection requires a "geometries" array.`,
        level: 'error',
      });
      return;
    }
    g.geometries.forEach((child, idx) =>
      validateGeometry(child, `${path}.geometries[${idx}]`, issues)
    );
    return;
  }

  const coords = g.coordinates;
  switch (g.type) {
    case 'Point':
      validatePosition(coords, `${path}.coordinates`, issues);
      break;
    case 'MultiPoint':
      if (!Array.isArray(coords)) {
        issues.push({ line: 1, message: `${path}: MultiPoint coordinates must be an array.`, level: 'error' });
      } else {
        coords.forEach((pos, idx) => validatePosition(pos, `${path}.coordinates[${idx}]`, issues));
      }
      break;
    case 'LineString':
      if (!Array.isArray(coords) || coords.length < 2) {
        issues.push({
          line: 1,
          message: `${path}: LineString must have at least 2 positions.`,
          level: 'error',
        });
      } else {
        coords.forEach((pos, idx) => validatePosition(pos, `${path}.coordinates[${idx}]`, issues));
      }
      break;
    case 'MultiLineString':
      if (!Array.isArray(coords)) {
        issues.push({ line: 1, message: `${path}: MultiLineString coordinates must be an array.`, level: 'error' });
      } else {
        coords.forEach((line, idx) => {
          if (!Array.isArray(line) || line.length < 2) {
            issues.push({
              line: 1,
              message: `${path}.coordinates[${idx}]: LineString must have at least 2 positions.`,
              level: 'error',
            });
          } else {
            line.forEach((pos, pIdx) =>
              validatePosition(pos, `${path}.coordinates[${idx}][${pIdx}]`, issues)
            );
          }
        });
      }
      break;
    case 'Polygon':
      if (!Array.isArray(coords) || coords.length === 0) {
        issues.push({ line: 1, message: `${path}: Polygon must have at least 1 linear ring.`, level: 'error' });
      } else {
        coords.forEach((ring, idx) => validateLinearRing(ring, `${path}.coordinates[${idx}]`, issues));
      }
      break;
    case 'MultiPolygon':
      if (!Array.isArray(coords)) {
        issues.push({ line: 1, message: `${path}: MultiPolygon coordinates must be an array.`, level: 'error' });
      } else {
        coords.forEach((poly, pIdx) => {
          if (!Array.isArray(poly) || poly.length === 0) {
            issues.push({
              line: 1,
              message: `${path}.coordinates[${pIdx}]: Polygon must have at least 1 linear ring.`,
              level: 'error',
            });
          } else {
            poly.forEach((ring, rIdx) =>
              validateLinearRing(ring, `${path}.coordinates[${pIdx}][${rIdx}]`, issues)
            );
          }
        });
      }
      break;
  }
}

function validateFeature(feat: unknown, path: string, issues: ValidationIssue[]): void {
  if (!feat || typeof feat !== 'object') {
    issues.push({ line: 1, message: `${path}: feature must be an object.`, level: 'error' });
    return;
  }
  const f = feat as { type?: unknown; geometry?: unknown; properties?: unknown };
  if (f.type !== 'Feature') {
    issues.push({ line: 1, message: `${path}: expected "type": "Feature".`, level: 'error' });
  }
  if (!('geometry' in f)) {
    issues.push({ line: 1, message: `${path}: missing required "geometry" property.`, level: 'error' });
  } else {
    validateGeometry(f.geometry, `${path}.geometry`, issues);
  }
  if ('properties' in f && f.properties !== null && typeof f.properties !== 'object') {
    issues.push({
      line: 1,
      message: `${path}: "properties" must be an object or null.`,
      level: 'error',
    });
  }
}

function validateGeoJsonObject(parsed: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!parsed || typeof parsed !== 'object') {
    issues.push({ line: 1, message: 'GeoJSON root must be a JSON object.', level: 'error' });
    return issues;
  }

  const obj = parsed as { type?: unknown; features?: unknown };
  if (obj.type === 'FeatureCollection') {
    if (!Array.isArray(obj.features)) {
      issues.push({
        line: 1,
        message: 'FeatureCollection requires a "features" array.',
        level: 'error',
      });
      return issues;
    }
    obj.features.forEach((feat, idx) => validateFeature(feat, `features[${idx}]`, issues));
    if ('crs' in obj) {
      issues.push({
        line: 1,
        message: 'Legacy "crs" member detected (RFC 7946 assumes WGS84 EPSG:4326 by default).',
        level: 'message',
      });
    }
    return issues;
  }

  if (obj.type === 'Feature') {
    validateFeature(obj, 'Feature', issues);
    return issues;
  }

  if (typeof obj.type === 'string' && GEOMETRY_TYPES.has(obj.type)) {
    validateGeometry(obj, obj.type, issues);
    return issues;
  }

  issues.push({
    line: 1,
    message: 'Root object must have "type" of FeatureCollection, Feature, or a valid Geometry.',
    level: 'error',
  });
  return issues;
}

export function normalizeToFeatureCollection(input: unknown): HazardFeatureCollection | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as { type?: string; features?: unknown[]; geometry?: Geometry };

  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    return obj as unknown as HazardFeatureCollection;
  }

  if (obj.type === 'Feature' && obj.geometry) {
    return {
      type: 'FeatureCollection',
      features: [obj as unknown as HazardFeature],
    };
  }

  if (obj.type && GEOMETRY_TYPES.has(obj.type)) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: obj as unknown as Geometry,
        },
      ],
    };
  }

  return null;
}

function extractLineFromJsonError(rawText: string, message: string): number {
  const posMatch = message.match(/position\s+(\d+)/i);
  if (!posMatch) return 1;
  const pos = Number(posMatch[1]);
  if (!Number.isFinite(pos) || pos < 0) return 1;
  return rawText.slice(0, pos).split('\n').length;
}

export function validateGeoJsonText(rawText: string): GeoJsonParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      valid: false,
      data: null,
      issues: [{ line: 1, message: 'GeoJSON editor is empty.', level: 'error' }],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax';
    const line = extractLineFromJsonError(trimmed, message);
    return {
      valid: false,
      data: null,
      issues: [{ line, message: `JSON syntax error: ${message}`, level: 'error' }],
    };
  }

  const issues = validateGeoJsonObject(parsed);
  const hardErrors = issues.filter((issue) => issue.level === 'error');
  const fc = normalizeToFeatureCollection(parsed);

  if (!fc) {
    return {
      valid: false,
      data: null,
      issues:
        issues.length > 0
          ? issues
          : [
              {
                line: 1,
                message:
                  'Root object must be a valid GeoJSON FeatureCollection, Feature, or Geometry.',
                level: 'error',
              },
            ],
    };
  }

  return {
    valid: hardErrors.length === 0,
    data: fc,
    issues,
  };
}

export function computeGeoMetrics(fc: HazardFeatureCollection | null): GeoMetrics {
  const empty: GeoMetrics = {
    featureCount: 0,
    polygons: 0,
    lines: 0,
    points: 0,
    totalAreaKm2: 0,
    totalWaterwayKm: 0,
    bbox: null,
    byHazard: {
      inundacion: 0,
      deslizamiento: 0,
      incendio_forestal: 0,
      cauces: 0,
      other: 0,
    },
  };

  if (!fc || !Array.isArray(fc.features) || fc.features.length === 0) {
    return empty;
  }

  let polygons = 0;
  let lines = 0;
  let points = 0;
  let totalAreaM2 = 0;
  let totalWaterwayKm = 0;

  const byHazard = {
    inundacion: 0,
    deslizamiento: 0,
    incendio_forestal: 0,
    cauces: 0,
    other: 0,
  };

  for (const feature of fc.features) {
    const geomType = feature.geometry?.type;
    const props = feature.properties ?? {};

    if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
      polygons += 1;
      try {
        totalAreaM2 += turfArea(feature as Feature);
      } catch {
        // Ignore malformed geometry during live edits
      }
    } else if (geomType === 'LineString' || geomType === 'MultiLineString') {
      lines += 1;
      try {
        totalWaterwayKm += turfLength(feature as Feature, { units: 'kilometers' });
      } catch {
        // Ignore malformed geometry during live edits
      }
    } else if (geomType === 'Point' || geomType === 'MultiPoint') {
      points += 1;
    }

    if (props.elemento === 'cauce') {
      byHazard.cauces += 1;
    } else if (props.tipo_amenaza === 'inundacion') {
      byHazard.inundacion += 1;
    } else if (props.tipo_amenaza === 'deslizamiento') {
      byHazard.deslizamiento += 1;
    } else if (props.tipo_amenaza === 'incendio_forestal') {
      byHazard.incendio_forestal += 1;
    } else {
      byHazard.other += 1;
    }
  }

  let computedBbox: [number, number, number, number] | null = null;
  try {
    const b = turfBbox(fc as FeatureCollection);
    if (b.length >= 4 && b.every((n) => Number.isFinite(n))) {
      computedBbox = [b[0], b[1], b[2], b[3]];
    }
  } catch {
    computedBbox = null;
  }

  return {
    featureCount: fc.features.length,
    polygons,
    lines,
    points,
    totalAreaKm2: Number((totalAreaM2 / 1_000_000).toFixed(3)),
    totalWaterwayKm: Number(totalWaterwayKm.toFixed(2)),
    bbox: computedBbox,
    byHazard,
  };
}

export function formatGeoJson(fc: HazardFeatureCollection): string {
  return JSON.stringify(fc, null, 2);
}

export function downloadGeoJson(text: string, filename = 'geowarn_zonas_amenaza.geojson'): void {
  const blob = new Blob([text], { type: 'application/geo+json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export interface DetectedZoneMatch {
  matched: boolean;
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  nivel_amenaza: 'alta' | 'media' | 'baja';
  risk_level: 'critico' | 'alto' | 'medio' | 'bajo';
  localidad?: string;
  barrios?: string;
}

const SEVERITY_RANK: Record<string, number> = {
  alta: 3,
  media: 2,
  baja: 1,
};

export function detectZoneAtPoint(
  lng: number,
  lat: number,
  collection: HazardFeatureCollection | null
): DetectedZoneMatch {
  const pt = turfPoint([lng, lat]);
  const matches: Array<{ feature: HazardFeature; rank: number }> = [];

  for (const feat of collection?.features ?? []) {
    const gType = feat.geometry?.type;
    if (gType !== 'Polygon' && gType !== 'MultiPolygon') continue;
    const props = feat.properties ?? {};
    if (props.elemento === 'cauce' || props.elemento === 'punto_riesgo') continue;

    try {
      const polyFeat = feat as Feature<Polygon | MultiPolygon>;
      if (booleanPointInPolygon(pt, polyFeat)) {
        const lvl = String(props.nivel_amenaza ?? 'media').toLowerCase();
        matches.push({ feature: feat, rank: SEVERITY_RANK[lvl] ?? 1 });
      }
    } catch {
      // Skip malformed polygons
    }
  }

  if (matches.length > 0) {
    matches.sort((a, b) => b.rank - a.rank);
    const best = matches[0].feature.properties ?? {};
    const rawLevel = String(best.nivel_amenaza ?? 'media').toLowerCase();
    const nivel: 'alta' | 'media' | 'baja' =
      rawLevel === 'alta' ? 'alta' : rawLevel === 'media' ? 'media' : 'baja';
    const riskLevel: 'alto' | 'medio' | 'bajo' =
      nivel === 'alta' ? 'alto' : nivel === 'media' ? 'medio' : 'bajo';

    return {
      matched: true,
      id_zona: String(best.id_zona ?? 'ZONA'),
      nombre_zona: String(best.nombre_zona ?? best.id_zona ?? 'Zona de amenaza'),
      tipo_amenaza: String(best.tipo_amenaza ?? 'inundacion'),
      nivel_amenaza: nivel,
      risk_level: riskLevel,
      localidad: best.localidad ? String(best.localidad) : undefined,
      barrios: best.barrios ? String(best.barrios) : undefined,
    };
  }

  return {
    matched: false,
    id_zona: 'SIN-ZONA',
    nombre_zona: 'Fuera de zona de amenaza',
    tipo_amenaza: 'otro',
    nivel_amenaza: 'baja',
    risk_level: 'bajo',
  };
}
