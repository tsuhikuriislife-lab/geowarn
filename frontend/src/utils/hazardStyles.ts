import type { PathOptions } from 'leaflet';
import type { HazardFeature, LayerFilters } from '../types/geowarn';
import { MAP_INK, RISK_COLORS, type RiskLevel } from './riskLevels';

export const HAZARD_COLORS = {
  inundacion: {
    alta: '#1d4ed8',
    media: '#60a5fa',
    fillAlta: '#2563eb',
    fillMedia: '#93c5fd',
  },
  deslizamiento: {
    alta: '#c2410c',
    media: '#f97316',
    fillAlta: '#ea580c',
    fillMedia: '#fdba74',
  },
  incendio_forestal: {
    alta: '#b91c1c',
    media: '#ef4444',
    fillAlta: '#dc2626',
    fillMedia: '#fca5a5',
  },
  cauce: {
    stroke: '#06b6d4',
  },
} as const;

export function getHazardLabel(tipo?: string, elemento?: string): string {
  if (elemento === 'cauce') return 'Cauce / Cuerpo de agua';
  if (elemento === 'punto_riesgo') return 'Punto de riesgo';
  switch (tipo) {
    case 'inundacion':
      return 'Inundación';
    case 'deslizamiento':
      return 'Deslizamiento';
    case 'incendio_forestal':
      return 'Incendio forestal';
    default:
      return tipo || 'Elemento GeoJSON';
  }
}

/** Las zonas toman el color de su nivel de riesgo; el polígono interior (amenaza alta) es más intenso. */
export function getFeatureStyle(
  feature: HazardFeature,
  isSelected = false,
  zoneLevel?: RiskLevel
): PathOptions {
  const props = feature.properties ?? {};
  const elemento = props.elemento;
  const nivel = String(props.nivel_amenaza ?? '').toLowerCase();

  if (elemento === 'cauce' || feature.geometry?.type === 'LineString' || feature.geometry?.type === 'MultiLineString') {
    return {
      color: isSelected ? MAP_INK.selected : HAZARD_COLORS.cauce.stroke,
      weight: isSelected ? 5 : 3.5,
      opacity: 0.95,
      dashArray: elemento === 'cauce' ? '6 4' : undefined,
    };
  }

  const color = zoneLevel ? RISK_COLORS[zoneLevel] : '#64748b';
  const fillColor = color;

  return {
    color: isSelected ? MAP_INK.selected : color,
    dashArray: '6 4',
    weight: isSelected ? 3.5 : nivel === 'alta' ? 2.2 : 1.5,
    opacity: 0.95,
    fillColor,
    fillOpacity: nivel === 'alta' ? 0.32 : 0.2,
  };
}

export function shouldShowFeature(feature: HazardFeature, filters: LayerFilters): boolean {
  const props = feature.properties ?? {};
  const geomType = feature.geometry?.type;
  const elemento = props.elemento;
  const tipo = String(props.tipo_amenaza ?? '');
  const nivel = String(props.nivel_amenaza ?? '').toLowerCase();

  if (geomType === 'Point' || geomType === 'MultiPoint') {
    return filters.riskPoints;
  }

  if (elemento === 'cauce') {
    return filters.cauces;
  }

  if (tipo === 'inundacion' && !filters.inundacion) return false;
  if (tipo === 'deslizamiento' && !filters.deslizamiento) return false;
  if (tipo === 'incendio_forestal' && !filters.incendio_forestal) return false;

  if (nivel === 'alta' && !filters.alta) return false;
  if (nivel === 'media' && !filters.media) return false;

  return true;
}
