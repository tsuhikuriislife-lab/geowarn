import { useEffect, useState } from 'react';
import { CloudRain } from 'lucide-react';
import { fetchRainfallWarning } from '../services/api';
import type { RainAlertZone } from '../types/geowarn';
import { getIncidentEmoji, type HazardZone } from '../utils/incidents';

interface RainAlertProps {
  zones: HazardZone[];
  onSelectZone: (zone: HazardZone) => void;
  /** Solo avisa de esta zona. */
  onlyZone?: string;
}

/** Aviso general por zona: es público porque no menciona ningún hogar. */
export function RainAlert({ zones, onSelectZone, onlyZone }: RainAlertProps) {
  const [alerts, setAlerts] = useState<RainAlertZone[]>([]);

  useEffect(() => {
    let current = true;
    fetchRainfallWarning()
      .then(({ stations }) => current && setAlerts(stations.flatMap((s) => s.zonas_en_alerta)))
      .catch(() => undefined); // sin servidor no hay aviso; el resto del panel sigue igual
    return () => {
      current = false;
    };
  }, []);

  const visible = onlyZone ? alerts.filter((a) => a.id_zona === onlyZone) : alerts;
  if (visible.length === 0) return null;
  const ranked = [...visible].sort((a, b) => b.lluvia_mm / b.umbral_mm_h - a.lluvia_mm / a.umbral_mm_h);
  return (
    <details className="rain-alert">
      <summary>
        <CloudRain size={17} aria-hidden="true" />
        <span>
          <strong>Lluvia sobre el umbral en {onlyZone ? 'tu zona' : `${visible.length} zonas`}</strong>
          <small>Datos de septiembre de 2026 · ver {onlyZone ? 'detalle' : 'zonas'}</small>
        </span>
      </summary>
      <ul>
        {ranked.map((alert) => {
          const zone = zones.find((z) => z.id === alert.id_zona);
          return (
            <li key={alert.id_zona}>
              <button type="button" disabled={!zone} onClick={() => zone && onSelectZone(zone)}>
                <span>
                  {zone && <span aria-hidden="true">{getIncidentEmoji(zone.tipo, zone.fuente)} </span>}
                  {zone?.nombre ?? alert.id_zona}
                </span>
                <small>
                  Llovió {alert.lluvia_mm} mm en una hora; su límite es {alert.umbral_mm_h}. ({alert.fecha_hora})
                </small>
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
