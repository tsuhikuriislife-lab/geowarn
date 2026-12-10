import { describe, expect, it } from 'vitest';
import type { HazardFeature, HazardProperties } from '../../types/geowarn';
import { getRiskLevel } from '../riskLevels';

const house = (properties: HazardProperties) =>
  ({ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties }) as HazardFeature;

describe('riskLevels', () => {
  it('uses the explicit level before the score', () => {
    expect(getRiskLevel(house({ nivel_riesgo: 'bajo', indice_riesgo: 90 }))).toBe('bajo');
  });

  it.each([[75, 'critico'], [55, 'alto'], [35, 'medio'], [34.9, 'bajo']])('classifies score %s as %s', (score, level) => {
    expect(getRiskLevel(house({ indice_riesgo: Number(score) }))).toBe(level);
  });
});
