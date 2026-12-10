import type { HazardFeature } from '../types/geowarn';
import { MEASURES, type HouseFilter, type Measure } from '../types/plan';
import { getScore } from './riskLevels';

/** Acepta `INM-00483`, `inm483` o `483`. Devuelve null si no parece un ID. */
export function normalizePropertyId(raw: string): string | null {
  const match = /^(?:inm)?[-\s]*(\d{1,5})$/i.exec(raw.trim());
  return match ? `INM-${match[1].padStart(5, '0')}` : null;
}

export function matchesFilter(house: HazardFeature, filter: HouseFilter): boolean {
  return (Object.keys(filter) as Array<keyof HouseFilter>).every(
    (key) => !filter[key] || house.properties?.[key] === filter[key]
  );
}

/** Primero la medida más urgente (reubicar) y, dentro de ella, el puntaje más alto. */
export function compareUrgency(a: HazardFeature, b: HazardFeature): number {
  const rank = (h: HazardFeature) => {
    const i = MEASURES.indexOf(h.properties?.medida as Measure);
    return i < 0 ? MEASURES.length : i;
  };
  return rank(a) - rank(b) || (getScore(b) ?? 0) - (getScore(a) ?? 0);
}
