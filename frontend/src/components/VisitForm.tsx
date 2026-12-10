import { useState } from 'react';
import { CalendarPlus, ClipboardCheck } from 'lucide-react';
import { formatDate, localNow } from '../utils/dates';
import { getTargetVisits, isLate, newVisitId, VISIT_RESULTS, type Visit, type VisitResult, type VisitTarget } from '../utils/visits';

interface VisitBarProps {
  target: VisitTarget;
  visits: Visit[];
  onSave: (visit: Visit) => void;
}

/** Registrar, agendar, mover o cancelar las visitas de una casa o una zona. */
export function VisitBar({ target, visits, onSave }: VisitBarProps) {
  const [mode, setMode] = useState<'hecha' | 'agendada' | null>(null);
  const { next, last } = getTargetVisits(visits, target);

  if (mode) return <VisitForm target={target} mode={mode} visit={next} onSave={onSave} onClose={() => setMode(null)} />;
  return (
    <div className="visit-bar">
      <small>
        {next && <b className={isLate(next) ? 'is-late' : ''}>📅 {isLate(next) && 'Atrasada: '}{formatDate(next.fecha)}</b>}
        {last && <span>✅ {last.resultado} · {formatDate(last.fecha)}</span>}
        {!next && !last && 'Sin visitas registradas'}
      </small>
      <div className="button-row">
        <button type="button" className="btn-sm" aria-label={`Registrar visita a ${target.objetivo}`} onClick={() => setMode('hecha')}>
          <ClipboardCheck size={14} /> Registrar visita
        </button>
        <button type="button" className="btn-sm" aria-label={`Agendar visita a ${target.objetivo}`} onClick={() => setMode('agendada')}>
          <CalendarPlus size={14} /> {next ? 'Cambiar fecha' : 'Agendar'}
        </button>
        {next && (
          <button type="button" className="btn-sm" onClick={() => onSave({ ...next, estado: 'cancelada' })}>Cancelar visita</button>
        )}
      </div>
    </div>
  );
}

interface VisitFormProps {
  target: VisitTarget;
  mode: 'hecha' | 'agendada';
  visit: Visit | undefined;
  onSave: (visit: Visit) => void;
  onClose: () => void;
}

function VisitForm({ target, mode, visit, onSave, onClose }: VisitFormProps) {
  const now = localNow();
  const done = mode === 'hecha';
  const [fecha, setFecha] = useState(done ? now : visit && visit.fecha > now ? visit.fecha : '');
  // Registrar una visita anterior no debe borrar la que está por venir
  const [isScheduled, setIsScheduled] = useState(visit !== undefined && visit.fecha.slice(0, 10) <= now.slice(0, 10));
  const [resultado, setResultado] = useState<VisitResult>('Visitada');
  const [nota, setNota] = useState(done ? '' : visit?.nota ?? '');

  return (
    <form
      className="visit-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          ...target,
          id: visit && (!done || isScheduled) ? visit.id : newVisitId(),
          estado: mode,
          fecha,
          resultado: done ? resultado : '',
          nota: nota.trim(),
        });
        onClose();
      }}
    >
      {done && (
        <label className="form-field">
          <span>¿Cómo fue?</span>
          <select value={resultado} onChange={(e) => setResultado(e.target.value as VisitResult)}>
            {VISIT_RESULTS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
      )}
      <label className="form-field">
        <span>{done ? '¿Cuándo fue?' : 'Fecha y hora'}</span>
        <input
          type="datetime-local"
          required
          min={done ? '2015-01-01T00:00' : now.replace(' ', 'T')}
          max={done ? now.replace(' ', 'T') : '2030-12-31T23:59'}
          value={fecha.replace(' ', 'T')}
          onChange={(e) => setFecha(e.target.value.slice(0, 16).replace('T', ' '))}
        />
      </label>
      {done && visit && (
        <label className="visit-check">
          <input type="checkbox" checked={isScheduled} onChange={(e) => setIsScheduled(e.target.checked)} />
          Es la visita agendada para el {formatDate(visit.fecha)}
        </label>
      )}
      <label className="form-field">
        <span>{done ? 'Nota' : 'Motivo'} (sin nombres ni teléfonos)</span>
        <textarea rows={2} maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} />
      </label>
      <div className="button-row">
        <button type="submit" className="btn-sm btn-primary">{done ? 'Guardar' : 'Agendar'}</button>
        <button type="button" className="btn-sm" onClick={onClose}>Volver</button>
      </div>
    </form>
  );
}
