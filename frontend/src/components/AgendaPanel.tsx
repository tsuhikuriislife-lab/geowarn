import { useState } from 'react';
import { Download } from 'lucide-react';
import { getScheduled, visitsToCsv, type Visit, type VisitTarget } from '../utils/visits';
import { VisitBar } from './VisitForm';

const COLLAPSED_COUNT = 3;

interface AgendaPanelProps {
  visits: Visit[];
  unsent: number;
  error: string;
  zoneName: (id: string) => string;
  onSave: (visit: Visit) => void;
  onSelect: (target: VisitTarget) => void;
}

/** Próximas visitas, de la más cercana a la más lejana. */
export function AgendaPanel({ visits, unsent, error, zoneName, onSave, onSelect }: AgendaPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const scheduled = getScheduled(visits);

  const download = () => {
    // El BOM hace que Excel lea bien las tildes
    const url = URL.createObjectURL(new Blob(['﻿', visitsToCsv(visits)], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'visitas.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="panel-section agenda">
      <div className="zone-list-head">
        <h2>Próximas visitas</h2>
        {visits.length > 0 && (
          <button type="button" className="btn-sm" onClick={download}><Download size={14} /> Descargar</button>
        )}
      </div>
      {unsent > 0 && (
        <p className="form-message" role="status">
          Sin conexión: {unsent === 1 ? '1 visita guardada' : `${unsent} visitas guardadas`} en este equipo. Se {unsent === 1 ? 'enviará' : 'enviarán'} al volver.
        </p>
      )}
      {error && <p className="form-message" role="alert">{error}</p>}
      {scheduled.length === 0 && <p className="zone-intro">No hay visitas agendadas. Pulsa «Agendar» en una casa o en una zona.</p>}
      <div className="zone-list">
        {scheduled.slice(0, expanded ? undefined : COLLAPSED_COUNT).map((visit) => (
          <div key={visit.id} className="house-item">
            <button type="button" className="zone-row" onClick={() => onSelect(visit)}>
              <span className="zone-icon" aria-hidden="true">{visit.tipo === 'zona' ? '🗺️' : '🏠'}</span>
              <span className="zone-text">
                <strong>{visit.tipo === 'zona' ? zoneName(visit.objetivo) : visit.objetivo}</strong>
                {visit.nota && <small>{visit.nota}</small>}
              </span>
            </button>
            <VisitBar target={visit} visits={visits} onSave={onSave} />
          </div>
        ))}
      </div>
      {scheduled.length > COLLAPSED_COUNT && (
        <button type="button" className="btn-sm zone-more" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : `Ver las ${scheduled.length} visitas`}
        </button>
      )}
    </section>
  );
}
