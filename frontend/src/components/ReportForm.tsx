import { useState } from 'react';
import { MapPin, Send } from 'lucide-react';
import { sendReport } from '../services/api';
import type { Scope } from '../types/records';

interface ReportFormProps {
  point: { lat: number; lng: number } | null;
  picking: boolean;
  onPick: () => void;
  onSent: () => void;
}

/** Aviso de una casa o zona que falta en el mapa. No pide datos de quien avisa. */
export function ReportForm({ point, picking, onPick, onSent }: ReportFormProps) {
  const [tipo, setTipo] = useState<Scope>('inmueble');
  const [descripcion, setDescripcion] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <section className="panel-section">
      <h2>¿Falta algo en el mapa?</h2>
      <p className="zone-intro">Cuéntanos qué casa o zona en riesgo no aparece. Es anónimo: el equipo lo revisa antes de agregarlo.</p>
      <form
        className="report-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!point) return;
          setBusy(true);
          const error = await sendReport({ tipo, descripcion: descripcion.trim(), latitud: point.lat, longitud: point.lng });
          setBusy(false);
          setMessage(error ?? '¡Gracias! El equipo revisará tu reporte.');
          if (!error) {
            setDescripcion('');
            onSent();
          }
        }}
      >
        <strong>1. ¿Qué falta?</strong>
        <div className="order-switch" role="group" aria-label="Qué falta">
          <button type="button" aria-pressed={tipo === 'inmueble'} onClick={() => setTipo('inmueble')}>🏠 Una casa</button>
          <button type="button" aria-pressed={tipo === 'zona'} onClick={() => setTipo('zona')}>🗺️ Una zona</button>
        </div>
        <strong>2. ¿Dónde está?</strong>
        <button type="button" className={`btn-sm ${picking ? 'btn-active' : ''}`} onClick={onPick}>
          <MapPin size={14} /> {picking ? 'Pulsa el lugar en el mapa…' : point ? 'Punto marcado · cambiar' : 'Marcar en el mapa'}
        </button>
        <label className="form-field">
          <strong>3. Describe el lugar</strong>
          <textarea
            rows={3}
            required
            minLength={10}
            maxLength={300}
            placeholder="Ej.: tres casas nuevas junto al arroyo. No escribas nombres ni teléfonos."
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
          />
        </label>
        <button type="submit" className="btn-sm btn-primary" disabled={busy || !point || descripcion.trim().length < 10}>
          <Send size={14} /> {busy ? 'Enviando…' : 'Enviar reporte'}
        </button>
        {!point && <small className="zone-intro">Falta marcar el lugar en el mapa.</small>}
        {message && <p className="form-message" role="status">{message}</p>}
      </form>
    </section>
  );
}
