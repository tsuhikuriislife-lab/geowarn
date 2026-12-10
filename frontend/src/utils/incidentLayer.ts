import L from 'leaflet';
import {
  getIncidentEmoji,
  getInnerCircle,
  INTENSITY_MOTION,
  randomPointInCircle,
  type EmissionCircle,
  type HazardZone,
} from './incidents';

/** Radio mínimo en pantalla, para que no se amontonen con el mapa alejado. */
const MIN_RADIUS_PX = 30;

/** Muestra los emojis animados y devuelve la función que los detiene. */
export function startIncidents(map: L.Map, zones: HazardZone[]): () => void {
  const group = L.layerGroup().addTo(map);
  const timers = new Set<number>();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };

  const addEmoji = (emoji: string, at: L.LatLngExpression, durationMs: number) => {
    const swayDelay = (-Math.random() * 3).toFixed(2);
    return L.marker(at, {
      interactive: false,
      keyboard: false,
      zIndexOffset: 60000,
      icon: L.divIcon({
        className: 'incident-icon',
        iconSize: [28, 28],
        html: `<span class="incident-rise" style="--incident-duration:${durationMs}ms"><span class="incident-sway" style="animation-delay:${swayDelay}s">${emoji}</span></span>`,
      }),
    }).addTo(group);
  };

  const runZone = (emoji: string, circle: EmissionCircle, zone: HazardZone) => {
    const { durationMs, intervalMs } = INTENSITY_MOTION[zone.intensity];
    let last: L.Point | null = null;

    const spawn = () => {
      if (!document.hidden) {
        const metersPerPx =
          (40_075_016.7 * Math.cos((circle.lat * Math.PI) / 180)) / (256 * 2 ** map.getZoom());
        const radiusM = Math.max(circle.radiusM, MIN_RADIUS_PX * metersPerPx);
        // De tres candidatos, el más lejano al anterior: aleatorio, pero sin encimarse.
        let chosen: L.LatLng | null = null;
        let chosenDist = -1;
        for (let i = 0; i < 3; i += 1) {
          const p = randomPointInCircle(circle, radiusM);
          const latlng = L.latLng(p.lat, p.lng);
          const dist = last ? map.project(latlng, 16).distanceTo(last) : 0;
          if (dist > chosenDist) {
            chosen = latlng;
            chosenDist = dist;
          }
        }
        if (chosen && map.getBounds().contains(chosen)) {
          last = map.project(chosen, 16);
          const marker = addEmoji(emoji, chosen, durationMs);
          later(() => group.removeLayer(marker), durationMs);
        }
      }
      later(spawn, intervalMs * (0.7 + Math.random() * 0.6));
    };
    later(spawn, Math.random() * intervalMs);
  };

  for (const zone of zones) {
    if (zone.feature.geometry.type !== 'Polygon') continue;
    const circle = getInnerCircle(zone.feature.geometry.coordinates[0]);
    if (!circle) continue;
    const emoji = getIncidentEmoji(zone.tipo, zone.fuente);
    if (reducedMotion) addEmoji(emoji, [circle.lat, circle.lng], 0);
    else runZone(emoji, circle, zone);
  }

  return () => {
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
    group.remove();
  };
}
