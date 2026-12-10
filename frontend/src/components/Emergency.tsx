import { useEffect, useState } from 'react';
import { MapPin, Phone, Siren } from 'lucide-react';
import { closeEmergency, fetchAlerts, raiseEmergency, resolveAlert, sendAlert } from '../services/api';
import type { ZoneEmergency } from '../types/community';
import type { HazardZone } from '../utils/incidents';
import { closestZone } from '../utils/incidents';
import type { EmergencyAlert } from '../types/records';
import { formatDate } from '../utils/dates';
import { Modal } from './Dialogs';

interface EmergencyDialogProps {
  /** Código de la casa, si quien abre es una familia. */
  houseId: string | null;
  /** Zona de la familia; si no, la persona la elige. */
  homeZoneId: string | null;
  zones: HazardZone[];
  onRaised: (zoneId: string) => void;
  pending: boolean;
  onSent: () => void;
  onClose: () => void;
}

export function EmergencyDialog({ houseId, homeZoneId, zones, onRaised, pending, onSent, onClose }: EmergencyDialogProps) {
  const [text, setText] = useState('');
  const [zoneId, setZoneId] = useState(homeZoneId ?? '');
  const [raising, setRaising] = useState(false);
  const [message, setMessage] = useState('');

  const locate = () => {
    if (!navigator.geolocation) return setMessage('Tu navegador no permite ubicarte. Elige la zona en la lista.');
    setMessage('Buscando tu ubicación…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const near = closestZone(zones, coords.latitude, coords.longitude);
        setZoneId(near?.id ?? '');
        setMessage(near ? `Zona más cercana: ${near.nombre}.` : 'No estás cerca de ninguna zona de riesgo. Elige una en la lista.');
      },
      () => setMessage('No pudimos ubicarte. Elige la zona en la lista.'),
      { timeout: 8000 }
    );
  };

  const [status, setStatus] = useState<'' | 'enviando' | 'enviado' | 'error'>('');
  return (
    <Modal title="Emergencia" onClose={onClose}>
      <a className="call-btn" href="tel:123"><Phone size={20} /> Llamar al 123</a>
      <p>Si hay peligro, sal a un lugar seguro y llama primero al 123, la línea de emergencias de Colombia.</p>
      <div className="report-form alert-zone">
        {homeZoneId === null && (
          <>
            <label className="form-field">
              <span>¿En qué zona estás?</span>
              <select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                <option value="">Elige una zona</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
              </select>
            </label>
            <button type="button" className="btn-sm" onClick={locate}><MapPin size={14} /> Usar mi ubicación</button>
          </>
        )}
        <button
          type="button"
          className="call-btn alert-zone-btn"
          disabled={!zoneId || raising}
          onClick={async () => {
            setRaising(true);
            const result = await raiseEmergency(zoneId);
            setRaising(false);
            if ('error' in result) setMessage(result.error);
            else onRaised(result.id_zona);
          }}
        >
          <Siren size={20} /> {raising ? 'Alertando…' : 'Alertar a mi zona'}
        </button>
        <small className="zone-intro">Demostración: todos verán la alerta en la página, pero no se envía ningún SMS real.</small>
        {message && <p className="form-message" role="status">{message}</p>}
      </div>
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

interface ZoneEmergenciesProps {
  emergencies: ZoneEmergency[];
  homeZoneId: string | null;
  canClose: boolean;
  onShowZone: (id: string) => void;
  onClosed: () => void;
}

/** Alertas que pulsó alguien, a la vista de todos. */
export function ZoneEmergencies({ emergencies, homeZoneId, canClose, onShowZone, onClosed }: ZoneEmergenciesProps) {
  if (emergencies.length === 0) return null;
  return (
    <div className="emergency-alerts" role="alert">
      {emergencies.map((e) => (
        <div key={e.id_zona}>
          <Siren size={20} aria-hidden="true" />
          <div>
            <strong>{e.id_zona === homeZoneId ? '¡Alerta en tu zona!' : `Alerta en ${e.nombre_zona}`}</strong>
            <small>Sin confirmar · demostración · {formatDate(e.creado)}</small>
            <p>Sigue la ruta verde hasta el punto de encuentro 🏁 (ficticio).</p>
            <small>📱 {e.hogares_sms} hogares recibirían un SMS (simulado: no se envió ninguno).</small>
            <div className="button-row">
              <button type="button" className="btn-sm" onClick={() => onShowZone(e.id_zona)}>Ver en el mapa</button>
              {canClose && (
                <button
                  type="button"
                  className="btn-sm"
                  onClick={async () => {
                    if (await closeEmergency(e.id_zona)) onClosed();
                  }}
                >
                  Cerrar alerta
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
