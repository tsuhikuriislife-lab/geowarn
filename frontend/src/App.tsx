import { useCallback, useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type {
  HazardFeature,
  HazardFeatureCollection,
  HazardProperties,
  LayerFilters,
} from './types/geowarn';
import { detectZoneAtPoint } from './utils/geojsonUtils';
import { MapPanel } from './components/MapPanel';
import { AuditRiskPanel } from './components/AuditRiskPanel';

const DEFAULT_FILTERS: LayerFilters = {
  inundacion: true,
  deslizamiento: true,
  incendio_forestal: true,
  cauces: true,
  alta: true,
  media: true,
  riskPoints: true,
};

export function App() {
  const [geoJson, setGeoJson] = useState<HazardFeatureCollection | null>(null);
  const [filters, setFilters] = useState<LayerFilters>(DEFAULT_FILTERS);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [focusTrigger] = useState(0);
  const [statusBanner, setStatusBanner] = useState<string>('Cargando zonas de amenaza…');

  const loadSampleGeoJson = useCallback(async () => {
    try {
      const response = await fetch('/data/zonas_amenaza.geojson');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const parsed = (await response.json()) as HazardFeatureCollection;
      setGeoJson(parsed);
      setSelectedIndex(null);
      setStatusBanner(`Zonas cargadas: ${parsed.features.length} elementos geoespaciales`);
    } catch {
      setGeoJson({
        type: 'FeatureCollection',
        features: [],
      });
      setStatusBanner('No se pudo cargar zonas_amenaza.geojson');
    }
  }, []);

  useEffect(() => {
    void loadSampleGeoJson();
  }, [loadSampleGeoJson]);

  const handleToggleFilter = useCallback((key: keyof LayerFilters) => {
    setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleAddPoint = useCallback(
    (lng: number, lat: number) => {
      const base: HazardFeatureCollection = geoJson ?? {
        type: 'FeatureCollection',
        features: [],
      };
      const detected = detectZoneAtPoint(lng, lat, base);
      const pointNum =
        base.features.filter((f) => f.properties?.es_manual === true).length + 1;

      const newFeature: HazardFeature = {
        type: 'Feature',
        properties: {
          id_inmueble: `MAN-${String(pointNum).padStart(3, '0')}`,
          id_zona: detected.id_zona,
          nombre_zona: detected.matched
            ? `Punto #${pointNum} · ${detected.nombre_zona}`
            : `Punto #${pointNum} · Fuera de zona`,
          tipo_amenaza: detected.tipo_amenaza,
          nivel_amenaza: detected.nivel_amenaza,
          risk_level: detected.risk_level,
          localidad: detected.localidad,
          barrios: detected.barrios,
          elemento: 'punto_riesgo',
          fuente: detected.matched
            ? `Detectado en ${detected.id_zona} (editable)`
            : 'Fuera de zona de amenaza (editable)',
          es_manual: true,
        },
        geometry: {
          type: 'Point',
          coordinates: [lng, lat],
        },
      };
      const next: HazardFeatureCollection = {
        ...base,
        features: [...base.features, newFeature],
      };
      setGeoJson(next);
      setSelectedIndex(next.features.length - 1);
      setStatusBanner(
        detected.matched
          ? `Punto añadido en ${detected.id_zona} (${detected.tipo_amenaza} · prioridad ${detected.risk_level})`
          : `Punto añadido fuera de zonas de amenaza (prioridad baja)`
      );
    },
    [geoJson]
  );

  const handleUpdateFeature = useCallback(
    (index: number, patch: Partial<HazardProperties>) => {
      setGeoJson((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          features: prev.features.map((feat, i) =>
            i === index
              ? {
                  ...feat,
                  properties: {
                    ...(feat.properties ?? {}),
                    ...patch,
                  },
                }
              : feat
          ),
        };
      });
    },
    []
  );

  const handleDeleteFeature = useCallback((index: number) => {
    setGeoJson((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        features: prev.features.filter((_, i) => i !== index),
      };
    });
    setSelectedIndex(null);
    setStatusBanner('Punto eliminado del mapa');
  }, []);

  const handleMergeRiskPoints = useCallback((pointsCollection: HazardFeatureCollection) => {
    setGeoJson((prev) => {
      const base: HazardFeatureCollection = prev ?? {
        type: 'FeatureCollection',
        features: [],
      };
      const existingWithoutRiskPoints = base.features.filter(
        (f) => f.properties?.elemento !== 'punto_riesgo'
      );
      const taggedPoints = pointsCollection.features.map((f) => ({
        ...f,
        properties: {
          ...(f.properties ?? {}),
          elemento: 'punto_riesgo',
        },
      }));
      return {
        ...base,
        features: [...existingWithoutRiskPoints, ...taggedPoints],
      };
    });
    setStatusBanner(`Se superpusieron ${pointsCollection.features.length} inmuebles en el mapa`);
    setFilters((prev) => ({ ...prev, riskPoints: true }));
  }, []);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" />
          <div>
            <h1>GeoWarn</h1>
            <span className="brand-sub">
              Dashboard de Prevención de Desastres y Priorización de Riesgo
            </span>
          </div>
        </div>
        <div className="topbar-status">{statusBanner}</div>
      </header>

      <main className="split-workspace">
        <MapPanel
          geoJson={geoJson}
          filters={filters}
          onToggleFilter={handleToggleFilter}
          selectedIndex={selectedIndex}
          onSelectFeature={setSelectedIndex}
          onAddPoint={handleAddPoint}
          onUpdateFeature={handleUpdateFeature}
          onDeleteFeature={handleDeleteFeature}
          onResetSample={loadSampleGeoJson}
          focusTrigger={focusTrigger}
        />

        <aside className="studio-pane">
          <div className="dashboard-pane-header">
            <BarChart3 size={16} />
            <span>Dashboard de Prioridades y Riesgo</span>
          </div>

          <div className="tab-content">
            <AuditRiskPanel
              geoJson={geoJson}
              onMergeRiskPoints={handleMergeRiskPoints}
            />
          </div>
        </aside>
      </main>
    </div>
  );
}

export default App;
