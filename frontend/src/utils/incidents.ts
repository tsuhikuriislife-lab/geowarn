import type { HazardFeature, HazardFeatureCollection } from '../types/geowarn';

export type IncidentIntensity = 'leve' | 'moderado' | 'intenso';

/**
 * Personas afectadas por zona, sumadas de eventos_historicos.csv (2015–2026).
 * Solo define el ritmo de la animación: no es el riesgo calculado.
 */
export const HISTORICAL_PEOPLE_AFFECTED: Record<string, number> = {
  'ZI-01': 237, 'ZI-02': 190, 'ZI-03': 73, 'ZI-04': 204, 'ZI-05': 474, 'ZI-06': 226, 'ZI-07': 142,
  'ZD-01': 323, 'ZD-02': 283, 'ZD-03': 387, 'ZD-04': 236, 'ZD-05': 174,
  'ZF-01': 334, 'ZF-02': 292,
};

/** A mayor intensidad, algo más rápido y más seguido; el movimiento es igual de suave. */
export const INTENSITY_MOTION: Record<IncidentIntensity, { durationMs: number; intervalMs: number }> = {
  leve: { durationMs: 6000, intervalMs: 3400 },
  moderado: { durationMs: 5000, intervalMs: 2200 },
  intenso: { durationMs: 4000, intervalMs: 1200 },
};

export function getIncidentIntensity(idZona: string): IncidentIntensity {
  const people = HISTORICAL_PEOPLE_AFFECTED[idZona] ?? 0;
  if (people >= 300) return 'intenso';
  if (people >= 200) return 'moderado';
  return 'leve';
}

export function getIncidentEmoji(tipo?: string, fuente?: string): string {
  if (tipo === 'deslizamiento') return '🪨';
  if (tipo === 'incendio_forestal') return '🔥';
  return fuente?.includes('río') ? '🌊' : '💧';
}

export interface HazardZone {
  id: string;
  nombre: string;
  tipo: string;
  fuente: string;
  /** Posición del polígono exterior dentro de la colección. */
  featureIndex: number;
  feature: HazardFeature;
  intensity: IncidentIntensity;
  peopleAffected: number;
}

/** Una entrada por zona, ordenadas por afectación histórica. */
export function getHazardZones(collection: HazardFeatureCollection | null): HazardZone[] {
  const zones = new Map<string, HazardZone>();
  (collection?.features ?? []).forEach((feature, featureIndex) => {
    const p = feature.properties ?? {};
    if (p.elemento !== 'zona' || !p.id_zona || feature.geometry?.type !== 'Polygon') return;
    // El polígono de amenaza media es el exterior, así que tiene prioridad.
    if (zones.has(p.id_zona) && p.nivel_amenaza !== 'media') return;
    zones.set(p.id_zona, {
      id: p.id_zona,
      nombre: String(p.nombre_zona ?? p.id_zona),
      tipo: String(p.tipo_amenaza ?? ''),
      fuente: String(p.fuente ?? ''),
      featureIndex,
      feature,
      intensity: getIncidentIntensity(p.id_zona),
      peopleAffected: HISTORICAL_PEOPLE_AFFECTED[p.id_zona] ?? 0,
    });
  });
  return [...zones.values()].sort((a, b) => b.peopleAffected - a.peopleAffected);
}

const METERS_PER_DEGREE = 111_320;

export interface EmissionCircle {
  lng: number;
  lat: number;
  radiusM: number;
}

/** Aproxima el mayor círculo que cabe dentro del polígono. */
export function getInnerCircle(ring: number[][]): EmissionCircle | null {
  if (ring.length < 4) return null;
  const lngs = ring.map((c) => c[0]);
  const lats = ring.map((c) => c[1]);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const lngScale = METERS_PER_DEGREE * Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const pts = ring.map(([lng, lat]) => [(lng - minLng) * lngScale, (lat - minLat) * METERS_PER_DEGREE]);
  const width = (maxLng - minLng) * lngScale;
  const height = (maxLat - minLat) * METERS_PER_DEGREE;

  let best: EmissionCircle | null = null;
  const STEPS = 50;
  for (let i = 1; i < STEPS; i += 1) {
    for (let j = 1; j < STEPS; j += 1) {
      const x = (width * i) / STEPS;
      const y = (height * j) / STEPS;
      let inside = false;
      let dist = Infinity;
      for (let k = 0; k < pts.length - 1; k += 1) {
        const [ax, ay] = pts[k];
        const [bx, by] = pts[k + 1];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
        const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
        const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2)) : 0;
        dist = Math.min(dist, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
      }
      if (inside && (!best || dist > best.radiusM)) {
        best = { lng: minLng + x / lngScale, lat: minLat + y / METERS_PER_DEGREE, radiusM: dist };
      }
    }
  }
  return best;
}

/** Punto aleatorio repartido de forma uniforme en el círculo. */
export function randomPointInCircle(
  circle: EmissionCircle,
  radiusM = circle.radiusM,
  random: () => number = Math.random
): { lng: number; lat: number } {
  // sqrt evita que los puntos se amontonen en el centro.
  const r = radiusM * Math.sqrt(random());
  const angle = random() * Math.PI * 2;
  return {
    lat: circle.lat + (r * Math.sin(angle)) / METERS_PER_DEGREE,
    lng: circle.lng + (r * Math.cos(angle)) / (METERS_PER_DEGREE * Math.cos((circle.lat * Math.PI) / 180)),
  };
}

const MAX_DISTANCE_M = 3000;

/** La zona con un borde más cerca de ese lugar, si hay alguna a menos de 3 km. */
export function closestZone(zones: HazardZone[], lat: number, lng: number): HazardZone | null {
  let best: HazardZone | null = null;
  let shortest = MAX_DISTANCE_M;
  for (const zone of zones) {
    const { geometry } = zone.feature;
    if (geometry?.type !== 'Polygon') continue;
    for (const [x, y] of geometry.coordinates[0] as Array<[number, number]>) {
      const meters = Math.hypot((y - lat) * 111320, (x - lng) * 111320 * Math.cos((lat * Math.PI) / 180));
      if (meters < shortest) {
        shortest = meters;
        best = zone;
      }
    }
  }
  return best;
}
