import type { VisionMode } from './riskLevels';

/** Una vuelta completa: 1 minuto y 45 segundos. */
export const TURN_SECONDS = 105;

export type Ring = Array<[lng: number, lat: number]>;

export interface GlobePalette {
  background: string;
  ocean: string;
  coast: string;
  /** Opacidad de la cuadrícula. */
  grid: number;
  stars: boolean;
  /** Colores de la tierra de polo a polo: [latitud, color]. */
  land: Array<[lat: number, color: string]>;
}

const flat = (color: string): GlobePalette['land'] => [[90, color], [-90, color]];

const PALETTES: Record<'light' | 'dark' | 'lightAccessible' | 'darkAccessible', GlobePalette> = {
  light: { background: 'radial-gradient(circle, #f7fcfa, #cfe2ec)', ocean: '#3f97cf', coast: '#2f7d57', grid: 0.16, stars: false, land: [[90, '#ffffff'], [72, '#e9f3ee'], [58, '#58ab72'], [28, '#c3bf77'], [0, '#3fa565'], [-28, '#a9b869'], [-55, '#58ab72'], [-66, '#ffffff'], [-90, '#ffffff']] },
  dark: { background: 'radial-gradient(circle, #10243a, #050a12)', ocean: '#12365c', coast: '#7fd0b4', grid: 0.07, stars: true, land: [[90, '#c3d7de'], [70, '#9fc0c4'], [58, '#2d7564'], [28, '#527551'], [0, '#1f7a58'], [-28, '#4d7150'], [-58, '#2d7564'], [-68, '#c3d7de'], [-90, '#c3d7de']] },
  // Azul oscuro contra crema: se distinguen por claridad, sin depender del tono
  lightAccessible: { background: 'radial-gradient(circle, #ffffff, #dfe6ea)', ocean: '#00558c', coast: '#3d3420', grid: 0.14, stars: false, land: flat('#f6e7bd') },
  darkAccessible: { background: 'radial-gradient(circle, #0d1a26, #04080d)', ocean: '#003f6b', coast: '#ffffff', grid: 0.1, stars: true, land: flat('#e6d3a0') },
};

export function getGlobePalette(vision: VisionMode, dark: boolean): GlobePalette {
  if (vision !== 'normal') return dark ? PALETTES.darkAccessible : PALETTES.lightAccessible;
  return dark ? PALETTES.dark : PALETTES.light;
}

/** Colores de la tierra cada 5°, de norte a sur. */
export const LAND_STEPS = 37;

export function getLandColors(land: GlobePalette['land']): string[] {
  const rgb = (css: string) => [1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16));
  return Array.from({ length: LAND_STEPS }, (_, step) => {
    const lat = 90 - (step * 180) / (LAND_STEPS - 1);
    const next = Math.max(1, land.findIndex(([stop]) => stop <= lat));
    const [[north, from], [south, to]] = [land[next - 1], land[next]];
    const t = (north - lat) / (north - south);
    const [a, b] = [rgb(from), rgb(to)];
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
  });
}

/** Evita saltos de 180° a -180°: deja la línea continua, aunque se salga del mapa. */
export function continueRing(ring: Ring): Ring {
  let shift = 0;
  const out: Ring = ring.map(([lng, lat], i) => {
    if (i > 0) {
      const step = lng - ring[i - 1][0];
      if (step > 180) shift -= 360;
      else if (step < -180) shift += 360;
    }
    return [lng + shift, lat];
  });
  const [first] = out;
  const last = out[out.length - 1];
  // Si da la vuelta al mundo (Antártida), se cierra pasando por el polo
  if (first && Math.abs(last[0] - first[0]) > 180) {
    const pole = first[1] < 0 ? -90 : 90;
    out.push([last[0], pole], [first[0], pole]);
  }
  return out;
}

/** Punto de la esfera de radio 1 donde cae una coordenada, con el mapa pegado encima. */
export function toSphere(lat: number, lng: number): [number, number, number] {
  const phi = ((lng + 180) * Math.PI) / 180;
  const theta = ((90 - lat) * Math.PI) / 180;
  return [-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)];
}

/** Giro e inclinación que dejan una coordenada justo frente a la cámara. */
export function facingAngles(lat: number, lng: number): { spin: number; pitch: number } {
  const [x, , z] = toSphere(lat, lng);
  return { spin: -Math.atan2(x, z), pitch: (lat * Math.PI) / 180 };
}

/** Cuánto girar para llegar a un ángulo por el camino más corto: de −π a π. */
export function shortestTurn(from: number, to: number): number {
  const turn = (to - from) % (Math.PI * 2);
  if (turn > Math.PI) return turn - Math.PI * 2;
  return turn < -Math.PI ? turn + Math.PI * 2 : turn;
}

const MASK_WIDTH = 4096;
const MASK_HEIGHT = 2048;

/** Mapamundi plano, sin colores de tema: rojo = tierra, verde = costa, azul = cuadrícula. */
function paintMask(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, land: Ring[][]): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, MASK_WIDTH, MASK_HEIGHT);
  // Sumar los colores deja cada dato en su canal
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = '#f00';
  ctx.strokeStyle = '#0f0';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  for (const rings of land) {
    // Repetido a los lados solo si cruza el borde del mapa
    const crosses = rings.some((ring) => ring.some(([lng]) => Math.abs(lng) > 180));
    for (const offset of crosses ? [-360, 0, 360] : [0]) {
      ctx.beginPath();
      for (const ring of rings) {
        ring.forEach(([lng, lat], i) => {
          const x = ((lng + offset + 180) / 360) * MASK_WIDTH;
          const y = ((90 - lat) / 180) * MASK_HEIGHT;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
      }
      ctx.fill('evenodd');
      ctx.stroke();
    }
  }
  ctx.strokeStyle = '#00f';
  ctx.beginPath();
  for (let i = 1; i < 12; i++) {
    ctx.moveTo((i / 12) * MASK_WIDTH, 0);
    ctx.lineTo((i / 12) * MASK_WIDTH, MASK_HEIGHT);
  }
  for (let i = 1; i < 6; i++) {
    ctx.moveTo(0, (i / 6) * MASK_HEIGHT);
    ctx.lineTo(MASK_WIDTH, (i / 6) * MASK_HEIGHT);
  }
  ctx.stroke();
}

/** Descarga los continentes y pinta la máscara; sirve dentro y fuera de un worker. */
export async function loadMask(): Promise<ImageBitmap> {
  const res = await fetch('/data/continentes.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const land = ((await res.json()) as Ring[][]).map((rings) => rings.map(continueRing));
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(MASK_WIDTH, MASK_HEIGHT);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Sin lienzo');
    paintMask(ctx, land);
    return canvas.transferToImageBitmap();
  }
  const canvas = document.createElement('canvas');
  canvas.width = MASK_WIDTH;
  canvas.height = MASK_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Sin lienzo');
  paintMask(ctx, land);
  return createImageBitmap(canvas);
}
