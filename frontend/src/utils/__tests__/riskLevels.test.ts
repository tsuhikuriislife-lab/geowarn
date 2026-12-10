import { describe, expect, it } from 'vitest';
import rawHouses from '../../../public/data/inmuebles_riesgo.geojson?raw';
import type { HazardFeatureCollection } from '../../types/geowarn';
import { getRiskLevel, getZoneRisks } from '../riskLevels';

const houses = JSON.parse(rawHouses) as HazardFeatureCollection;

describe('riskLevels', () => {
  it('has the 910 clean properties with the backend distribution', () => {
    const counts: Record<string, number> = {};
    for (const h of houses.features) counts[getRiskLevel(h)] = (counts[getRiskLevel(h)] ?? 0) + 1;
    expect(counts).toEqual({ critico: 78, alto: 515, medio: 305, bajo: 12 });
  });

  it('classifies the 14 zones', () => {
    const risks = getZoneRisks(houses);
    expect(Object.keys(risks)).toHaveLength(14);
    const critical = Object.keys(risks).filter((id) => risks[id].level === 'critico').sort();
    expect(critical).toEqual(['ZD-01', 'ZD-04', 'ZI-05', 'ZI-07']);
    expect(risks['ZF-02'].level).toBe('medio');
  });

  it('does not publish household data', () => {
    expect(rawHouses).not.toMatch(/sisben|discapacidad|menores|adultos mayores|telefono|num_personas/i);
  });
});
