import { useCallback, useEffect, useState } from 'react';
import { MapPin, Printer, Radio } from 'lucide-react';
import { closeCommunityZone, fetchCommunity, sendCommunityCode } from '../services/api';
import type { CommunityBoardZone } from '../types/community';
import type { Role } from '../types/plan';
import { formatDate } from '../utils/dates';
import { getHazardLabel } from '../utils/hazardStyles';
import { CommunitySteps, SentinelSheet } from './CommunityCard';

const REFRESH_MS = 10000;

interface CommunityPanelProps {
  role: Role;
  onShowPoint: (lat: number, lng: number) => void;
  onZones: (zones: CommunityBoardZone[]) => void;
}

function State({ zone }: { zone: CommunityBoardZone }) {
  if (!zone.estado) return <span className="community-state">Sin confirmar</span>;
  return (
    <span className={`community-state is-${zone.estado.nivel}`}>
      {zone.estado.nivel === 'rojo' ? 'Rojo' : 'Amarillo'}
      {zone.estado.ruta === 'bloqueada' && ' · ruta cerrada'}
    </span>
  );
}

/** Predecir, preparar y actuar sin internet. */
export function CommunityPanel({ role, onShowPoint, onZones }: CommunityPanelProps) {
  const [zones, setZones] = useState<CommunityBoardZone[]>([]);
  const [code, setCode] = useState('');
  const [drill, setDrill] = useState(true);
  const [message, setMessage] = useState('');
  const [printing, setPrinting] = useState<CommunityBoardZone | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await fetchCommunity();
      setZones(next);
      onZones(next);
    } catch {
      setMessage('Sin conexión con el servidor. Usa las fichas impresas.');
    }
  }, [onZones]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (printing) window.print();
  }, [printing]);

  // Primero lo que ya está en alerta; después, el orden de la predicción
  const urgency = (z: CommunityBoardZone) => (z.estado ? (z.estado.nivel === 'rojo' ? 0 : 1) : 2);
  const ranked = [...zones].sort((a, b) => urgency(a) - urgency(b) || a.orden - b.orden);

  return (
    <section className="panel-section">
      <h2>Comunidad preparada</h2>
      <p className="zone-intro">La predicción dice qué zonas preparar primero. En la emergencia actúan los vecinos, aunque no haya internet.</p>
      <p className="fiction-note">🎭 Los puntos de encuentro y los centinelas son ficticios: solo para la demostración.</p>

      <form
        className="community-code"
        onSubmit={async (e) => {
          e.preventDefault();
          const error = await sendCommunityCode(code, drill);
          setMessage(error ?? 'Código recibido. La zona quedó actualizada para todos.');
          if (!error) {
            setCode('');
            await load();
          }
        }}
      >
        <label className="form-field">
          <span>Código recibido por SMS o radio</span>
          <input value={code} maxLength={40} placeholder="GW ZI-04 ROJO OK" onChange={(e) => setCode(e.target.value)} />
        </label>
        <label className="visit-check">
          <input type="checkbox" checked={drill} onChange={(e) => setDrill(e.target.checked)} /> Es un simulacro
        </label>
        <button type="submit" className="btn-sm btn-primary" disabled={!code.trim()}><Radio size={14} /> Registrar código</button>
        {message && <p className="form-message" role="status">{message}</p>}
      </form>

      <div className="zone-list-head"><strong>Zonas por preparar primero</strong></div>
      <div className="zone-list">
        {ranked.map((zone) => (
          <details key={zone.id_zona} className="plan-zone">
            <summary>
              <span className={`zone-icon tone-${zone.nivel_zona}`}>{zone.orden}</span>
              <span className="zone-text">
                <strong>{zone.nombre_zona}</strong>
                <small>{zone.id_zona} · {getHazardLabel(zone.tipo_amenaza)}</small>
                <small>{zone.probabilidad_pct}% en 90 días · {zone.personas_expuestas} personas expuestas</small>
              </span>
              <State zone={zone} />
            </summary>
            {zone.estado && (
              <p className={`community-alert is-${zone.estado.nivel}`}>
                <b>{zone.estado.simulacro ? 'SIMULACRO · ' : ''}{zone.estado.nivel === 'rojo' ? 'Salir al punto de encuentro' : 'Alistarse'}</b>
                {zone.estado.ruta === 'bloqueada' && ' La ruta está cerrada: usar otro camino.'} {formatDate(zone.estado.creado)}
                <button type="button" className="btn-sm" onClick={async () => { await closeCommunityZone(zone.id_zona); await load(); }}>Cerrar alerta</button>
              </p>
            )}
            <CommunitySteps zone={zone} />
            <p>
              <b>Voluntarios inscritos:</b> {zone.voluntarios}
              {zone.casas_voluntarias.length > 0 && ` (${zone.casas_voluntarias.join(', ')})`}
            </p>
            <p><b>Vecinos centinela</b> (uno por cada 20 casas de mayor riesgo):</p>
            <ul className="plan-measures">
              {zone.grupos.map((g, i) => (
                <li key={i}>
                  <span>Grupo {i + 1} · {g.casas} casas</span>
                  <span>{g.principal ? `${g.principal}${g.suplente ? ` y ${g.suplente}` : ''}` : 'Los asigna el equipo'}</span>
                </li>
              ))}
            </ul>
            {role === 'equipo' && <small className="zone-intro">Son casas sugeridas: cada familia debe aceptar antes de ser centinela.</small>}
            <div className="button-row">
              {zone.punto && (
                <button type="button" className="btn-sm" onClick={() => onShowPoint(zone.punto!.latitud, zone.punto!.longitud)}>
                  <MapPin size={14} /> Punto de encuentro
                </button>
              )}
              <button type="button" className="btn-sm" onClick={() => setPrinting({ ...zone })}><Printer size={14} /> Imprimir ficha</button>
            </div>
          </details>
        ))}
      </div>
      {printing && <SentinelSheet zone={printing} />}
    </section>
  );
}
