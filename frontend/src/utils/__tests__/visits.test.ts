import { describe, expect, it } from 'vitest';
import { getScheduled, getTargetVisits, isLate, mergeVisits, newVisitId, visitsToCsv, type Visit } from '../visits';

const visit = (changes: Partial<Visit>): Visit => ({
  id: 'a', tipo: 'inmueble', objetivo: 'INM-00001', estado: 'agendada', fecha: '2026-12-20 09:00', resultado: '', nota: '', ...changes,
});

describe('visits', () => {
  it('keeps unsent changes over the server copy, without duplicates', () => {
    const merged = mergeVisits([visit({}), visit({ id: 'b' })], [visit({ estado: 'hecha' })]);
    expect(merged.map((v) => [v.id, v.estado])).toEqual([['a', 'hecha'], ['b', 'agendada']]);
  });

  it('sorts the schedule by date and leaves out done or cancelled visits', () => {
    const list = [visit({ id: 'x', fecha: '2027-01-01 08:00' }), visit({ id: 'y' }), visit({ id: 'z', estado: 'cancelada' })];
    expect(getScheduled(list).map((v) => v.id)).toEqual(['y', 'x']);
  });

  it('separates the visits of a zone from those of a house', () => {
    const list = [visit({ id: 'x', tipo: 'zona', objetivo: 'ZD-01' }), visit({ id: 'y', estado: 'hecha' })];
    expect(getTargetVisits(list, { tipo: 'inmueble', objetivo: 'INM-00001' })).toMatchObject({ next: undefined, last: { id: 'y' } });
  });

  it('marks overdue visits', () => {
    expect(isLate(visit({}), '2026-12-21 00:00')).toBe(true);
    expect(isLate(visit({}), '2026-12-19 00:00')).toBe(false);
  });

  it('creates ids the server accepts', () => {
    expect(newVisitId()).toMatch(/^[0-9a-f]{24}$/);
  });

  it('exports CSV without spreadsheet formulas', () => {
    const csv = visitsToCsv([visit({ nota: '=HYPERLINK("x")' })]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv.split('\r\n')).toHaveLength(2);
  });
});
