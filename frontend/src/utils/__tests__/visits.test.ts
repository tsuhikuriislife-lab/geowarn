import { describe, expect, it } from 'vitest';
import { visitsToCsv } from '../visits';

describe('visits', () => {
  it('exports visits without letting a note become a formula or break the row', () => {
    const csv = visitsToCsv({
      'INM-00001': { resultado: 'Visitada', nota: '=1+1, "grieta"', fecha: '2026-12-10 09:00' },
    });
    expect(csv).toBe('id_inmueble,resultado,nota,fecha\r\n"INM-00001","Visitada","\'=1+1, ""grieta""","2026-12-10 09:00"');
  });
});
