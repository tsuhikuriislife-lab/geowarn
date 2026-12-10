import L from 'leaflet';
import { RISK_COLORS, type RiskLevel } from './riskLevels';

const HOUSE_PATH = 'M12 2.5 1.8 11.4h2.9v9.1h14.6v-9.1h2.9z';
const DOOR_PATH = 'M9.7 20.5v-5.8h4.6v5.8z';

/** Casa del color del riesgo. Las críticas emiten una onda suave por segundo. */
export function createHouseIcon(level: RiskLevel, isSelected = false): L.DivIcon {
  const waves = level === 'critico' ? '<i class="house-wave"></i><i class="house-wave late"></i>' : '';
  return L.divIcon({
    className: `house-icon${isSelected ? ' is-selected' : ''}`,
    iconSize: [0, 0],
    html: `${waves}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${HOUSE_PATH}" fill="${RISK_COLORS[level]}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><path d="${DOOR_PATH}" fill="#fff"/></svg>`,
  });
}

/** Casas pequeñas con el mapa alejado y grandes al acercarse. */
export function getHouseSize(zoom: number): number {
  if (zoom <= 11) return 7;
  if (zoom === 12) return 9;
  if (zoom === 13) return 14;
  if (zoom === 14) return 22;
  return 28;
}
