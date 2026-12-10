import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleHelp, Eye, LogIn, LogOut, Maximize2, Minimize2, Radar, Search } from 'lucide-react';
import type {
  HazardFeature,
  HazardFeatureCollection,
  HazardProperties,
  LayerFilters,
} from './types/geowarn';
import { detectZoneAtPoint } from './utils/geojsonUtils';
import { MapPanel } from './components/MapPanel';
import { AuditRiskPanel } from './components/AuditRiskPanel';
import { RainAlert } from './components/RainAlert';
import { ZoneListPanel } from './components/ZoneListPanel';
import { LoginDialog, Tutorial } from './components/Dialogs';
import { HouseListPanel } from './components/HouseListPanel';
import { PlanPanel } from './components/PlanPanel';
import { PublicHousePanel } from './components/PublicHousePanel';
import { fetchHouses, fetchPreventionPlan, fetchPublicProperty, login, logout } from './services/api';
import { EMPTY_FILTER, type HouseFilter, type PreventionPlan, type PublicProperty, type Role } from './types/plan';
import { getHouseImage } from './utils/houseIcon';
import { matchesFilter, normalizePropertyId } from './utils/houses';
import { applyTheme, type VisionMode, type ZoneRisk } from './utils/riskLevels';
import { getHazardZones, type HazardZone } from './utils/incidents';

const DEFAULT_FILTERS: LayerFilters = {
  inundacion: true,
  deslizamiento: true,
  incendio_forestal: true,
  cauces: true,
  alta: true,
  media: true,
  riskPoints: true,
};

type Tab = 'zonas' | 'plan' | 'casas' | 'datos';

function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento, la preferencia dura lo que dure la página.
  }
}

const VISION_LABELS: Record<VisionMode, string> = {
  normal: 'Colores normales',
  letras: 'Daltonismo: letras',
  figuras: 'Daltonismo: figuras',
};

const savedVision = readPreference('geowarn-vision');
const initialVision: VisionMode = savedVision === 'letras' || savedVision === 'figuras' ? savedVision : 'normal';
applyTheme(initialVision, false);

export function App() {
  const [role, setRole] = useState<Role>('publico');
  const [tab, setTab] = useState<Tab>('zonas');
  const [dialog, setDialog] = useState<'entrar' | 'ayuda' | null>(null);
  const [plan, setPlan] = useState<PreventionPlan | null>(null);
  const [houseFilter, setHouseFilter] = useState<HouseFilter>(EMPTY_FILTER);
  const [focusHouse, setFocusHouse] = useState<{ id: string; n: number } | null>(null);
  const [searchText, setSearchText] = useState('');
  const [publicResult, setPublicResult] = useState<PublicProperty | null>(null);
  const [publicMessage, setPublicMessage] = useState('');
  const [vision, setVision] = useState<VisionMode>(initialVision);
  const [visionMenu, setVisionMenu] = useState(false);
  const [dark, setDark] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [panelFull, setPanelFull] = useState(false);
  const [globe, setGlobe] = useState(false);
  const [fitRequest, setFitRequest] = useState<{ n: number; all: boolean } | null>(null);
  const [houseScale, setHouseScale] = useState(() => Number(readPreference('geowarn-casas')) || 1);
  const [geoJson, setGeoJson] = useState<HazardFeatureCollection | null>(null);
  const [houses, setHouses] = useState<HazardFeatureCollection | null>(null);
  const [filters, setFilters] = useState<LayerFilters>(DEFAULT_FILTERS);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [focusTrigger, setFocusTrigger] = useState(0);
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
      setStatusBanner('');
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

  const zones = useMemo(() => getHazardZones(geoJson), [geoJson]);
  const zoneRisks = useMemo<Record<string, ZoneRisk>>(
    () =>
      Object.fromEntries(
        (plan?.zonas ?? []).map((z) => [
          z.id_zona,
          { level: z.nivel_zona, critical: z.antes.critico, total: z.inmuebles, order: z.orden },
        ])
      ),
    [plan]
  );
  const selectedZoneId =
    selectedIndex !== null ? geoJson?.features[selectedIndex]?.properties?.id_zona ?? null : null;

  /** Deja el mapa a la vista para mostrar lo que se eligió. */
  const showMap = useCallback(() => {
    setPanelFull(false);
    setGlobe(false);
  }, []);

  useEffect(() => {
    if (!panelFull) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open], .vision-menu')) setPanelFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelFull]);

  const handleSelectZone = useCallback((zone: HazardZone) => {
    showMap();
    setSelectedIndex(zone.featureIndex);
    setFocusTrigger((n) => n + 1);
  }, [showMap]);

  const handleSelectZoneId = (id: string) => {
    const zone = zones.find((z) => z.id === id);
    if (zone) handleSelectZone(zone);
  };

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

  useEffect(() => {
    fetchPreventionPlan()
      .then(setPlan)
      .catch(() => setStatusBanner('No se pudo cargar el plan de prevención'));
  }, []);

  const handleLogin = useCallback(async (key: string): Promise<string | null> => {
    const result = await login(key);
    if ('error' in result) return result.error;
    try {
      const loaded = await fetchHouses();
      setHouses(loaded);
      setRole(result.role);
      setTab(result.role === 'campo' ? 'casas' : 'zonas');
      setDialog(null);
      setPanelOpen(true);
      setStatusBanner(`${loaded.features.length} casas en el mapa`);
      return null;
    } catch {
      logout();
      return 'No se pudieron cargar las casas.';
    }
  }, []);

  const handleLogout = () => {
    logout();
    setHouses(null);
    setHouseFilter(EMPTY_FILTER);
    setFocusHouse(null);
    setRole('publico');
    setTab('zonas');
    setStatusBanner('Vista pública');
  };

  const visibleHouses = useMemo<HazardFeatureCollection | null>(
    () =>
      houses && {
        ...houses,
        features: houses.features.filter((h) => matchesFilter(h, houseFilter)),
      },
    [houses, houseFilter]
  );

  const showAllLayers = () =>
    setFilters((prev) => ({
      ...prev,
      riskPoints: true,
      inundacion: true,
      deslizamiento: true,
      incendio_forestal: true,
    }));

  const handleSelectHouse = useCallback((id: string) => {
    showMap();
    setSelectedIndex(null);
    showAllLayers();
    setFocusHouse((prev) => ({ id, n: (prev?.n ?? 0) + 1 }));
  }, [showMap]);

  const handleSearch = async (text: string) => {
    const id = normalizePropertyId(text);
    if (role === 'publico') {
      setTab('casas');
      setPanelOpen(true);
    }
    if (!id) {
      const message = 'Escribe un código como INM-00483 o 483.';
      setPublicResult(null);
      setPublicMessage(message);
      setStatusBanner(message);
      return;
    }
    if (role !== 'publico') {
      if (houses?.features.some((h) => h.properties?.id_inmueble === id)) {
        setHouseFilter(EMPTY_FILTER);
        handleSelectHouse(id);
        setStatusBanner(`Casa ${id}`);
      } else {
        setStatusBanner(role === 'campo' ? `${id} no está entre tus visitas` : `No encontramos ${id}`);
      }
      return;
    }
    const result = await fetchPublicProperty(id);
    setPublicResult('property' in result ? result.property : null);
    setPublicMessage('error' in result ? result.error : '');
  };

  const changeVision = (next: VisionMode) => {
    applyTheme(next, dark);
    setVision(next);
    setVisionMenu(false);
    savePreference('geowarn-vision', next);
  };

  const handleDarkChange = (next: boolean) => {
    applyTheme(vision, next);
    setDark(next);
  };

  const handleFilter = (next: HouseFilter) => {
    setHouseFilter(next);
    setSelectedIndex(null);
    showAllLayers();
    setFitRequest((prev) => ({ n: (prev?.n ?? 0) + 1, all: !Object.values(next).some(Boolean) }));
  };

  const tabs: Array<[Tab, string]> =
    role === 'campo'
      ? [['casas', 'Visitas'], ['zonas', 'Zonas']]
      : role === 'funcionario'
        ? [['zonas', 'Zonas'], ['plan', 'Plan'], ['casas', 'Casas'], ['datos', 'Datos']]
        : [['zonas', 'Zonas'], ['plan', 'Plan'], ['casas', 'Mi casa']];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-logo"><Radar size={20} /></span>
          <div>
            <h1>GeoWarn</h1>
            <span className="brand-sub">
              Prevención de desastres
            </span>
          </div>
        </div>
        <form
          className="topbar-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSearch(searchText);
          }}
        >
          <Search size={15} aria-hidden="true" />
          <input
            aria-label="Buscar casa por código"
            placeholder="Buscar casa: 483"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </form>
        <div className="topbar-status" role="status">{statusBanner}</div>
        <div className="demo-pill">Datos de demostración</div>
        <div className="vision-picker" onKeyDown={(e) => e.key === 'Escape' && setVisionMenu(false)}>
          <button
            type="button"
            className={`topbar-btn ${vision === 'normal' ? '' : 'is-on'}`}
            aria-expanded={visionMenu}
            title="Opciones para daltonismo"
            aria-label="Opciones para daltonismo"
            onClick={() => setVisionMenu((open) => !open)}
          >
            <Eye size={17} />
          </button>
          {visionMenu && (
            <div className="vision-menu" role="group" aria-label="Opciones para daltonismo">
              {(Object.keys(VISION_LABELS) as VisionMode[]).map((mode) => (
                <button key={mode} type="button" aria-pressed={vision === mode} onClick={() => changeVision(mode)}>
                  <img src={getHouseImage('critico', mode, dark)} alt="" width={26} height={26} />
                  {VISION_LABELS[mode]}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" className="topbar-btn" title="Cómo usar GeoWarn" aria-label="Ayuda" onClick={() => setDialog('ayuda')}>
          <CircleHelp size={17} />
        </button>
        {role === 'publico' ? (
          <button type="button" className="topbar-btn with-text" onClick={() => setDialog('entrar')}>
            <LogIn size={15} /> Entrar
          </button>
        ) : (
          <button type="button" className="topbar-btn with-text" onClick={handleLogout} title="Cerrar sesión">
            <LogOut size={15} /> {role === 'campo' ? 'Campo' : 'Funcionario'}
          </button>
        )}
      </header>

      <main className={`split-workspace ${panelOpen ? '' : 'panel-closed'} ${panelFull ? 'panel-full' : ''}`}>
        <MapPanel
          geoJson={geoJson}
          zones={zones}
          houses={visibleHouses}
          zoneRisks={zoneRisks}
          vision={vision}
          dark={dark}
          onDarkChange={handleDarkChange}
          panelOpen={panelOpen}
          covered={panelFull}
          globe={globe}
          onGlobe={setGlobe}
          onTogglePanel={() => setPanelOpen((open) => !open)}
          fitRequest={fitRequest}
          houseScale={houseScale}
          onHouseScale={(scale) => {
            setHouseScale(scale);
            savePreference('geowarn-casas', String(scale));
          }}
          focusHouse={focusHouse}
          canEdit={role === 'funcionario'}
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
          <div className="studio-head">
            <div className="studio-tabs" role="tablist">
              {tabs.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={`tab-btn ${tab === id ? 'active' : ''}`}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="panel-size"
              aria-pressed={panelFull}
              title={panelFull ? 'Volver a ver el mapa (Esc)' : 'Ver el panel en toda la pantalla'}
              onClick={() => setPanelFull((full) => !full)}
            >
              {panelFull ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              <span>{panelFull ? 'Reducir' : 'Ampliar'}</span>
            </button>
          </div>
          <div className="tab-content" key={tab}>
            {tab === 'zonas' && <RainAlert zones={zones} onSelectZone={handleSelectZone} />}
            {tab === 'zonas' && (
              <ZoneListPanel
                zones={zones}
                zoneRisks={zoneRisks}
                selectedZoneId={selectedZoneId}
                onSelectZone={handleSelectZone}
                vision={vision}
                dark={dark}
                full={panelFull}
              />
            )}
            {tab === 'plan' && plan && (
              <PlanPanel
                plan={plan}
                houses={houses}
                onSelectHouse={(id) => {
                  setHouseFilter(EMPTY_FILTER);
                  handleSelectHouse(id);
                }}
                onSelectZone={handleSelectZoneId}
              />
            )}
            {tab === 'casas' && role === 'publico' && (
              <PublicHousePanel result={publicResult} message={publicMessage} onSearch={handleSearch} />
            )}
            {tab === 'casas' && role !== 'publico' && houses && (
              <HouseListPanel
                houses={houses}
                role={role}
                filter={houseFilter}
                onFilter={handleFilter}
                onSelectHouse={handleSelectHouse}
              />
            )}
            {tab === 'datos' && role === 'funcionario' && <AuditRiskPanel geoJson={geoJson} plan={plan} onSelectZone={handleSelectZoneId} />}
          </div>
        </aside>
      </main>
      {dialog === 'entrar' && <LoginDialog onLogin={handleLogin} onClose={() => setDialog(null)} />}
      {dialog === 'ayuda' && <Tutorial role={role} dark={dark} onClose={() => setDialog(null)} />}
    </div>
  );
}

export default App;
