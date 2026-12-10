import type { RiskLevel } from '../utils/riskLevels';

export type Role = 'publico' | 'familia' | 'campo' | 'equipo';

export const ROLE_LABELS: Record<Exclude<Role, 'publico'>, { short: string; full: string }> = {
  equipo: { short: 'Equipo de prevención', full: 'Equipo responsable de la prevención del riesgo' },
  campo: { short: 'Funcionario de campo', full: 'Funcionario de campo' },
  familia: { short: 'Mi familia', full: 'Familia' },
};
export type Measure = 'reubicar' | 'mitigar' | 'vigilar' | 'comunicar';

export const MEASURES: Measure[] = ['reubicar', 'mitigar', 'vigilar', 'comunicar'];

export const MEASURE_INFO: Record<Measure, { label: string; emoji: string; hint: string }> = {
  reubicar: { label: 'Reubicar', emoji: '🏠', hint: 'Mudar a la familia: reforzar la casa no basta.' },
  mitigar: { label: 'Mitigar', emoji: '🛠️', hint: 'La familia se queda y se hacen obras.' },
  vigilar: { label: 'Vigilar', emoji: '👁️', hint: 'Visitar y evitar que se construya más.' },
  comunicar: { label: 'Comunicar', emoji: '📣', hint: 'Informar a la familia qué hacer.' },
};

export type LevelCounts = Record<RiskLevel, number>;
export type MeasureCounts = Record<Measure, { inmuebles: number; personas: number }>;

/** Pesos colombianos, con precios ficticios de referencia. */
export interface PlanCosts {
  plan: number;
  canalizacion: number;
  casas_a_intervenir: number;
  reubicar_todo: number;
}

export interface ZonePlan {
  orden: number;
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  localidad: string;
  nivel_zona: RiskLevel;
  inmuebles: number;
  personas: number;
  medida_principal: Measure;
  obra: string;
  medidas: MeasureCounts;
  justificacion: string;
  antes: LevelCounts;
  despues: LevelCounts & { sin_exposicion: number };
  criticos_que_bajan: number;
  vulnerables_en_critico: number;
  costos: PlanCosts;
}

export interface PreventionPlan {
  supuestos: string[];
  meta: {
    criticos_antes: number;
    criticos_despues: number;
    inmuebles_que_bajan: number;
    personas_que_bajan: number;
    con_canalizacion: { criticos_despues: number; inmuebles_que_bajan: number; personas_que_bajan: number };
    personas_en_critico: number;
    vulnerables_en_critico: {
      menores_5: number;
      adultos_mayores: number;
      personas_discapacidad: number;
    };
    antes: LevelCounts;
    despues: LevelCounts & { sin_exposicion: number };
  };
  medidas: MeasureCounts;
  costos: PlanCosts & { supuestos: string[] };
  zonas: ZonePlan[];
}

export interface PublicProperty {
  id_inmueble: string;
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  nivel_riesgo: RiskLevel;
  que_hacer: string[];
  /** Casa agregada por el equipo: el nivel es el de su zona. */
  por_evaluar?: boolean;
}

export interface HouseFilter {
  localidad: string;
  barrio: string;
  id_zona: string;
  tipo_amenaza: string;
  nivel_riesgo: string;
  medida: string;
  construccion: string;
}

export const EMPTY_FILTER: HouseFilter = {
  localidad: '',
  barrio: '',
  id_zona: '',
  tipo_amenaza: '',
  nivel_riesgo: '',
  medida: '',
  construccion: '',
};
