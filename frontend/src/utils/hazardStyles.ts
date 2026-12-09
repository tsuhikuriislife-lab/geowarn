import type { PathOptions } from 'leaflet';
import type { HazardFeature, LayerFilters } from '../types/geowarn';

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
  punto: {
    high: '#ef4444',
    medium: '#f59e0b',
    low: '#10b981',
    default: '#a855f7',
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

export function getFeatureStyle(feature: HazardFeature, isSelected = false): PathOptions {
  const props = feature.properties ?? {};
  const elemento = props.elemento;
  const tipo = String(props.tipo_amenaza ?? '');
  const nivel = String(props.nivel_amenaza ?? '').toLowerCase();

  if (elemento === 'cauce' || feature.geometry?.type === 'LineString' || feature.geometry?.type === 'MultiLineString') {
    return {
      color: isSelected ? '#ffffff' : HAZARD_COLORS.cauce.stroke,
      weight: isSelected ? 5 : 3.5,
      opacity: 0.95,
      dashArray: elemento === 'cauce' ? '6 4' : undefined,
    };
  }

  let color = '#64748b';
  let fillColor = '#94a3b8';

  if (tipo === 'inundacion') {
    color = nivel === 'alta' ? HAZARD_COLORS.inundacion.alta : HAZARD_COLORS.inundacion.media;
    fillColor = nivel === 'alta' ? HAZARD_COLORS.inundacion.fillAlta : HAZARD_COLORS.inundacion.fillMedia;
  } else if (tipo === 'deslizamiento') {
    color = nivel === 'alta' ? HAZARD_COLORS.deslizamiento.alta : HAZARD_COLORS.deslizamiento.media;
    fillColor = nivel === 'alta' ? HAZARD_COLORS.deslizamiento.fillAlta : HAZARD_COLORS.deslizamiento.fillMedia;
  } else if (tipo === 'incendio_forestal') {
    color = nivel === 'alta' ? HAZARD_COLORS.incendio_forestal.alta : HAZARD_COLORS.incendio_forestal.media;
    fillColor = nivel === 'alta' ? HAZARD_COLORS.incendio_forestal.fillAlta : HAZARD_COLORS.incendio_forestal.fillMedia;
  }

  return {
    color: isSelected ? '#f8fafc' : color,
    weight: isSelected ? 3.5 : nivel === 'alta' ? 2.2 : 1.5,
    opacity: 0.95,
    fillColor,
    fillOpacity: nivel === 'alta' ? 0.45 : 0.25,
  };
}

export function getPointColor(feature: HazardFeature): string {
  const props = feature.properties ?? {};
  const level = String(props.risk_level ?? props.nivel_amenaza ?? '').toLowerCase();
  const rawScore = typeof props.risk_score === 'number' ? props.risk_score : null;
  const score = rawScore !== null ? (rawScore <= 1 ? rawScore * 100 : rawScore) : null;

  if (
    level.includes('crit') ||
    level.includes('alt') ||
    level.includes('high') ||
    (score !== null && score >= 70)
  ) {
    return HAZARD_COLORS.punto.high;
  }
  if (level.includes('med') || (score !== null && score >= 40)) {
    return HAZARD_COLORS.punto.medium;
  }
  if (level.includes('baj') || level.includes('low') || (score !== null && score < 40)) {
    return HAZARD_COLORS.punto.low;
  }
  return HAZARD_COLORS.punto.default;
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
