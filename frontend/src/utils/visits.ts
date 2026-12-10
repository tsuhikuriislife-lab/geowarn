import type { Scope } from '../types/records';
import { localNow } from './dates';

export const VISIT_RESULTS = ['Visitada', 'No había nadie', 'Hay que volver'] as const;
export type VisitResult = (typeof VISIT_RESULTS)[number];

export interface VisitTarget {
  tipo: Scope;
  objetivo: string;
}

export interface Visit extends VisitTarget {
  id: string;
  estado: 'agendada' | 'hecha' | 'cancelada';
  fecha: string;
  resultado: VisitResult | '';
  nota: string;
}

const KEY = 'geowarn-visitas-por-enviar';
let memory: Visit[] = [];

/** Visitas que aún no llegan al servidor; sobreviven si se cierra la página sin internet. */
export function readQueue(): Visit[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(saved)) return saved as Visit[];
  } catch {
    // Sin almacenamiento se usa la copia en memoria
  }
  return memory;
}

export function writeQueue(queue: Visit[]): void {
  memory = queue;
  try {
    localStorage.setItem(KEY, JSON.stringify(queue));
  } catch {
    // Queda en memoria mientras la página siga abierta
  }
}

/** Lo que falta por enviar manda sobre lo que dice el servidor. */
export function mergeVisits(server: Visit[], queue: Visit[]): Visit[] {
  return [...new Map([...server, ...queue].map((v) => [v.id, v])).values()];
}

/** `crypto.randomUUID` no existe al abrir la página por IP desde un celular. */
export function newVisitId(): string {
  return [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function getScheduled(visits: Visit[]): Visit[] {
  return visits.filter((v) => v.estado === 'agendada').sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export function getTargetVisits(visits: Visit[], { tipo, objetivo }: VisitTarget): { next?: Visit; last?: Visit } {
  const own = visits.filter((v) => v.tipo === tipo && v.objetivo === objetivo);
  return {
    next: getScheduled(own)[0],
    last: own.filter((v) => v.estado === 'hecha').sort((a, b) => b.fecha.localeCompare(a.fecha))[0],
  };
}

export const isLate = (visit: Visit, now = localNow()): boolean => visit.estado === 'agendada' && visit.fecha < now;

/** Entre comillas y sin fórmulas: Excel ejecutaría un texto que empiece por =, +, - o @. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function visitsToCsv(visits: Visit[]): string {
  const rows = visits.map((v) => [v.tipo, v.objetivo, v.estado, v.fecha, v.resultado, v.nota].map(cell).join(','));
  return ['tipo,objetivo,estado,fecha,resultado,nota', ...rows].join('\r\n');
}
