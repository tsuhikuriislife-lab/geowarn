import type { HazardFeature } from '../types/geowarn';

export type RiskLevel = 'critico' | 'alto' | 'medio' | 'bajo';

export const RISK_LEVELS: RiskLevel[] = ['critico', 'alto', 'medio', 'bajo'];

/** Cómo se distinguen los niveles: solo color, o también con letras o figuras. */
export type VisionMode = 'normal' | 'letras' | 'figuras';

const NORMAL: Record<RiskLevel, string> = { critico: '#d92d3a', alto: '#f07b1d', medio: '#f2c200', bajo: '#2e9e5b' };
// Se distinguen por claridad además de por tono
const ACCESSIBLE: Record<RiskLevel, string> = { critico: '#1f1f1f', alto: '#d55e00', medio: '#f0e442', bajo: '#0072b2' };

export function getPalette(vision: VisionMode, dark: boolean): Record<RiskLevel, string> {
  if (vision === 'normal') return NORMAL;
  // El negro no se ve sobre el mapa oscuro
  return dark ? { ...ACCESSIBLE, critico: '#f4f4f4' } : ACCESSIBLE;
}

export const RISK_COLORS: Record<RiskLevel, string> = { ...NORMAL };
/** Borde de la zona seleccionada. */
export const MAP_INK = { selected: '#102f2f' };

/** Cambia los colores en toda la app. */
export function applyTheme(vision: VisionMode, dark: boolean): void {
  Object.assign(RISK_COLORS, getPalette(vision, dark));
  MAP_INK.selected = dark ? '#ffffff' : '#102f2f';
  const { dataset } = document.documentElement;
  dataset.palette = vision === 'normal' ? 'normal' : 'accesible';
  dataset.theme = dark ? 'oscuro' : 'claro';
}

/** "crítico", "alto"…: para acompañar a «riesgo». */
export const riskName = (level: RiskLevel): string => RISK_LABELS[level].toLowerCase().replace(/a$/, 'o');

export const RISK_LABELS: Record<RiskLevel, string> = {
  critico: 'Crítica',
  alto: 'Alta',
  medio: 'Media',
  bajo: 'Baja',
};

/** Puntaje 0–100, acepte el backend 0–1 o 0–100. */
export function getScore(feature: HazardFeature): number | null {
  const p = feature.properties ?? {};
  if (typeof p.indice_riesgo === 'number') return p.indice_riesgo;
  if (typeof p.risk_score !== 'number') return null;
  return p.risk_score <= 1 ? p.risk_score * 100 : p.risk_score;
}

/** El nivel explícito manda; el puntaje (rangos del backend) es el respaldo. */
export function getRiskLevel(feature: HazardFeature): RiskLevel {
  const p = feature.properties ?? {};
  const level = String(p.nivel_riesgo ?? p.risk_level ?? '').toLowerCase();
  if (level.startsWith('crit')) return 'critico';
  if (level.startsWith('alt')) return 'alto';
  if (level.startsWith('med')) return 'medio';
  if (level.startsWith('baj')) return 'bajo';
  const score = getScore(feature) ?? 0;
  if (score >= 75) return 'critico';
  if (score >= 55) return 'alto';
  if (score >= 35) return 'medio';
  return 'bajo';
}

export interface ZoneRisk {
  level: RiskLevel;
  critical: number;
  total: number;
  /** Posición en el plan de prevención. */
  order: number;
}
