import { describe, expect, it } from 'vitest';
import rawBackup from '../../../public/data/respaldo.json?raw';
import type { HazardFeature } from '../../types/geowarn';
import { EMPTY_FILTER, type PreventionPlan } from '../../types/plan';
import { compareUrgency, matchesFilter, normalizePropertyId } from '../houses';

describe('houses', () => {
  it.each(['INM-00483', 'inm483', '483', ' inm 483 '])('reads %s as an id', (raw) => {
    expect(normalizePropertyId(raw)).toBe('INM-00483');
  });

  it('rejects text that is not an id', () => {
    expect(normalizePropertyId('San Isidro')).toBeNull();
    expect(normalizePropertyId('')).toBeNull();
  });

  it('puts relocations first, then the highest score', () => {
    const house = (medida: string, indice_riesgo: number) =>
      ({ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { medida, indice_riesgo } }) as HazardFeature;
    const sorted = [house('comunicar', 20), house('mitigar', 86), house('reubicar', 78), house('reubicar', 88)].sort(compareUrgency);
    expect(sorted.map((h) => h.properties.indice_riesgo)).toEqual([88, 78, 86, 20]);
  });

  it('combines filters', () => {
    const house = {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [0, 0] },
      properties: { barrio: 'San Isidro', medida: 'mitigar' },
    } as HazardFeature;
    expect(matchesFilter(house, EMPTY_FILTER)).toBe(true);
    expect(matchesFilter(house, { ...EMPTY_FILTER, barrio: 'San Isidro', medida: 'mitigar' })).toBe(true);
    expect(matchesFilter(house, { ...EMPTY_FILTER, barrio: 'San Isidro', medida: 'vigilar' })).toBe(false);
  });

  it('public backup covers the 14 zones without individual homes', () => {
    const { plan } = JSON.parse(rawBackup) as { plan: PreventionPlan };
    expect(plan.zonas).toHaveLength(14);
    expect(plan.meta).toMatchObject({ criticos_antes: 78, criticos_despues: 0 });
    expect(rawBackup).not.toMatch(/INM-|sisben|telefono/i);
  });
});
