import type { HazardFeature } from './geowarn';
import type { PublicProperty } from './plan';
import type { RiskLevel } from '../utils/riskLevels';

/** Una zona o un inmueble. */
export type Scope = 'zona' | 'inmueble';

export interface RecordEntry {
  ambito: Scope;
  objetivo: string;
  id_zona: string;
  nombre: string;
  barrio: string;
  clase: 'evento' | 'visita' | 'agendada' | 'reporte';
  fecha: string;
  titulo: string;
  detalle: string;
}

export interface ZoneHistory {
  id_zona: string;
  nombre_zona: string;
  tipo_amenaza: string;
  nivel_zona: RiskLevel;
  total_eventos: number;
  por_tipo: Record<string, number>;
  recientes: Array<{ fecha: string; tipo_evento: string; barrio: string; viviendas_afectadas: number }>;
}

export interface PropertyHistory {
  casa: PublicProperty & { barrio: string; eventos_previos: number; fecha_ultimo_evento: string | null };
  zona: ZoneHistory;
}

export interface HistoryItem {
  fecha: string;
  titulo: string;
  detalle: string;
}

export interface FamilyHome extends PropertyHistory {
  proxima_visita: string | null;
  historial: HistoryItem[];
  visitas_zona: HistoryItem[];
  aviso_pendiente: boolean;
  voluntario: boolean;
  geojson: HazardFeature;
}

export interface ReportDraft {
  tipo: Scope;
  latitud: number;
  longitud: number;
  descripcion: string;
}

export interface Report extends ReportDraft {
  id: string;
  origen: 'anonimo' | 'familia';
  estado: 'pendiente' | 'aprobado';
  creado: string;
}

export interface EmergencyAlert {
  id: string;
  id_inmueble: string;
  barrio: string;
  mensaje: string;
  creado: string;
}

/** Punto señalado en el mapa que no es una casa ni una zona conocida. */
export interface MapMark {
  id: string;
  lat: number;
  lng: number;
  label: string;
  kind: 'elegido' | 'pendiente' | 'aprobado' | 'encuentro';
}
