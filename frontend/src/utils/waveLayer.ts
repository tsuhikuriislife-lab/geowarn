import L from 'leaflet';
import { getHouseSize } from './houseIcon';
import { RISK_COLORS } from './riskLevels';

const PANE = 'waves';
const WAVE_MS = 2000; // dos ondas desfasadas: nace una por segundo
const FRAME_MS = 1000 / 30;

/** Aparece y desaparece suavemente; vale 0 al inicio y al final. */
function fade(progress: number): number {
  const x = progress < 0.28 ? progress / 0.28 : (1 - progress) / 0.72;
  return x * x * (3 - 2 * x);
}

/** Dibuja todas las ondas en un solo lienzo y devuelve la función que las detiene. */
export function startWaves(map: L.Map, houses: L.LatLng[], zones: L.LatLngBounds[]): () => void {
  if (!houses.length && !zones.length) return () => {};

  const pane = map.getPane(PANE) ?? map.createPane(PANE);
  pane.style.zIndex = '390';
  pane.style.pointerEvents = 'none';
  // leaflet-zoom-hide las oculta mientras dura la animación de zoom
  const canvas = L.DomUtil.create('canvas', 'leaflet-zoom-hide', pane);
  const ctx = canvas.getContext('2d');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let housePoints: L.Point[] = [];
  let zoneCircles: Array<{ center: L.Point; radius: number }> = [];
  let zooming = false;
  let frame = 0;
  let lastDraw = 0;

  const project = () => {
    zooming = false;
    housePoints = houses.map((latlng) => map.latLngToLayerPoint(latlng));
    zoneCircles = zones.map((bounds) => {
      const nw = map.latLngToLayerPoint(bounds.getNorthWest());
      const se = map.latLngToLayerPoint(bounds.getSouthEast());
      return { center: map.latLngToLayerPoint(bounds.getCenter()), radius: nw.distanceTo(se) / 2 };
    });
  };
  const onZoomStart = () => {
    zooming = true;
  };

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    if (!ctx || zooming || now - lastDraw < FRAME_MS - 2) return;
    lastDraw = now;

    const size = map.getSize();
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size.x * ratio) || canvas.height !== Math.round(size.y * ratio)) {
      canvas.width = Math.round(size.x * ratio);
      canvas.height = Math.round(size.y * ratio);
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }
    const origin = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, origin);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    ctx.strokeStyle = RISK_COLORS.critico;
    ctx.fillStyle = RISK_COLORS.critico;
    ctx.lineWidth = 2;

    const houseMax = getHouseSize(map.getZoom()) * 1.2;
    for (const phase of still ? [0] : [0, 0.5]) {
      const progress = still ? 0.4 : (now / WAVE_MS + phase) % 1;
      const eased = 1 - (1 - progress) ** 2;
      const addCircle = (p: L.Point, radius: number) => {
        const x = p.x - origin.x;
        const y = p.y - origin.y;
        if (x < -radius || y < -radius || x > size.x + radius || y > size.y + radius) return;
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      };

      ctx.beginPath();
      for (const p of housePoints) addCircle(p, houseMax * (0.3 + 0.7 * eased));
      ctx.globalAlpha = 0.7 * fade(progress);
      ctx.stroke();

      ctx.beginPath();
      for (const { center, radius } of zoneCircles) addCircle(center, radius * (0.75 + 0.4 * eased));
      ctx.globalAlpha = 0.6 * fade(progress);
      ctx.stroke();
      ctx.globalAlpha = 0.04 * fade(progress);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  map.on('zoomstart', onZoomStart);
  map.on('zoomend viewreset', project);
  project();
  frame = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(frame);
    map.off('zoomstart', onZoomStart);
    map.off('zoomend viewreset', project);
    canvas.remove();
  };
}
