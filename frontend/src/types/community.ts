import type { RiskLevel } from '../utils/riskLevels';

/** Qué hacer en una zona si se cae el internet. Los lugares son ficticios. */
export interface CommunityZone {
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  punto: { latitud: number; longitud: number; metros: number; minutos: number; rumbo: string } | null;
  umbral_lluvia_mm_h: number | null;
  observar: string;
  senales: { AMARILLO: string; ROJO: string };
  codigo: string;
}

export interface CommunityBoardZone extends CommunityZone {
  orden: number;
  nivel_zona: RiskLevel;
  probabilidad_pct: number;
  personas_expuestas: number;
  grupos: Array<{ casas: number; principal: string | null; suplente: string | null }>;
  /** null: nadie ha reportado. No significa que la zona esté segura. */
  estado: { nivel: 'amarillo' | 'rojo'; ruta: 'ok' | 'bloqueada'; simulacro: boolean; creado: string } | null;
}

export interface AddedHouse {
  id_inmueble: string;
  id_zona: string;
  barrio: string;
  latitud: number;
  longitud: number;
}

export interface FamilyAccess {
  id_inmueble: string;
  clave: string;
}
