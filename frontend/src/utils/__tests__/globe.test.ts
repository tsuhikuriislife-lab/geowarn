import { describe, expect, it } from 'vitest';
import { continueRing, toSphere, type Ring } from '../globe';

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
});
