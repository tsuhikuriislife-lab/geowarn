import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleHelp, Eye, LogIn, LogOut, Maximize2, Minimize2, Phone, Radar, Search } from 'lucide-react';
import type {
  HazardFeature,
  HazardFeatureCollection,
  HazardProperties,
  HistoricalEvent,
  LayerFilters,
  PredictiveCatastropheResponse,
  RainfallWarning,
} from './types/geowarn';
import { detectZoneAtPoint } from './utils/geojsonUtils';
import { MapPanel } from './components/MapPanel';
import { AligeoChat } from './components/AligeoChat';
import { AuditRiskPanel } from './components/AuditRiskPanel';
import { RainAlert } from './components/RainAlert';
import { ZoneListPanel } from './components/ZoneListPanel';
import { LoginDialog, Tutorial } from './components/Dialogs';
import { HouseListPanel } from './components/HouseListPanel';
import { PlanPanel } from './components/PlanPanel';
import { PublicHousePanel } from './components/PublicHousePanel';
import { AgendaPanel } from './components/AgendaPanel';
import { EmergencyAlerts, EmergencyDialog, ZoneEmergencies } from './components/Emergency';
import { AddFamily } from './components/AddFamily';
import { CommunityPanel } from './components/CommunityPanel';
import { FamilyHistoryPanel, FamilyHomePanel, MovePanel } from './components/FamilyPanel';
import { RecordsPanel } from './components/RecordsPanel';
import { ReportForm } from './components/ReportForm';
import { VisitBar } from './components/VisitForm';
import {
  checkSession,
  fetchAddedHouses,
  fetchCommunityZone,
  fetchEmergencies,
  fetchFamilyHome,
  fetchHistoricalEvents,
  fetchHouses,
  fetchPredictiveCatastrophes,
  fetchPreventionPlan,
  fetchPublicProperty,
  fetchRainfallWarning,
  fetchReports,
  login,
  loginFamily,
  logout,
  resolveReport,
} from './services/api';
import type { AddedHouse, CommunityZone, MapRoute, ZoneEmergency } from './types/community';
import type { FamilyHome, MapMark, Report, Scope } from './types/records';
import { useVisits } from './utils/useVisits';
import { EMPTY_FILTER, ROLE_LABELS, type HouseFilter, type PreventionPlan, type PublicProperty, type Role } from './types/plan';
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

const EMERGENCY_REFRESH_MS = 8000;

type Tab = 'zonas' | 'plan' | 'casas' | 'datos' | 'registros' | 'historial' | 'mudarme' | 'reportar' | 'comunidad';

const REFRESH_MS = 30_000;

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
  const [dialog, setDialog] = useState<'entrar' | 'ayuda' | 'emergencia' | null>(null);
  const [family, setFamily] = useState<FamilyHome | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [emergencies, setEmergencies] = useState<ZoneEmergency[]>([]);
  const [emergencyPlans, setEmergencyPlans] = useState<CommunityZone[]>([]);
  const [focusZone, setFocusZone] = useState<{ id: string; n: number } | null>(null);
  const [meetingZones, setMeetingZones] = useState<CommunityZone[]>([]);
  const [addedHouses, setAddedHouses] = useState<AddedHouse[]>([]);
  const showMeetingPoint = useCallback((zone: CommunityZone | null) => setMeetingZones(zone ? [zone] : []), []);
  const [picking, setPicking] = useState(false);
  const [pickedPoint, setPickedPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lng: number; n: number } | null>(null);
  const isCrew = role === 'equipo' || role === 'campo';
  const { visits, unsent, error: visitError, save: saveVisit } = useVisits(isCrew);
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
  const [historicalEvents, setHistoricalEvents] = useState<HistoricalEvent[]>([]);
  const [rainfallWarning, setRainfallWarning] = useState<RainfallWarning | null>(null);
  const [predictiveReport, setPredictiveReport] = useState<PredictiveCatastropheResponse | null>(null);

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

  useEffect(() => {
    void fetchRainfallWarning()
      .then(setRainfallWarning)
      .catch(() => setRainfallWarning(null));
    if (role !== 'equipo') {
      setHistoricalEvents([]);
      setPredictiveReport(null);
      return;
    }
    void fetchHistoricalEvents()
      .then(setHistoricalEvents)
      .catch(() => setHistoricalEvents([]));
    void fetchPredictiveCatastrophes()
      .then(setPredictiveReport)
      .catch(() => setPredictiveReport(null));
  }, [role]);

  const aligeoContext = useMemo<Record<string, unknown>>(() => {
    const activeZone = selectedZoneId
      ? zones.find((z) => z.id === selectedZoneId)
      : undefined;
    const activeZonePlan = selectedZoneId
      ? plan?.zonas.find((z) => z.id_zona === selectedZoneId)
      : undefined;
    const focusedHouseFeature = focusHouse
      ? houses?.features.find((h) => h.properties?.id_inmueble === focusHouse.id)
      : undefined;

    if (role === 'publico' || role === 'familia') {
      const ownPublicProp = family
        ? {
            id_inmueble: family.casa.id_inmueble,
            id_zona: family.casa.id_zona,
            nombre_zona: family.casa.nombre_zona,
            tipo_amenaza: family.casa.tipo_amenaza,
            nivel_riesgo: family.casa.nivel_riesgo,
            que_hacer: family.casa.que_hacer,
          }
        : publicResult;
      return {
        public_property: ownPublicProp,
        selected_zone: activeZone
          ? {
              id_zona: activeZone.id,
              nombre_zona: activeZone.nombre,
              tipo_amenaza: activeZone.tipo,
              nivel_zona: activeZonePlan?.nivel_zona ?? activeZone.intensity,
            }
          : null,
        active_rain_alerts: (rainfallWarning?.stations ?? [])
          .flatMap((s) => s.zonas_en_alerta)
          .slice(0, 6),
      };
    }

    if (role === 'campo') {
      return {
        selected_zone: activeZone
          ? {
              id_zona: activeZone.id,
              nombre_zona: activeZone.nombre,
              tipo_amenaza: activeZone.tipo,
              nivel_zona: activeZonePlan?.nivel_zona ?? activeZone.intensity,
              medida_principal: activeZonePlan?.medida_principal ?? null,
            }
          : null,
        selected_house: focusedHouseFeature?.properties ?? null,
        visits_pending_total: houses?.features.length ?? 0,
        zones_summary: (plan?.zonas ?? []).slice(0, 14).map((z) => ({
          id_zona: z.id_zona,
          nombre_zona: z.nombre_zona,
          nivel_zona: z.nivel_zona,
          medida_principal: z.medida_principal,
        })),
      };
    }

    // equipo (funcionario)
    const zoneEvents = selectedZoneId
      ? historicalEvents.filter((e) => e.id_zona === selectedZoneId)
      : historicalEvents;
    return {
      selected_zone: activeZone
        ? {
            id_zona: activeZone.id,
            nombre_zona: activeZone.nombre,
            tipo_amenaza: activeZone.tipo,
            nivel_zona: activeZonePlan?.nivel_zona ?? activeZone.intensity,
            inmuebles: activeZonePlan?.inmuebles ?? 0,
            personas: activeZonePlan?.personas ?? 0,
            vulnerables_en_critico: activeZonePlan?.vulnerables_en_critico ?? 0,
            medida_principal: activeZonePlan?.medida_principal ?? null,
          }
        : null,
      selected_house: focusedHouseFeature?.properties ?? null,
      total_properties: houses?.features.length ?? 0,
      plan_meta: plan?.meta ?? null,
      zones_summary: (plan?.zonas ?? []).map((z) => ({
        orden: z.orden,
        id_zona: z.id_zona,
        nombre_zona: z.nombre_zona,
        nivel_zona: z.nivel_zona,
        inmuebles: z.inmuebles,
        criticos_antes: z.antes.critico,
        medida_principal: z.medida_principal,
      })),
      rainfall_stations: rainfallWarning?.stations ?? [],
      historical_events: zoneEvents.slice(0, 20),
      predictive_summary: predictiveReport?.resumen ?? null,
      predictive_top_zones: (predictiveReport?.zonas ?? []).slice(0, 6).map((z) => ({
        orden_predictivo: z.orden_predictivo,
        id_zona: z.id_zona,
        probabilidad_pct: z.probabilidad_pct,
        personas_expuestas: z.personas_expuestas,
        eventos_historicos: z.eventos_historicos,
      })),
    };
  }, [
    role,
    selectedZoneId,
    zones,
    plan,
    focusHouse,
    houses,
    family,
    publicResult,
    historicalEvents,
    rainfallWarning,
    predictiveReport,
  ]);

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

  // Si la cookie de sesión expira y el refresh falla, pide volver a iniciar sesión.
  useEffect(() => {
    const onExpired = () => {
      if (role === 'equipo' || role === 'campo') {
        setStatusBanner('Tu sesión expiró. Vuelve a iniciar sesión.');
        setDialog('entrar');
      }
    };
    window.addEventListener('geowarn:session-expired', onExpired);
    return () => window.removeEventListener('geowarn:session-expired', onExpired);
  }, [role]);

  // Restaura sesión existente si hay cookie HttpOnly válida en el navegador.
  useEffect(() => {
    void (async () => {
      const user = await checkSession();
      if (!user) return;
      try {
        const loaded = await fetchHouses();
        setHouses(loaded);
        setRole(user.role);
        setTab(user.role === 'equipo' ? 'zonas' : 'casas');
        setStatusBanner(`Sesión activa (${user.full_name}) · ${loaded.features.length} casas`);
      } catch {
        // Si no se pudieron cargar las casas, se queda en vista pública.
      }
    })();
  }, []);

  const activateAuthenticatedRole = useCallback(
    async (nextRole: Role, fullName?: string): Promise<string | null> => {
      try {
        if (nextRole === 'familia') {
          const home = await fetchFamilyHome();
          setFamily(home);
          setHouses({ type: 'FeatureCollection', features: [home.geojson] });
          setRole('familia');
          setTab('casas');
          setDialog(null);
          setPanelOpen(true);
          setPicking(false);
          setPickedPoint(null);
          setSearchText('');
          setPublicResult(null);
          setStatusBanner(`Casa ${home.casa.id_inmueble}`);
          showMap();
          setSelectedIndex(null);
          setFocusHouse((prev) => ({ id: home.casa.id_inmueble, n: (prev?.n ?? 0) + 1 }));
          return null;
        }
        const loaded = await fetchHouses();
        setHouses(loaded);
        showMap();
        setRole(nextRole);
        setTab(nextRole === 'equipo' ? 'zonas' : 'casas');
        setDialog(null);
        setPanelOpen(true);
        setPicking(false);
        setPickedPoint(null);
        setSearchText('');
        setPublicResult(null);
        setStatusBanner(
          fullName
            ? `Sesión iniciada (${fullName}) · ${loaded.features.length} casas en el mapa`
            : `${loaded.features.length} casas en el mapa`
        );
        return null;
      } catch {
        await logout();
        return 'No se pudieron cargar las casas.';
      }
    },
    [showMap]
  );

  const handleLogin = useCallback(
    async (email: string, password: string): Promise<string | null> => {
      const result = await login(email, password);
      if ('error' in result) return result.error;
      return activateAuthenticatedRole(result.role, result.user.full_name);
    },
    [activateAuthenticatedRole]
  );

  const handleFamilyLogin = useCallback(
    async (house: string, key: string): Promise<string | null> => {
      const result = await loginFamily(house, key);
      if ('error' in result) return result.error;
      return activateAuthenticatedRole(result.role);
    },
    [activateAuthenticatedRole]
  );

  const handleLogout = async () => {
    await logout();
    showMap();
    setHouses(null);
    setFamily(null);
    setReports([]);
    setMeetingZones([]);
    setAddedHouses([]);
    setPicking(false);
    setPickedPoint(null);
    setSearchText('');
    setHouseFilter(EMPTY_FILTER);
    setFocusHouse(null);
    setFitRequest((prev) => ({ n: (prev?.n ?? 0) + 1, all: true }));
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

  // Reportes para el personal y novedades para la familia
  const refresh = useCallback(async () => {
    if (role === 'equipo' || role === 'campo') await Promise.all([
      fetchReports().then(setReports, () => undefined),
      fetchAddedHouses().then(setAddedHouses, () => undefined),
    ]);
    if (role === 'equipo') await fetchPredictiveCatastrophes().then(setPredictiveReport, () => undefined);
    if (role === 'familia') await fetchFamilyHome().then(setFamily, () => undefined);
  }, [role]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const pendingReports = reports.filter((r) => r.estado === 'pendiente').length;
  const loadEmergencies = useCallback(async () => {
    const next = await fetchEmergencies().catch(() => null); // se reintenta en el siguiente turno
    if (!next) return;
    // Si no cambió nada se conserva, para no reiniciar la animación
    setEmergencies((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, []);
  useEffect(() => {
    void loadEmergencies();
    const timer = window.setInterval(() => void loadEmergencies(), EMERGENCY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [loadEmergencies]);
  const emergencyZones = useMemo(() => emergencies.map((e) => e.id_zona), [emergencies]);
  useEffect(() => {
    let current = true;
    Promise.all(emergencyZones.map(fetchCommunityZone)).then(
      (loaded) => current && setEmergencyPlans(loaded),
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [emergencyZones]);
  const guidedZones = useMemo(
    () => [...meetingZones, ...emergencyPlans.filter((e) => !meetingZones.some((z) => z.id_zona === e.id_zona))],
    [meetingZones, emergencyPlans]
  );
  const routes = useMemo<MapRoute[]>(
    () => guidedZones.filter((z) => z.ruta.length > 1).map((z) => ({ id: z.id_zona, points: z.ruta, label: 'Ruta ficticia · solo demostración' })),
    [guidedZones]
  );
  const showZone = (id: string) => {
    showMap();
    setFocusZone((prev) => ({ id, n: (prev?.n ?? 0) + 1 }));
  };

  const marks = useMemo<MapMark[]>(
    () => [
      ...reports.map(({ id, latitud, longitud, estado, descripcion }) => ({
        id,
        lat: latitud,
        lng: longitud,
        kind: estado,
        label: `${estado === 'aprobado' ? 'Por evaluar' : 'Reporte por revisar'}: ${descripcion}`,
      })),
      ...addedHouses.map((h) => ({ id: h.id_inmueble, lat: h.latitud, lng: h.longitud, kind: 'aprobado' as const, label: `${h.id_inmueble} · casa por evaluar` })),
      ...guidedZones.flatMap((z) =>
        z.punto ? [{ id: `encuentro-${z.id_zona}`, lat: z.punto.latitud, lng: z.punto.longitud, kind: 'encuentro' as const, label: `Punto de encuentro de ${z.nombre_zona} (ficticio · solo demostración)` }] : []
      ),
      ...(pickedPoint ? [{ ...pickedPoint, id: 'elegido', kind: 'elegido' as const, label: 'Lugar elegido' }] : []),
    ],
    [reports, pickedPoint, addedHouses, guidedZones]
  );

  const showPoint = (lat: number, lng: number) => {
    showMap();
    setFocusPoint((prev) => ({ lat, lng, n: (prev?.n ?? 0) + 1 }));
  };

  /** Lleva el mapa a una casa o zona, si este usuario puede verla. */
  const handleSelectTarget = (scope: Scope, id: string) => {
    if (scope === 'zona') handleSelectZoneId(id);
    else if (houses?.features.some((h) => h.properties?.id_inmueble === id)) {
      setHouseFilter(EMPTY_FILTER);
      handleSelectHouse(id);
    } else setStatusBanner(`${id} no está entre tus casas por visitar`);
  };

  const selectTab = (next: Tab) => {
    // Las dos columnas de Registros necesitan espacio
    if (next === 'registros') setPanelFull(true);
    else if (tab === 'registros') setPanelFull(false);
    if (next !== tab) {
      setPicking(false);
      setPickedPoint(null);
    }
    setTab(next);
  };

  const zoneName = (id: string) => zones.find((z) => z.id === id)?.nombre ?? id;

  const tabs: Array<[Tab, string]> =
    role === 'campo'
      ? [['casas', 'Visitas'], ['zonas', 'Zonas'], ['comunidad', 'Comunidad'], ['registros', 'Registros']]
      : role === 'equipo'
        ? [['zonas', 'Zonas'], ['plan', 'Plan'], ['casas', 'Casas'], ['comunidad', 'Comunidad'], ['datos', 'Datos'], ['registros', pendingReports ? `Registros (${pendingReports})` : 'Registros']]
        : role === 'familia'
          ? [['casas', 'Mi casa'], ['historial', 'Historial'], ['mudarme', 'Mudarme'], ['reportar', 'Reportar']]
          : [['zonas', 'Zonas'], ['plan', 'Plan'], ['casas', 'Mi casa'], ['reportar', 'Reportar']];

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
        {role !== 'familia' && <form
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
        </form>}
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
        {!isCrew && (
          <button type="button" className="topbar-btn sos-btn" aria-label="Emergencia" onClick={() => setDialog('emergencia')}>
            <Phone size={15} /> SOS
          </button>
        )}
        <button type="button" className="topbar-btn" title="Cómo usar GeoWarn" aria-label="Ayuda" onClick={() => setDialog('ayuda')}>
          <CircleHelp size={17} />
        </button>
        {role === 'publico' ? (
          <button type="button" className="topbar-btn with-text" onClick={() => setDialog('entrar')}>
            <LogIn size={15} /> Entrar
          </button>
        ) : (
          <button type="button" className="topbar-btn with-text" onClick={handleLogout} title={`${ROLE_LABELS[role].full}. Cerrar sesión`}>
            <LogOut size={15} /> <span>{ROLE_LABELS[role].short}</span>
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
          canEdit={role === 'equipo'}
          canSimulate={isCrew}
          onEmergency={isCrew ? undefined : () => setDialog('emergencia')}
          picking={picking}
          onPick={(lat, lng) => {
            setPickedPoint({ lat, lng });
            setPicking(false);
            setPanelOpen(true);
          }}
          marks={marks}
          routes={routes}
          emergencyZones={emergencyZones}
          focusZone={focusZone}
          focusPoint={focusPoint}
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
                  onClick={() => selectTab(id)}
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
          {isCrew && (
            <EmergencyAlerts onSelectHouse={(id) => handleSelectTarget('inmueble', id)} />
          )}
          <ZoneEmergencies
            emergencies={emergencies}
            homeZoneId={family?.casa.id_zona ?? null}
            canClose={isCrew}
            onShowZone={showZone}
            onClosed={() => void loadEmergencies()}
          />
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
                extra={role === 'campo' ? (id) => <VisitBar target={{ tipo: 'zona', objetivo: id }} visits={visits} onSave={saveVisit} /> : undefined}
              />
            )}
            {tab === 'plan' && plan && (
              <PlanPanel
                plan={plan}
                predictive={role === 'equipo' ? predictiveReport : null}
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
            {tab === 'casas' && family && (
              <>
                <RainAlert zones={zones} onSelectZone={handleSelectZone} onlyZone={family.casa.id_zona} />
                <FamilyHomePanel home={family} onShowHouse={() => handleSelectHouse(family.casa.id_inmueble)} onShowPoint={showPoint} onCommunity={showMeetingPoint} />
              </>
            )}
            {tab === 'comunidad' && isCrew && <CommunityPanel role={role} onShowPoint={showPoint} onZones={setMeetingZones} />}
            {tab === 'historial' && family && <FamilyHistoryPanel home={family} />}
            {tab === 'mudarme' && <MovePanel zones={zones} onShowZone={handleSelectZoneId} />}
            {tab === 'reportar' && (
              <ReportForm
                point={pickedPoint}
                picking={picking}
                onPick={() => {
                  showMap();
                  setPicking((on) => !on);
                }}
                onSent={() => setPickedPoint(null)}
              />
            )}
            {tab === 'registros' && isCrew && (
              <RecordsPanel
                role={role}
                reports={reports}
                version={JSON.stringify([visits, reports])}
                onSelect={handleSelectTarget}
                onShowReport={(report) => showPoint(report.latitud, report.longitud)}
                onResolveReport={async (id, estado) => {
                  await resolveReport(id, estado);
                  await refresh();
                }}
              />
            )}
            {tab === 'casas' && role === 'campo' && (
              <AgendaPanel
                visits={visits}
                unsent={unsent}
                error={visitError}
                zoneName={zoneName}
                onSave={saveVisit}
                onSelect={(target) => handleSelectTarget(target.tipo, target.objetivo)}
              />
            )}
            {tab === 'casas' && role === 'equipo' && (
              <AddFamily
                point={pickedPoint}
                picking={picking}
                onPick={() => {
                  showMap();
                  setPicking((on) => !on);
                }}
                onAdded={() => {
                  setPickedPoint(null);
                  void refresh();
                }}
              />
            )}
            {tab === 'casas' && isCrew && houses && (
              <HouseListPanel
                houses={houses}
                role={role}
                filter={houseFilter}
                onFilter={handleFilter}
                onSelectHouse={handleSelectHouse}
                visits={visits}
                onSaveVisit={saveVisit}
              />
            )}
            {tab === 'datos' && role === 'equipo' && (
              <AuditRiskPanel
                geoJson={geoJson}
                plan={plan}
                predictive={predictiveReport}
                onSelectZone={handleSelectZoneId}
                onRequireLogin={() => setDialog('entrar')}
              />
            )}
          </div>
        </aside>
      </main>
      <AligeoChat role={role} context={aligeoContext} />
      {dialog === 'entrar' && (
        <LoginDialog
          onLogin={handleLogin}
          onFamilyLogin={handleFamilyLogin}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'emergencia' && (
        <EmergencyDialog
          houseId={family?.casa.id_inmueble ?? null}
          homeZoneId={family?.casa.id_zona ?? null}
          zones={zones}
          onRaised={async (id) => {
            setDialog(null);
            await loadEmergencies();
            showZone(id);
          }}
          pending={family?.aviso_pendiente ?? false}
          onSent={() => void refresh()}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'ayuda' && <Tutorial role={role} dark={dark} onClose={() => setDialog(null)} />}
    </div>
  );
}

export default App;
