import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { HazardFeatureCollection } from '../types/geowarn';
import { EMPTY_FILTER, MEASURE_INFO, MEASURES, type HouseFilter, type Measure, type Role } from '../types/plan';
import { getHazardLabel } from '../utils/hazardStyles';
import { readVisits, saveVisits, visitsToCsv, type Visit } from '../utils/visits';
import { VisitForm } from './VisitForm';
import { matchesFilter } from '../utils/houses';
import { getRiskLevel, getScore, RISK_LABELS, RISK_LEVELS } from '../utils/riskLevels';

const PAGE = 40;

interface HouseListPanelProps {
  houses: HazardFeatureCollection;
  role: Role;
  filter: HouseFilter;
  onFilter: (filter: HouseFilter) => void;
  onSelectHouse: (id: string) => void;
}

export function HouseListPanel({ houses, role, filter, onFilter, onSelectHouse }: HouseListPanelProps) {
  const [shown, setShown] = useState(PAGE);
  const visible = useMemo(() => houses.features.filter((h) => matchesFilter(h, filter)), [houses, filter]);
  const [visits, setVisits] = useState(readVisits);
  const active = Object.values(filter).some(Boolean);

  const saveVisit = (id: string, visit: Visit): boolean => {
    const next = { ...readVisits(), [id]: visit };
    if (!saveVisits(next)) return false;
    setVisits(next);
    return true;
  };

  const downloadVisits = () => {
    // El BOM hace que Excel lea bien las tildes
    const url = URL.createObjectURL(new Blob(['\ufeff', visitsToCsv(visits)], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'visitas.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Cada lista solo ofrece valores compatibles con los demás filtros
  const options = (key: keyof HouseFilter) =>
    [
      ...new Set(
        houses.features
          .filter((h) => matchesFilter(h, { ...filter, [key]: '' }))
          .map((h) => String(h.properties?.[key] ?? ''))
      ),
    ].sort();

  const select = (key: keyof HouseFilter, label: string, values: string[], text = (v: string) => v) => (
    <label className="form-field">
      <span>{label}</span>
      <select
        value={filter[key]}
        onChange={(e) => {
          setShown(PAGE);
          onFilter({ ...filter, [key]: e.target.value });
        }}
      >
        <option value="">Todas</option>
        {values.map((v) => <option key={v} value={v}>{text(v)}</option>)}
      </select>
    </label>
  );

  return (
    <section className="panel-section">
      <h2>{role === 'campo' ? 'Casas por visitar' : 'Casas por prioridad'}</h2>
      <p className="zone-intro">
        {role === 'campo'
          ? 'Empieza por la primera. Pulsa una para verla en el mapa.'
          : 'De mayor a menor riesgo. Los filtros también cambian el mapa.'}
      </p>

      <div className="filter-grid">
        {select('localidad', 'Localidad', options('localidad'))}
        {select('barrio', 'Barrio', options('barrio'))}
        {select('id_zona', 'Zona', options('id_zona'))}
        {select('tipo_amenaza', 'Amenaza', options('tipo_amenaza'), getHazardLabel)}
        {select('nivel_riesgo', 'Riesgo', RISK_LEVELS, (v) => RISK_LABELS[v as keyof typeof RISK_LABELS])}
        {select('medida', 'Medida', MEASURES, (v) => MEASURE_INFO[v as Measure].label)}
        {select('construccion', 'Construcción', options('construccion'), (v) => (v === 'nueva' ? 'Nueva (2026)' : 'Anterior a 2026'))}
      </div>

      <div className="zone-list-head">
        <strong role="status">{visible.length} de {houses.features.length} casas</strong>
        {active && (
          <button type="button" className="btn-sm" onClick={() => onFilter(EMPTY_FILTER)}>Quitar filtros</button>
        )}
      </div>

      {role === 'campo' && Object.keys(visits).length > 0 && (
        <button type="button" className="btn-sm" onClick={downloadVisits}>
          <Download size={14} /> Descargar visitas ({Object.keys(visits).length})
        </button>
      )}

      <div className="zone-list">
        {visible.slice(0, shown).map((house) => {
          const p = house.properties;
          const level = getRiskLevel(house);
          const measure = MEASURE_INFO[p.medida as Measure];
          return (
            <div key={p.id_inmueble} className="house-item">
              <button type="button" className="zone-row" onClick={() => onSelectHouse(String(p.id_inmueble))}>
                <span className={`zone-icon tone-${level}`}>{getScore(house)?.toFixed(0)}</span>
                <span className="zone-text">
                  <strong>{p.id_inmueble}{p.construccion === 'nueva' && ' · 🏗️ Nueva'}</strong>
                  <small>{p.barrio} · {getHazardLabel(String(p.tipo_amenaza))}</small>
                  <small>{role === 'campo' ? String(p.motivo_medida) : `${measure?.emoji} ${measure?.label}`}</small>
                </span>
                <span className={`zone-badge tone-${level}`}>{RISK_LABELS[level]}</span>
              </button>
              {role === 'campo' && (
                <VisitForm
                  id={String(p.id_inmueble)}
                  visit={visits[String(p.id_inmueble)]}
                  onSave={(visit) => saveVisit(String(p.id_inmueble), visit)}
                />
              )}
            </div>
          );
        })}
      </div>
      {visible.length === 0 && <p className="empty-state">Ninguna casa cumple esos filtros.</p>}
      {visible.length > shown && (
        <button type="button" className="btn-sm zone-more" onClick={() => setShown((s) => s + PAGE)}>Ver más</button>
      )}
    </section>
  );
}
