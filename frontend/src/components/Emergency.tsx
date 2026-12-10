import { useEffect, useState } from 'react';
import { Phone, Siren } from 'lucide-react';
import { fetchAlerts, resolveAlert, sendAlert } from '../services/api';
import type { EmergencyAlert } from '../types/records';
import { formatDate } from '../utils/dates';
import { Modal } from './Dialogs';

interface EmergencyDialogProps {
  /** Código de la casa, si quien abre es una familia. */
  houseId: string | null;
  pending: boolean;
  onSent: () => void;
  onClose: () => void;
}

export function EmergencyDialog({ houseId, pending, onSent, onClose }: EmergencyDialogProps) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'' | 'enviando' | 'enviado' | 'error'>('');
  return (
    <Modal title="Emergencia" onClose={onClose}>
      <a className="call-btn" href="tel:123"><Phone size={20} /> Llamar al 123</a>
      <p>Si hay peligro, sal a un lugar seguro y llama primero al 123, la línea de emergencias de Colombia.</p>
      {houseId && (
        <form
          className="report-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setStatus('enviando');
            const sent = await sendAlert(text.trim());
            setStatus(sent ? 'enviado' : 'error');
            if (sent) onSent();
          }}
        >
          <strong>Avisar también al equipo de GeoWarn</strong>
          <label className="form-field">
            <span>¿Qué está pasando? (opcional)</span>
            <textarea rows={2} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button type="submit" className="btn-sm btn-primary" disabled={status === 'enviando'}>
            <Siren size={14} /> {pending ? 'Actualizar el aviso' : 'Avisar al equipo'}
          </button>
          <small className="zone-intro">Se envía el código de tu casa ({houseId}). No reemplaza la llamada al 123.</small>
          {status === 'enviado' && <p className="form-message" role="status">Aviso enviado. Lo verán el equipo y los funcionarios de campo.</p>}
          {status === 'error' && <p className="form-message" role="alert">No se pudo enviar. Llama al 123.</p>}
        </form>
      )}
    </Modal>
  );
}

const REFRESH_MS = 15_000;

/** Avisos de las familias, siempre a la vista del equipo y de campo. */
export function EmergencyAlerts({ onSelectHouse }: { onSelectHouse: (id: string) => void }) {
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);

  useEffect(() => {
    let current = true;
    const load = () =>
      fetchAlerts()
        .then((loaded) => current && setAlerts(loaded))
        .catch(() => undefined); // se reintenta en el siguiente turno
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, []);

  if (alerts.length === 0) return null;
  return (
    <div className="emergency-alerts" role="alert">
      {alerts.map((alert) => (
        <div key={alert.id}>
          <Siren size={20} aria-hidden="true" />
          <div>
            <strong>Emergencia en {alert.id_inmueble}</strong>
            <small>{alert.barrio} · {formatDate(alert.creado)}</small>
            {alert.mensaje && <p>{alert.mensaje}</p>}
            <div className="button-row">
              <button type="button" className="btn-sm" onClick={() => onSelectHouse(alert.id_inmueble)}>Ver en el mapa</button>
              <button
                type="button"
                className="btn-sm"
                onClick={async () => {
                  if (await resolveAlert(alert.id)) setAlerts((all) => all.filter((a) => a.id !== alert.id));
                }}
              >
                Marcar como atendida
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
