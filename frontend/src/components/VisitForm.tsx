import { useState } from 'react';
import { VISIT_RESULTS, type Visit, type VisitResult } from '../utils/visits';

interface VisitFormProps {
  id: string;
  visit: Visit | undefined;
  onSave: (visit: Visit) => boolean;
}

export function VisitForm({ id, visit, onSave }: VisitFormProps) {
  const [open, setOpen] = useState(false);
  const [resultado, setResultado] = useState<VisitResult>(visit?.resultado ?? 'Visitada');
  const [nota, setNota] = useState(visit?.nota ?? '');
  const [error, setError] = useState(false);

  if (!open) {
    return (
      <div className="visit-bar">
        <small>{visit ? `✅ ${visit.resultado} · ${visit.fecha}` : 'Sin registrar'}</small>
        <button type="button" className="btn-sm" aria-label={`Registrar visita a ${id}`} onClick={() => setOpen(true)}>
          {visit ? 'Cambiar' : 'Registrar visita'}
        </button>
      </div>
    );
  }
  return (
    <form
      className="visit-form"
      onSubmit={(e) => {
        e.preventDefault();
        const saved = onSave({ resultado, nota: nota.trim(), fecha: new Date().toLocaleString('sv-SE').slice(0, 16) });
        setError(!saved);
        if (saved) setOpen(false);
      }}
    >
      <label className="form-field">
        <span>¿Cómo fue?</span>
        <select value={resultado} onChange={(e) => setResultado(e.target.value as VisitResult)}>
          {VISIT_RESULTS.map((r) => <option key={r}>{r}</option>)}
        </select>
      </label>
      <label className="form-field">
        <span>Nota sobre la vivienda (sin nombres ni teléfonos)</span>
        <textarea rows={2} maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} />
      </label>
      {error && <p className="form-message" role="alert">El celular no dejó guardar la visita.</p>}
      <div className="button-row">
        <button type="submit" className="btn-sm btn-primary">Guardar</button>
        <button type="button" className="btn-sm" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </form>
  );
}
