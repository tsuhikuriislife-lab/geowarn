import L from 'leaflet';
import type { HazardFeature } from '../types/geowarn';
import { RISK_COLORS, RISK_LABELS, type RiskLevel } from './riskLevels';

const HOUSE_PATH = 'M12 2.5 1.8 11.4h2.9v9.1h14.6v-9.1h2.9z';
const DOOR_PATH = 'M9.7 20.5v-5.8h4.6v5.8z';

/** Casa como elemento HTML, para los pocos puntos que añade el usuario. */
export function createHouseIcon(level: RiskLevel, isSelected = false): L.DivIcon {
  const waves = level === 'critico' ? '<i class="house-wave"></i><i class="house-wave late"></i>' : '';
  return L.divIcon({
    className: `house-icon${isSelected ? ' is-selected' : ''}`,
    iconSize: [0, 0],
    html: `${waves}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${HOUSE_PATH}" fill="${RISK_COLORS[level]}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><path d="${DOOR_PATH}" fill="#fff"/></svg>`,
  });
}

let houseScale = 1;
let showLetters = false;

/** Ajustes de visualización elegidos por el usuario. */
export function setHouseStyle(scale: number, letters: boolean): void {
  houseScale = scale;
  if (letters !== showLetters) sprites.clear();
  showLetters = letters;
}

/** Casas pequeñas con el mapa alejado y grandes al acercarse. */
export function getHouseSize(zoom: number): number {
  return getBaseSize(zoom) * houseScale;
}

function getBaseSize(zoom: number): number {
  if (zoom <= 11) return 7;
  if (zoom === 12) return 9;
  if (zoom === 13) return 14;
  if (zoom === 14) return 22;
  return 28;
}

const SPRITE_PX = 96;
const SPRITE_UNITS = 28; // el dibujo ocupa 24; el resto es margen para borde y sombra
const sprites = new Map<RiskLevel, HTMLCanvasElement>();

/** Dibuja la casa una sola vez por color; después solo se copia la imagen. */
function getSprite(level: RiskLevel): HTMLCanvasElement {
  const cached = sprites.get(level);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_PX;
  canvas.height = SPRITE_PX;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(SPRITE_PX / SPRITE_UNITS, SPRITE_PX / SPRITE_UNITS);
    ctx.translate(2, 2);
    const house = new Path2D(HOUSE_PATH);
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.shadowColor = 'rgba(16, 47, 47, 0.45)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    ctx.stroke(house);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = RISK_COLORS[level];
    ctx.fill(house);
    ctx.stroke(house);
    if (showLetters) {
      // C, A, M o B: el nivel se entiende sin depender del color
      ctx.fillStyle = level === 'medio' ? '#1f1f1f' : '#fff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(RISK_LABELS[level][0], 12, 18.5);
    } else {
      ctx.fillStyle = '#fff';
      ctx.fill(new Path2D(DOOR_PATH));
    }
  }
  sprites.set(level, canvas);
  return canvas;
}

/** Partes internas de Leaflet que usa la casa; no figuran en sus tipos. */
interface HouseInternals {
  _map: L.Map;
  _point: L.Point;
  _radius: number;
  _renderer: { _drawing: boolean; _ctx: CanvasRenderingContext2D };
  _empty(): boolean;
  options: { level: RiskLevel };
  hovered?: boolean;
}

const HOVER_SCALE = 1.3;

/** Casa dibujada en el lienzo compartido del mapa: cientos de ellas no frenan el movimiento. */
const CanvasHouse = L.CircleMarker.extend({
  _project(this: HouseInternals) {
    // El radio define la zona que responde al ratón y la que se redibuja.
    this._radius = (getHouseSize(this._map.getZoom()) * HOVER_SCALE) / 2 + 2;
    (L.CircleMarker.prototype as unknown as { _project(): void })._project.call(this);
  },
  _updatePath(this: HouseInternals) {
    if (!this._renderer._drawing || this._empty()) return;
    const scale = (this.hovered ? HOVER_SCALE : 1) * (SPRITE_UNITS / 24);
    const size = getHouseSize(this._map.getZoom()) * scale;
    this._renderer._ctx.drawImage(
      getSprite(this.options.level),
      this._point.x - size / 2,
      this._point.y - size / 2,
      size,
      size
    );
  },
}) as unknown as new (latlng: L.LatLngExpression, options: L.CircleMarkerOptions & { level: RiskLevel }) => L.CircleMarker;

export type HouseLayer = L.CircleMarker & { house: HazardFeature; hovered?: boolean };

export function createCanvasHouse(house: HazardFeature, latlng: L.LatLngExpression, level: RiskLevel): HouseLayer {
  const layer = new CanvasHouse(latlng, { level, bubblingMouseEvents: false }) as HouseLayer;
  layer.house = house;
  return layer;
}
