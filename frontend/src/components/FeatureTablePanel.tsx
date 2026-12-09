import { useMemo, useState } from 'react';
import { MapPin, Search, Trash2 } from 'lucide-react';
import type { HazardFeatureCollection } from '../types/geowarn';
import { getHazardLabel } from '../utils/hazardStyles';

interface FeatureTablePanelProps {
  geoJson: HazardFeatureCollection | null;
  selectedIndex: number | null;
  onSelectAndFocus: (index: number) => void;
  onUpdateProperty: (index: number, key: string, value: string | number | null) => void;
  onDeleteFeature: (index: number) => void;
}

export function FeatureTablePanel({
  geoJson,
  selectedIndex,
  onSelectAndFocus,
  onUpdateProperty,
  onDeleteFeature,
}: FeatureTablePanelProps) {
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    if (!geoJson) return [];
    const q = query.trim().toLowerCase();
    return geoJson.features
      .map((feature, index) => ({ feature, index }))
      .filter(({ feature }) => {
        if (!q) return true;
        const p = feature.properties ?? {};
        const haystack = [
          p.id_zona,
          p.nombre_zona,
          p.tipo_amenaza,
          p.nivel_amenaza,
          p.localidad,
          p.barrios,
          p.barrio,
          p.elemento,
          p.id_inmueble,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
  }, [geoJson, query]);

  if (!geoJson) {
    return (
      <div className="empty-state">
        Fix GeoJSON syntax errors in the JSON tab to inspect and edit features in table mode.
      </div>
    );
  }

  return (
    <div className="table-pane">
      <div className="table-search-bar">
        <Search size={14} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by zona, barrio, tipo_amenaza, nivel..."
        />
        <span className="table-count">{rows.length} features</span>
      </div>

      <div className="table-scroll">
        <table className="feature-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Nombre / Elemento</th>
              <th>Tipo</th>
              <th>Nivel</th>
              <th>Umbral (mm/h)</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ feature, index }) => {
              const p = feature.properties ?? {};
              const isSelected = index === selectedIndex;
              return (
                <tr
                  key={index}
                  className={isSelected ? 'row-selected' : ''}
                  onClick={() => onSelectAndFocus(index)}
                >
                  <td className="mono">{String(p.id_zona || p.id_inmueble || `#${index + 1}`)}</td>
                  <td>
                    <div className="cell-title">
                      {String(p.nombre_zona || p.barrio || feature.geometry?.type || 'Feature')}
                    </div>
                    <div className="cell-sub">{String(p.localidad || p.elemento || '')}</div>
                  </td>
                  <td>
                    <span className={`badge badge-${String(p.elemento === 'cauce' ? 'cauce' : p.tipo_amenaza || 'other')}`}>
                      {getHazardLabel(String(p.tipo_amenaza ?? ''), p.elemento)}
                    </span>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {p.elemento === 'cauce' ? (
                      <span className="muted">—</span>
                    ) : (
                      <select
                        className="inline-select"
                        aria-label={`Hazard level for row ${index + 1}`}
                        value={String(p.nivel_amenaza ?? '')}
                        onChange={(e) =>
                          onUpdateProperty(index, 'nivel_amenaza', e.target.value || null)
                        }
                      >
                        <option value="alta">alta</option>
                        <option value="media">media</option>
                        <option value="baja">baja</option>
                        <option value="">(none)</option>
                      </select>
                    )}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="number"
                      className="inline-input"
                      aria-label={`Rainfall threshold for row ${index + 1}`}
                      value={p.umbral_lluvia_mm_h ?? ''}
                      placeholder="—"
                      onChange={(e) => {
                        const raw = e.target.value;
                        onUpdateProperty(
                          index,
                          'umbral_lluvia_mm_h',
                          raw === '' ? null : Number(raw)
                        );
                      }}
                    />
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn-xs"
                        title="Zoom to feature on map"
                        onClick={() => onSelectAndFocus(index)}
                      >
                        <MapPin size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn-xs btn-danger"
                        title="Delete feature from GeoJSON"
                        onClick={() => onDeleteFeature(index)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
