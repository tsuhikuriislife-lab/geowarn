import type { VisionMode } from './riskLevels';

/** Una vuelta completa: 1 minuto y 45 segundos. */
export const TURN_SECONDS = 105;

export type Ring = Array<[lng: number, lat: number]>;

interface GlobePalette {
  background: string;
  ocean: string;
  coast: string;
  grid: string;
  /** Colores de la tierra de polo a polo: [latitud, color]. */
  land: Array<[lat: number, color: string]>;
}

const flat = (color: string): GlobePalette['land'] => [[90, color], [-90, color]];

export function getGlobePalette(vision: VisionMode, dark: boolean): GlobePalette {
  if (vision !== 'normal') {
    // Azul oscuro contra crema: se distinguen por claridad, sin depender del tono
    return dark
      ? { background: 'radial-gradient(circle, #0d1a26, #04080d)', ocean: '#003f6b', coast: '#ffffff', grid: 'rgba(255,255,255,.1)', land: flat('#e6d3a0') }
      : { background: 'radial-gradient(circle, #ffffff, #dfe6ea)', ocean: '#00558c', coast: '#3d3420', grid: 'rgba(255,255,255,.14)', land: flat('#f6e7bd') };
  }
  return dark
    ? { background: 'radial-gradient(circle, #10243a, #050a12)', ocean: '#12365c', coast: '#7fd0b4', grid: 'rgba(255,255,255,.07)', land: [[90, '#c3d7de'], [70, '#9fc0c4'], [58, '#2d7564'], [28, '#527551'], [0, '#1f7a58'], [-28, '#4d7150'], [-58, '#2d7564'], [-68, '#c3d7de']] }
    : { background: 'radial-gradient(circle, #f7fcfa, #cfe2ec)', ocean: '#3f97cf', coast: '#2f7d57', grid: 'rgba(255,255,255,.16)', land: [[90, '#ffffff'], [72, '#e9f3ee'], [58, '#58ab72'], [28, '#c3bf77'], [0, '#3fa565'], [-28, '#a9b869'], [-55, '#58ab72'], [-66, '#ffffff']] };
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

/** Pinta un mapamundi plano, que luego envuelve la esfera. */
export function paintEarth(canvas: HTMLCanvasElement, land: Ring[][], palette: GlobePalette): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.fillStyle = palette.ocean;
  ctx.fillRect(0, 0, width, height);

  const colors = ctx.createLinearGradient(0, 0, 0, height);
  for (const [lat, color] of palette.land) colors.addColorStop((90 - lat) / 180, color);
  ctx.fillStyle = colors;
  ctx.strokeStyle = palette.coast;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  for (const rings of land) {
    // Repetido a los lados, para lo que cruza el borde del mapa
    for (const offset of [-360, 0, 360]) {
      ctx.beginPath();
      for (const ring of rings) {
        ring.forEach(([lng, lat], i) => {
          const x = ((lng + offset + 180) / 360) * width;
          const y = ((90 - lat) / 180) * height;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
      }
      ctx.fill('evenodd');
      ctx.stroke();
    }
  }

  ctx.strokeStyle = palette.grid;
  ctx.beginPath();
  for (let i = 1; i < 12; i++) {
    ctx.moveTo((i / 12) * width, 0);
    ctx.lineTo((i / 12) * width, height);
  }
  for (let i = 1; i < 6; i++) {
    ctx.moveTo(0, (i / 6) * height);
    ctx.lineTo(width, (i / 6) * height);
  }
  ctx.stroke();
}
