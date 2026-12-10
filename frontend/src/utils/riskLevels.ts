import type { HazardFeature, HazardFeatureCollection } from '../types/geowarn';

export type RiskLevel = 'critico' | 'alto' | 'medio' | 'bajo';

export const RISK_LEVELS: RiskLevel[] = ['critico', 'alto', 'medio', 'bajo'];

export const RISK_COLORS: Record<RiskLevel, string> = {
  critico: '#d92d3a',
  alto: '#f07b1d',
  medio: '#f2c200',
  bajo: '#2e9e5b',
};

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
}

/**
 * Nivel de cada zona según sus inmuebles:
 * crítica si ≥10 % son críticos, alta si ≥5 %, media si ≥25 % son críticos o altos, y baja en otro caso.
 */
export function getZoneRisks(houses: HazardFeatureCollection | null): Record<string, ZoneRisk> {
  const counts: Record<string, { critical: number; high: number; total: number }> = {};
  for (const house of houses?.features ?? []) {
    const id = house.properties?.id_zona;
    if (!id) continue;
    const c = (counts[id] ??= { critical: 0, high: 0, total: 0 });
    const level = getRiskLevel(house);
    c.total += 1;
    if (level === 'critico') c.critical += 1;
    if (level === 'alto') c.high += 1;
  }
  const risks: Record<string, ZoneRisk> = {};
  for (const [id, { critical, high, total }] of Object.entries(counts)) {
    const share = critical / total;
    const level: RiskLevel =
      share >= 0.1 ? 'critico' : share >= 0.05 ? 'alto' : (critical + high) / total >= 0.25 ? 'medio' : 'bajo';
    risks[id] = { level, critical, total };
  }
  return risks;
}
