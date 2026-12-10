import { useEffect, useMemo, useState } from 'react';
import { fetchRecords } from '../services/api';
import type { RecordEntry, Report, Scope } from '../types/records';
import type { Role } from '../types/plan';
import { formatDate } from '../utils/dates';

const PAGE = 30;
const KINDS: Record<RecordEntry['clase'], { label: string; emoji: string }> = {
  evento: { label: 'Eventos', emoji: '⚠️' },
  visita: { label: 'Visitas hechas', emoji: '✅' },
  agendada: { label: 'Visitas agendadas', emoji: '📅' },
  reporte: { label: 'Reportes ciudadanos', emoji: '📍' },
};

const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

interface RecordsPanelProps {
  role: Role;
  reports: Report[];
  /** Cambia cuando hay algo nuevo que consultar. */
  version: string;
  onSelect: (scope: Scope, id: string) => void;
  onShowReport: (report: Report) => void;
  onResolveReport: (id: string, estado: 'aprobado' | 'descartado') => void;
}

export function RecordsPanel({ role, reports, version, onSelect, onShowReport, onResolveReport }: RecordsPanelProps) {
  const [records, setRecords] = useState<RecordEntry[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let current = true;
    fetchRecords()
      .then((loaded) => {
        if (!current) return;
        setRecords(loaded);
        setError(false);
      })
      .catch(() => current && setError(true));
    return () => {
      current = false;
    };
  }, [version]);

  const pending = reports.filter((r) => r.estado === 'pendiente');
  return (
    <section className="panel-section">
      <h2>Registros</h2>
      <p className="zone-intro">Eventos, visitas y reportes, del más reciente al más antiguo.</p>
      {error && <p className="form-message" role="alert">No se pudieron cargar los registros.</p>}

      {role === 'equipo' && pending.length > 0 && (
        <>
          <div className="zone-list-head"><strong>Reportes por revisar ({pending.length})</strong></div>
          <div className="zone-list">
            {pending.map((report) => (
              <div key={report.id} className="audit-card">
                <strong>{report.tipo === 'zona' ? '🗺️ Zona' : '🏠 Inmueble'} sin registrar</strong>
                <span>{report.descripcion}</span>
                <small className="zone-intro">
                  {formatDate(report.creado)} · {report.origen === 'familia' ? 'enviado por una familia' : 'anónimo'}
                </small>
                <div className="button-row">
                  <button type="button" className="btn-sm" onClick={() => onShowReport(report)}>Ver en el mapa</button>
                  <button type="button" className="btn-sm btn-primary" onClick={() => onResolveReport(report.id, 'aprobado')}>Aprobar</button>
                  <button type="button" className="btn-sm" onClick={() => onResolveReport(report.id, 'descartado')}>Descartar</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {records && (
        <div className="records-grid">
          <RecordColumn title="Zonas" scope="zona" records={records} onSelect={onSelect} />
          <RecordColumn title="Inmuebles" scope="inmueble" records={records} onSelect={onSelect} />
        </div>
      )}
    </section>
  );
}

interface RecordColumnProps {
  title: string;
  scope: Scope;
  records: RecordEntry[];
  onSelect: (scope: Scope, id: string) => void;
}

function RecordColumn({ title, scope, records, onSelect }: RecordColumnProps) {
  const [text, setText] = useState('');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [shown, setShown] = useState(PAGE);

  const own = useMemo(() => records.filter((r) => r.ambito === scope), [records, scope]);
  const visible = useMemo(() => {
    const words = plain(text).split(/\s+/).filter(Boolean);
    return own.filter((r) => {
      const day = r.fecha.slice(0, 10);
      if ((kind && r.clase !== kind) || (from && day < from) || (to && day > to)) return false;
      const haystack = plain(`${r.objetivo} ${r.nombre} ${r.id_zona} ${r.barrio} ${r.titulo} ${r.detalle}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [own, text, kind, from, to]);
  useEffect(() => setShown(PAGE), [text, kind, from, to]);

  return (
    <div className="record-column">
      <h3>{scope === 'zona' ? '🗺️' : '🏠'} {title}</h3>
      <input
        type="search"
        aria-label={`Buscar en ${title.toLowerCase()}`}
        placeholder={scope === 'zona' ? 'Buscar zona, barrio o evento' : 'Buscar código o barrio'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="record-filters">
        <label className="form-field">
          <span>Tipo</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(KINDS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="form-field"><span>Desde</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="form-field"><span>Hasta</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="zone-list-head">
        <strong role="status">{visible.length} de {own.length} registros</strong>
        {(text || kind || from || to) && (
          <button type="button" className="btn-sm" onClick={() => { setText(''); setKind(''); setFrom(''); setTo(''); }}>Quitar filtros</button>
        )}
      </div>
      <ul className="record-list">
        {visible.slice(0, shown).map((r, i) => (
          <li key={`${r.objetivo}-${r.fecha}-${r.clase}-${i}`}>
            <span aria-hidden="true">{KINDS[r.clase].emoji}</span>
            <div>
              <strong>{r.titulo}</strong>
              {r.clase === 'reporte' ? (
                <small>{r.nombre}</small>
              ) : (
                <button type="button" className="link-btn" onClick={() => onSelect(scope, r.objetivo)}>
                  {scope === 'zona' ? r.nombre : `${r.objetivo} · ${r.barrio}`}
                </button>
              )}
              {r.detalle && <small>{r.detalle}</small>}
            </div>
            <time>{formatDate(r.fecha)}</time>
          </li>
        ))}
      </ul>
      {visible.length === 0 && <p className="empty-state">No hay registros con esos filtros.</p>}
      {visible.length > shown && (
        <button type="button" className="btn-sm zone-more" onClick={() => setShown((s) => s + PAGE)}>Ver más</button>
      )}
    </div>
  );
}
