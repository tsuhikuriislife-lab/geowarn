import { useState, type ReactNode } from 'react';
import { ChevronRight, Info } from 'lucide-react';
import { getHazardLabel } from '../utils/hazardStyles';
import { getHouseImage } from '../utils/houseIcon';
import { getIncidentEmoji, type HazardZone } from '../utils/incidents';
import { RISK_COLORS, RISK_LABELS, RISK_LEVELS, type VisionMode, type ZoneRisk } from '../utils/riskLevels';

const COLLAPSED_COUNT = 5;

interface ZoneListPanelProps {
  zones: HazardZone[];
  zoneRisks: Record<string, ZoneRisk>;
  selectedZoneId: string | null;
  onSelectZone: (zone: HazardZone) => void;
  vision: VisionMode;
  dark: boolean;
  /** Panel a pantalla completa: caben todas las zonas. */
  full: boolean;
  /** Contenido debajo de cada zona, p. ej. sus visitas. */
  extra?: (zoneId: string) => ReactNode;
}

export function ZoneListPanel({ zones, zoneRisks, selectedZoneId, onSelectZone, vision, dark, full, extra }: ZoneListPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const ranked = zones
    .flatMap((zone) => (zoneRisks[zone.id] ? [{ zone, risk: zoneRisks[zone.id] }] : []))
    .sort(
      (a, b) =>
        a.risk.order - b.risk.order
    );
  const visible = expanded || full ? ranked : ranked.slice(0, COLLAPSED_COUNT);

  return (
    <section className="zone-panel">
      <span className="eyebrow">Monitoreo preventivo</span>
      <h2>Zonas de riesgo</h2>
      <p className="zone-intro">Pulsa una zona para verla en el mapa.</p>

      <div className="zone-list-head">
        <strong>Zonas por prioridad</strong>
        <span className="zone-count">{zones.length} zonas</span>
      </div>

      <div className="zone-list">
        {visible.map(({ zone, risk }) => (
          <div key={zone.id} className="house-item">
          <button
            type="button"
            className={`zone-row ${zone.id === selectedZoneId ? 'is-selected' : ''}`}
            onClick={() => onSelectZone(zone)}
          >
            <span className={`zone-icon tone-${risk.level}`} aria-hidden="true">
              {getIncidentEmoji(zone.tipo, zone.fuente)}
            </span>
            <span className="zone-text">
              <strong>{zone.nombre}</strong>
              <small>
                {getHazardLabel(zone.tipo)} · {risk.critical} de {risk.total} casas críticas
              </small>
            </span>
            <span className={`zone-badge tone-${risk.level}`}>{RISK_LABELS[risk.level]}</span>
            <ChevronRight size={15} />
          </button>
          {extra?.(zone.id)}
          </div>
        ))}
      </div>

      {!full && zones.length > COLLAPSED_COUNT && (
        <button type="button" className="btn-sm zone-more" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : `Ver las ${zones.length} zonas`}
        </button>
      )}

      <div className="zone-list-head">
        <strong>Colores del mapa</strong>
      </div>
      <div className="risk-legend">
        {RISK_LEVELS.map((level) => (
          <span key={level}>
            {vision === 'normal' ? (
              <i style={{ background: RISK_COLORS[level] }} />
            ) : (
              <img src={getHouseImage(level, vision, dark)} alt="" width={24} height={24} />
            )}
            {RISK_LABELS[level]}
          </span>
        ))}
      </div>

      <p className="zone-note">
        <Info size={15} />
        <span>Una zona es crítica si el 10 % o más de sus casas lo son, y alta desde el 5 %. Datos sintéticos, no son alertas oficiales.</span>
      </p>
    </section>
  );
}
