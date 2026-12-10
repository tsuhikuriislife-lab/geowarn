import { useEffect, useState } from 'react';
import { CalendarClock, MapPin, Search } from 'lucide-react';
import { fetchCommunityZone, fetchPropertyHistory, fetchZoneHistory, setVolunteer } from '../services/api';
import type { FamilyHome, HistoryItem, PropertyHistory, ZoneHistory } from '../types/records';
import { formatDate } from '../utils/dates';
import { getHazardLabel } from '../utils/hazardStyles';
import { normalizePropertyId } from '../utils/houses';
import { RISK_LABELS } from '../utils/riskLevels';
import type { CommunityZone } from '../types/community';
import { CommunitySteps } from './CommunityCard';
import { HouseCard } from './PublicHousePanel';

interface FamilyHomePanelProps {
  home: FamilyHome;
  onShowHouse: () => void;
  onShowPoint: (lat: number, lng: number) => void;
  /** Para dibujar el punto de encuentro en el mapa. */
  onCommunity: (zone: CommunityZone | null) => void;
}

export function FamilyHomePanel({ home, onShowHouse, onShowPoint, onCommunity }: FamilyHomePanelProps) {
  const [volunteer, setVolunteerState] = useState(home.voluntario);
  const [volunteerError, setVolunteerError] = useState(false);
  const [community, setCommunity] = useState<CommunityZone | null>(null);
  const zoneId = home.casa.id_zona;
  useEffect(() => {
    fetchCommunityZone(zoneId).then(
      (zone) => {
        setCommunity(zone);
        onCommunity(zone);
      },
      () => undefined
    );
  }, [zoneId, onCommunity]);

  return (
    <section className="panel-section">
      <h2>Mi casa</h2>
      <p className="zone-intro">{home.casa.barrio} · {home.casa.nombre_zona}</p>
      <div className="next-visit">
        <CalendarClock size={20} aria-hidden="true" />
        <div>
          <strong>{home.proxima_visita ? formatDate(home.proxima_visita) : 'Sin visitas agendadas'}</strong>
          <small>{home.proxima_visita ? 'Próxima visita del funcionario de campo' : 'Aquí verás la fecha cuando agenden una'}</small>
        </div>
      </div>
      <HouseCard result={home.casa} community={community} />
      {community && (
        <div className="audit-card">
          <strong>📻 Si se va el internet</strong>
          <p className="fiction-note">🎭 Punto de encuentro ficticio: solo para la demostración.</p>
          <CommunitySteps zone={community} />
          <label className="visit-check">
            <input
              type="checkbox"
              checked={volunteer}
              onChange={async (e) => {
                const next = e.target.checked;
                setVolunteerState(next);
                const saved = await setVolunteer(next);
                setVolunteerError(!saved);
                if (!saved) setVolunteerState(!next);
              }}
            />{' '}
            Quiero ser voluntario y ayudar a avisar a mis vecinos
          </label>
          <small className="zone-intro">El equipo verá el código de tu casa. Puedes cambiarlo cuando quieras.</small>
          {volunteerError && <p className="form-message" role="alert">No se pudo guardar. Inténtalo de nuevo.</p>}
          {community.punto && (
            <button type="button" className="btn-sm" onClick={() => onShowPoint(community.punto!.latitud, community.punto!.longitud)}>
              <MapPin size={14} /> Ver el punto de encuentro
            </button>
          )}
        </div>
      )}
      <button type="button" className="btn-sm zone-more" onClick={onShowHouse}><MapPin size={14} /> Ver mi casa en el mapa</button>
    </section>
  );
}

function HistoryList({ items, empty }: { items: HistoryItem[]; empty: string }) {
  if (items.length === 0) return <p className="zone-intro">{empty}</p>;
  return (
    <ul className="record-list">
      {items.map((item, i) => (
        <li key={`${item.fecha}-${i}`}>
          <div>
            <strong>{item.titulo}</strong>
            {item.detalle && <small>{item.detalle}</small>}
          </div>
          <time>{formatDate(item.fecha)}</time>
        </li>
      ))}
    </ul>
  );
}

const zoneEvents = (zone: ZoneHistory): HistoryItem[] =>
  zone.recientes.map((e) => ({
    fecha: e.fecha,
    titulo: e.tipo_evento,
    detalle: `${e.barrio} · ${e.viviendas_afectadas === 1 ? '1 vivienda afectada' : `${e.viviendas_afectadas} viviendas afectadas`}`,
  }));

export function FamilyHistoryPanel({ home }: { home: FamilyHome }) {
  return (
    <section className="panel-section">
      <h2>Historial</h2>
      <div className="records-grid">
        <div className="record-column">
          <h3>🏠 En mi casa</h3>
          <HistoryList items={home.historial} empty="Todavía no hay registros de tu casa." />
        </div>
        <div className="record-column">
          <h3>🗺️ En mi zona</h3>
          <p className="zone-intro">{home.zona.nombre_zona} · {home.zona.total_eventos} eventos desde 2015</p>
          <HistoryList
            items={[...zoneEvents(home.zona), ...home.visitas_zona].sort((a, b) => b.fecha.localeCompare(a.fecha))}
            empty="No hay eventos registrados en tu zona."
          />
        </div>
      </div>
    </section>
  );
}

interface MovePanelProps {
  zones: Array<{ id: string; nombre: string }>;
  onShowZone: (id: string) => void;
}

/** Para comparar antes de mudarse: riesgo y eventos, sin datos de quienes viven allí. */
export function MovePanel({ zones, onShowZone }: MovePanelProps) {
  const [result, setResult] = useState<{ zona: ZoneHistory; casa?: PropertyHistory['casa'] } | null>(null);
  const [text, setText] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [error, setError] = useState('');

  const load = async (request: Promise<{ zona: ZoneHistory; casa?: PropertyHistory['casa'] }>, fail: string) => {
    setError('');
    try {
      setResult(await request);
    } catch {
      setResult(null);
      setError(fail);
    }
  };

  return (
    <section className="panel-section">
      <h2>¿Piensas mudarte?</h2>
      <p className="zone-intro">Mira qué ha pasado en otra zona o en otra casa antes de decidir.</p>
      <label className="form-field move-zone">
        <span>Elige una zona</span>
        <select
          value={zoneId}
          onChange={(e) => {
            setZoneId(e.target.value);
            setText('');
            if (e.target.value) void load(fetchZoneHistory(e.target.value).then((zona) => ({ zona })), 'No se pudo consultar esa zona.');
          }}
        >
          <option value="">Seleccionar…</option>
          {[...zones].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
        </select>
      </label>
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault();
          const id = normalizePropertyId(text);
          setZoneId('');
          if (!id) {
            setResult(null);
            setError('Escribe un código como INM-00483 o 483.');
            return;
          }
          void load(fetchPropertyHistory(id), `No encontramos la casa ${id}.`);
        }}
      >
        <input aria-label="Código de otra casa" placeholder="O escribe el código de una casa" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn-sm btn-primary"><Search size={14} /> Ver</button>
      </form>
      {error && <p className="form-message" role="alert">{error}</p>}
      {result && (
        <div className="records-grid" role="status">
          {result.casa && (
            <div className="audit-card">
              <div className="card-header">
                <strong>🏠 {result.casa.id_inmueble} · {result.casa.barrio}</strong>
                <span className={`zone-badge tone-${result.casa.nivel_riesgo}`}>{RISK_LABELS[result.casa.nivel_riesgo]}</span>
              </div>
              <p className="zone-intro">
                {result.casa.eventos_previos === 0
                  ? 'No tiene eventos registrados.'
                  : `Ha tenido ${result.casa.eventos_previos === 1 ? '1 evento' : `${result.casa.eventos_previos} eventos`}${result.casa.fecha_ultimo_evento ? `; el último, el ${formatDate(result.casa.fecha_ultimo_evento)}` : ''}.`}
              </p>
            </div>
          )}
          <div className="audit-card">
            <div className="card-header">
              <strong>🗺️ {result.zona.nombre_zona}</strong>
              <span className={`zone-badge tone-${result.zona.nivel_zona}`}>{RISK_LABELS[result.zona.nivel_zona]}</span>
            </div>
            <p className="zone-intro">
              Amenaza: {getHazardLabel(result.zona.tipo_amenaza).toLowerCase()}. {result.zona.total_eventos} eventos desde 2015
              {result.zona.total_eventos > 0 && `: ${Object.entries(result.zona.por_tipo).map(([name, n]) => `${name.toLowerCase()} (${n})`).join(', ')}`}.
            </p>
            <HistoryList items={zoneEvents(result.zona)} empty="Sin eventos registrados." />
            <button type="button" className="btn-sm" onClick={() => onShowZone(result.zona.id_zona)}><MapPin size={14} /> Ver la zona en el mapa</button>
          </div>
        </div>
      )}
    </section>
  );
}
