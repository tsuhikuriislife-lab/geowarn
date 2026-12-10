import { describe, expect, it } from 'vitest';
import { continueRing, facingAngles, getGlobePalette, getLandColors, LAND_STEPS, shortestTurn, toSphere, type Ring } from '../globe';

describe('globe', () => {
  it('keeps a coast that crosses the 180° line continuous', () => {
    const ring: Ring = [[170, 60], [-170, 60], [-170, 70], [170, 70], [170, 60]];
    expect(continueRing(ring).map(([lng]) => lng)).toEqual([170, 190, 190, 170, 170]);
  });

  it('closes a ring around the world through the pole', () => {
    const ring: Ring = [[-180, -70], [-60, -70], [60, -70], [180, -70]];
    expect(continueRing(ring).slice(-2)).toEqual([[180, -90], [-180, -90]]);
  });

  it('places coordinates where the map texture has them', () => {
    const close = (point: number[], expected: number[]) => point.forEach((v, i) => expect(v).toBeCloseTo(expected[i]));
    close(toSphere(90, 0), [0, 1, 0]);
    close(toSphere(0, -90), [0, 0, 1]);
    close(toSphere(0, 0), [1, 0, 0]);
  });

  it('turns a place to face the camera', () => {
    const { spin, pitch } = facingAngles(10.98, -74.8);
    const [x, y, z] = toSphere(10.98, -74.8);
    const turnedX = x * Math.cos(spin) + z * Math.sin(spin);
    const turnedZ = z * Math.cos(spin) - x * Math.sin(spin);
    expect(turnedX).toBeCloseTo(0);
    expect(y * Math.cos(pitch) - turnedZ * Math.sin(pitch)).toBeCloseTo(0);
    expect(y * Math.sin(pitch) + turnedZ * Math.cos(pitch)).toBeCloseTo(1);
  });

  it('never turns more than half a turn', () => {
    expect(shortestTurn(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(-0.2);
    expect(shortestTurn(Math.PI * 20 - 0.1, 0.1)).toBeCloseTo(0.2);
    expect(shortestTurn(1, 2)).toBeCloseTo(1);
  });

  it('blends the land colors from pole to pole', () => {
    for (const dark of [true, false]) {
      const colors = getLandColors(getGlobePalette('normal', dark).land);
      expect(colors).toHaveLength(LAND_STEPS);
      for (const color of colors) expect(color).toMatch(/^rgb\(\d+,\d+,\d+\)$/);
    }
    expect(getLandColors(getGlobePalette('normal', false).land)[18]).toBe('rgb(63,165,101)');
  });
});
