import type { HazardFeature } from '../types/geowarn';
import type { HouseFilter } from '../types/plan';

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
