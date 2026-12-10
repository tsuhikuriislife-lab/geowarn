export const VISIT_RESULTS = ['Visitada', 'No había nadie', 'Hay que volver'] as const;
export type VisitResult = (typeof VISIT_RESULTS)[number];

export interface Visit {
  resultado: VisitResult;
  nota: string;
  fecha: string;
}

export type Visits = Record<string, Visit>;

const KEY = 'geowarn-visitas';

export function readVisits(): Visits {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Visits) : {};
  } catch {
    return {};
  }
}

/** Devuelve false si el celular no dejó guardar. */
export function saveVisits(visits: Visits): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(visits));
    return true;
  } catch {
    return false;
  }
}

/** Entre comillas y sin fórmulas: Excel ejecutaría un texto que empiece por =, +, - o @. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function visitsToCsv(visits: Visits): string {
  const rows = Object.entries(visits).map(([id, v]) => [id, v.resultado, v.nota, v.fecha].map(cell).join(','));
  return ['id_inmueble,resultado,nota,fecha', ...rows].join('\r\n');
}
