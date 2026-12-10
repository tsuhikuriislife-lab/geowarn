import rawZones from '../../../public/data/zonas_amenaza.geojson?raw';
import { describe, expect, it } from 'vitest';
import type { HazardFeatureCollection } from '../../types/geowarn';
import { getHazardZones, getInnerCircle, randomPointInCircle } from '../incidents';

const data = JSON.parse(rawZones) as HazardFeatureCollection;

describe('incidents', () => {
  it('lists each of the 14 zones once, using its outer polygon', () => {
    const zones = getHazardZones(data);
    expect(zones).toHaveLength(14);
    expect(zones.every((z) => z.feature.properties.nivel_amenaza === 'media')).toBe(true);
    expect(zones[0]).toMatchObject({ id: 'ZI-05', intensity: 'intenso' });
  });

  it('finds an inner circle for every zone', () => {
    for (const zone of getHazardZones(data)) {
      if (zone.feature.geometry.type !== 'Polygon') throw new Error('expected polygon');
      expect(getInnerCircle(zone.feature.geometry.coordinates[0])?.radiusM).toBeGreaterThan(20);
    }
  });

  it('keeps random points inside the circle', () => {
    const circle = { lng: -74.8, lat: 10.97, radiusM: 200 };
    for (let i = 0; i < 300; i += 1) {
      const p = randomPointInCircle(circle);
      const dx = (p.lng - circle.lng) * 111_320 * Math.cos((circle.lat * Math.PI) / 180);
      const dy = (p.lat - circle.lat) * 111_320;
      expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(200.001);
    }
  });
});
