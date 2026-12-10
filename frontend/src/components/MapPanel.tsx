import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ChevronRight, Crosshair, Globe, Layers, Siren, MapPin, MapPinPlus, RotateCcw, Trash2, X } from 'lucide-react';
import type {
  HazardFeature,
  HazardFeatureCollection,
  HazardProperties,
  LayerFilters,
} from '../types/geowarn';
import {
  getFeatureStyle,
  getHazardLabel,
  HAZARD_COLORS,
  shouldShowFeature,
} from '../utils/hazardStyles';
import { startIncidents } from '../utils/incidentLayer';
import { getIncidentEmoji, type HazardZone } from '../utils/incidents';
import { createCanvasHouse, createHouseIcon, getHouseImage, getHouseSize, setHouseStyle, type HouseLayer } from '../utils/houseIcon';
import { MEASURE_INFO, type Measure } from '../types/plan';
import { fetchFamilyKey } from '../services/api';
import type { MapRoute } from '../types/community';
import type { MapMark } from '../types/records';
import { startWaves } from '../utils/waveLayer';
import type { GlobePhase } from '../utils/globeScene';
import {
  getRiskLevel,
  getScore,
  RISK_COLORS,
  RISK_LABELS,
  RISK_LEVELS,
  type RiskLevel,
  type VisionMode,
  type ZoneRisk,
} from '../utils/riskLevels';

// El globo pesa: se descarga al abrirlo. Si la descarga falla, se avisa sin tumbar la app
const GlobeView = lazy(() =>
  import('./GlobeView').catch(() => ({
    default: ({ open, onClose }: { open: boolean; onClose: () => void }) => open ? (
      <section className="globe-view is-open">
        <p className="globe-error" role="alert">
          No se pudo abrir el globo. <button type="button" className="btn-sm" onClick={onClose}>Volver al mapa</button>
        </p>
      </section>
    ) : <></>,
  }))
);

interface MapPanelProps {
  geoJson: HazardFeatureCollection | null;
  zones: HazardZone[];
  houses: HazardFeatureCollection | null;
  zoneRisks: Record<string, ZoneRisk>;
  vision: VisionMode;
  dark: boolean;
  onDarkChange: (dark: boolean) => void;
  panelOpen: boolean;
  /** El panel a pantalla completa tapa el mapa. */
  covered: boolean;
  globe: boolean;
  onGlobe: (open: boolean) => void;
  onTogglePanel: () => void;
  /** Lleva el mapa a las casas filtradas, o a todas las zonas. */
  fitRequest: { n: number; all: boolean } | null;
  houseScale: number;
  onHouseScale: (scale: number) => void;
  focusHouse: { id: string; n: number } | null;
  /** Solo el equipo añade puntos y ve las claves de las familias. */
  canEdit: boolean;
  /** Las familias no: se confundiría con el botón de emergencia. */
  canSimulate: boolean;
  /** Con esto activo, pulsar el mapa elige un lugar. */
  picking: boolean;
  onPick: (lat: number, lng: number) => void;
  marks: MapMark[];
  routes: MapRoute[];
  /** Zonas con una alerta activa. */
  emergencyZones: string[];
  focusZone: { id: string; n: number } | null;
  /** Sin valor, no se muestra el botón de emergencia. */
  onEmergency?: () => void;
  focusPoint: { lat: number; lng: number; n: number } | null;
  filters: LayerFilters;
  onToggleFilter: (key: keyof LayerFilters) => void;
  selectedIndex: number | null;
  onSelectFeature: (index: number | null) => void;
  onAddPoint: (lng: number, lat: number) => void;
  onUpdateFeature?: (index: number, patch: Partial<HazardProperties>) => void;
  onDeleteFeature?: (index: number) => void;
  onResetSample: () => void;
  focusTrigger: number;
}

const BASEMAPS = {
  esriLight: {
    label: 'Mapa claro',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    maxZoom: 16,
  },
  osm: {
    label: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  esriDark: {
    label: 'Mapa oscuro',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    maxZoom: 16,
  },
  esriSatellite: {
    label: 'Satélite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    maxZoom: 18,
  },
  // Sustituye a OpenTopoMap, cuyo servidor tarda de 1 a 4 s por imagen
  relieve: {
    label: 'Relieve',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, OpenStreetMap contributors',
    maxZoom: 19,
  },
} as const;

type BasemapKey = keyof typeof BASEMAPS;

function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function buildHousePopupHtml(house: HazardFeature, withKey: boolean): string {
  const p = house.properties ?? {};
  const level = getRiskLevel(house);
  const score = getScore(house);
  const bars = [
    ['Amenaza', p.amenaza_score],
    ['Vulnerabilidad física', p.vulnerabilidad_fisica_score],
    ['Vulnerabilidad social', p.vulnerabilidad_social_score],
  ]
    .filter((bar): bar is [string, number] => typeof bar[1] === 'number')
    .map(
      ([label, value]) =>
        `<div class="house-bar"><span>${label}</span><b>${Math.round(value)}</b><i><u style="width:${value}%"></u></i></div>`
    )
    .join('');
  const factors = Array.isArray(p.factores_principales) ? p.factores_principales : [];
  const why = factors.length
    ? `<div class="house-why">Qué sube su riesgo</div><ul>${factors.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>`
    : '';
  const info = MEASURE_INFO[p.medida as Measure];
  const measure = info
    ? `<div class="house-measure"><b>${info.emoji} ${info.label}</b> ${escapeHtml(p.motivo_medida ?? '')}${
        typeof p.indice_despues === 'number' && p.indice_despues !== score
          ? `<br>Con el plan bajaría a ${p.indice_despues.toFixed(1)}/100.`
          : ''
      }</div>`
    : '';
  const isNew =
    p.construccion === 'nueva'
      ? `<div class="house-measure"><b>🏗️ Construcción nueva de 2026</b>${p.sin_visita_tecnica ? ' Aún sin visita técnica.' : ''}</div>`
      : '';
  const people =
    typeof p.num_personas === 'number'
      ? `<div class="house-why">${p.num_personas} personas</div><small>${p.menores_5} menores de 5 · ${p.adultos_mayores} adultos mayores · ${p.personas_discapacidad} con discapacidad</small>`
      : '';
  return `<div class="house-popup">
    <strong>${escapeHtml(p.id_inmueble ?? 'Inmueble')}</strong>
    <small>${escapeHtml(p.barrio ?? '')} · ${escapeHtml(p.id_zona ?? '')} · ${escapeHtml(getHazardLabel(String(p.tipo_amenaza ?? '')))}</small>
    <div class="house-level"><i style="background:${RISK_COLORS[level]}"></i>Prioridad ${RISK_LABELS[level].toLowerCase()}${score !== null ? ` · ${score.toFixed(1)}/100` : ''}</div>
    ${isNew}${measure}${bars}${why}${people}
    ${withKey ? `<button type="button" class="btn-sm" data-family-key="${escapeHtml(p.id_inmueble ?? '')}">🔑 Ver clave de la familia</button>` : ''}
  </div>`;
}

function buildPopupHtml(feature: HazardFeature, index: number, zoneRisk?: ZoneRisk): string {
  const p = feature.properties ?? {};
  const title = p.nombre_zona || p.id_inmueble || `Feature #${index + 1}`;
  const subtitle = getHazardLabel(String(p.tipo_amenaza ?? ''), p.elemento);
  const rows: Array<[string, string]> = [];

  if (p.id_zona) rows.push(['ID Zona', String(p.id_zona)]);
  if (zoneRisk) {
    rows.push(['Riesgo', RISK_LABELS[zoneRisk.level].toUpperCase()]);
    rows.push(['Casas críticas', `${zoneRisk.critical} de ${zoneRisk.total}`]);
  } else if (p.risk_level) rows.push(['Prioridad', String(p.risk_level).toUpperCase()]);
  else if (p.nivel_amenaza) rows.push(['Amenaza', String(p.nivel_amenaza).toUpperCase()]);
  if (p.localidad) rows.push(['Localidad', String(p.localidad)]);
  if (p.barrios || p.barrio) rows.push(['Barrios', String(p.barrios || p.barrio)]);
  if (p.fuente) rows.push(['Fuente', String(p.fuente)]);
  if (p.umbral_lluvia_mm_h !== undefined && p.umbral_lluvia_mm_h !== null) {
    rows.push(['Umbral lluvia', `${p.umbral_lluvia_mm_h} mm/h`]);
  }
  if (p.risk_score !== undefined) rows.push(['Risk Score', `${p.risk_score}/100`]);

  const rowsHtml = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:2px 8px 2px 0;color:var(--muted);font-weight:600;">${k}</td><td style="padding:2px 0;color:var(--text);">${escapeHtml(v)}</td></tr>`
    )
    .join('');

  return `
    <div style="font-family:system-ui,sans-serif;min-width:210px;">
      <div style="font-size:13px;font-weight:700;color:var(--text);margin-bottom:2px;">${escapeHtml(title)}</div>
      <div style="font-size:11px;color:var(--accent);margin-bottom:6px;">${escapeHtml(subtitle)}</div>
      <table style="font-size:11px;border-collapse:collapse;width:100%;">${rowsHtml}</table>
    </div>
  `;
}

export function MapPanel({
  geoJson,
  zones,
  houses,
  zoneRisks,
  vision,
  dark,
  onDarkChange,
  panelOpen,
  covered,
  globe,
  onGlobe,
  onTogglePanel,
  fitRequest,
  houseScale,
  onHouseScale,
  focusHouse,
  canEdit,
  canSimulate,
  picking,
  onPick,
  marks,
  routes,
  emergencyZones,
  focusZone,
  onEmergency,
  focusPoint,
  filters,
  onToggleFilter,
  selectedIndex,
  onSelectFeature,
  onAddPoint,
  onUpdateFeature,
  onDeleteFeature,
  onResetSample,
  focusTrigger,
}: MapPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const geoLayerRef = useRef<L.GeoJSON | null>(null);
  const housesLayerRef = useRef<L.FeatureGroup | null>(null);
  const hasFittedInitialRef = useRef(false);

  const [basemap, setBasemap] = useState<BasemapKey>('esriLight');
  const [addPointMode, setAddPointMode] = useState(false);
  const [showLayersMenu, setShowLayersMenu] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [hiddenLevels, setHiddenLevels] = useState<RiskLevel[]>([]);
  const [globePhase, setGlobePhase] = useState<GlobePhase>('closed');
  const [globeReady, setGlobeReady] = useState(false);
  const mapHidden = covered || globePhase === 'open';

  // El globo se prepara con calma cuando ya cargó el mapa, para que abrirlo sea inmediato
  useEffect(() => {
    if (globeReady || !geoJson) return;
    const timer = window.setTimeout(() => setGlobeReady(true), 1500);
    return () => window.clearTimeout(timer);
  }, [globeReady, geoJson]);

  // Al abrir o cerrar el globo, el mapa se aleja o se acerca
  const handleBlend = useCallback((amount: number) => {
    const el = containerRef.current;
    if (!el) return;
    const moving = amount > 0 && amount < 1;
    el.style.transform = moving ? `scale(${1 - 0.45 * amount})` : '';
    // Bordes difuminados, para que no se note el recuadro
    el.style.maskImage = moving
      ? `radial-gradient(closest-side, #000 ${150 - 220 * amount}%, transparent ${190 - 220 * amount}%)`
      : '';
  }, []);

  const addPointModeRef = useRef(addPointMode);
  addPointModeRef.current = addPointMode;
  const onAddPointRef = useRef(onAddPoint);
  onAddPointRef.current = onAddPoint;

  const canEditRef = useRef(canEdit);
  canEditRef.current = canEdit;
  const pickRef = useRef<typeof onPick | null>(null);
  pickRef.current = picking ? onPick : null;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [10.975, -74.795],
      zoom: 12,
      zoomControl: false,
      // Zonas y casas comparten un lienzo; el margen evita huecos al arrastrar
      renderer: L.canvas({ padding: 0.4 }),
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const updateHouseSize = () =>
      map.getContainer().style.setProperty('--house-size', `${getHouseSize(map.getZoom())}px`);
    map.on('zoomend', updateHouseSize);
    updateHouseSize();

    const tile = L.tileLayer(BASEMAPS.esriLight.url, {
      attribution: BASEMAPS.esriLight.attribution,
      maxZoom: BASEMAPS.esriLight.maxZoom,
    }).addTo(map);

    map.on('click', (event: L.LeafletMouseEvent) => {
      if (addPointModeRef.current) {
        onAddPointRef.current(
          Number(event.latlng.lng.toFixed(6)),
          Number(event.latlng.lat.toFixed(6))
        );
        setAddPointMode(false);
      }
    });

    mapRef.current = map;
    tileLayerRef.current = tile;

    // En captura: antes de que Leaflet abra la ficha de una zona o frene el clic en una ficha
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const keyButton = target.closest<HTMLButtonElement>('[data-family-key]');
      if (keyButton) {
        keyButton.disabled = true;
        void fetchFamilyKey(keyButton.dataset.familyKey ?? '').then((key) => {
          keyButton.disabled = false;
          keyButton.textContent = key ? `🔑 ${key}` : 'No se pudo consultar. Reintentar';
        });
        return;
      }
      if (!pickRef.current || target.closest('.leaflet-control')) return;
      event.stopImmediatePropagation();
      if ((map.dragging as L.Handler & { moved(): boolean }).moved()) return; // fue un arrastre, no una pulsación
      const { lat, lng } = map.mouseEventToLatLng(event);
      pickRef.current(Number(lat.toFixed(6)), Number(lng.toFixed(6)));
    };
    const container = map.getContainer();
    container.addEventListener('click', onClick, true);

    // El mapa ocupa el espacio que deja el panel al plegarse
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      container.removeEventListener('click', onClick, true);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      geoLayerRef.current = null;
    };
  }, []);

  // Switch basemap
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const previous = tileLayerRef.current;
    const cfg = BASEMAPS[basemap];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      // Guarda más imágenes alrededor para que no queden huecos al moverse
      keepBuffer: 4,
    }).addTo(map);
    if (!previous) return;
    // El anterior se quita cuando el nuevo ya se ve, para no dejar huecos
    const removePrevious = () => {
      window.clearTimeout(timer);
      previous.remove();
    };
    const timer = window.setTimeout(removePrevious, 4000);
    tileLayerRef.current.once('load', removePrevious);
    return removePrevious;
  }, [basemap]);

  // Render GeoJSON layer whenever data, filters, or selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (geoLayerRef.current) {
      map.removeLayer(geoLayerRef.current);
      geoLayerRef.current = null;
    }

    if (!geoJson || !geoJson.features.length) return;

    const indexedFeatures = geoJson.features
      .map((feature, index) => ({ feature, index }))
      .filter(({ feature }) => shouldShowFeature(feature, filters));

    const filteredCollection: HazardFeatureCollection = {
      type: 'FeatureCollection',
      features: indexedFeatures.map(({ feature, index }) => ({
        ...feature,
        properties: {
          ...(feature.properties ?? {}),
          __geowarnIndex: index,
        },
      })),
    };

    const layer = L.geoJSON(filteredCollection, {
      style: (feat) => {
        const idx = Number((feat?.properties as { __geowarnIndex?: number })?.__geowarnIndex ?? -1);
        const zoneId = String(feat?.properties?.id_zona ?? '');
        return getFeatureStyle(feat as HazardFeature, idx === selectedIndex, zoneRisks[zoneId]?.level);
      },
      pointToLayer: (feat, latlng) => {
        const idx = Number((feat?.properties as { __geowarnIndex?: number })?.__geowarnIndex ?? -1);
        const isSelected = idx === selectedIndex;
        return L.marker(latlng, {
          icon: createHouseIcon(getRiskLevel(feat as HazardFeature), isSelected),
          zIndexOffset: 50000,
        });
      },
      onEachFeature: (feat, featureLayer) => {
        const idx = Number((feat.properties as { __geowarnIndex?: number })?.__geowarnIndex ?? -1);
        const zoneRisk =
          feat.properties?.elemento === 'zona'
            ? zoneRisks[String(feat.properties?.id_zona ?? '')]
            : undefined;
        featureLayer.bindPopup(buildPopupHtml(feat as HazardFeature, idx, zoneRisk), {
          className: 'geowarn-popup',
          autoPan: true,
          autoPanPaddingTopLeft: [24, 124],
          autoPanPaddingBottomRight: [24, 24],
        });
        featureLayer.on('click', () => {
          if (!addPointModeRef.current && idx >= 0) {
            onSelectFeature(idx);
          }
        });
      },
    }).addTo(map);

    geoLayerRef.current = layer;
    housesLayerRef.current?.bringToFront();

    if (!hasFittedInitialRef.current && layer.getBounds().isValid()) {
      map.fitBounds(layer.getBounds(), { padding: [24, 24] });
      hasFittedInitialRef.current = true;
    }
  }, [geoJson, filters, selectedIndex, onSelectFeature, zoneRisks]);

  const { inundacion, deslizamiento, incendio_forestal: incendioForestal, riskPoints } = filters;

  // Casas coloreadas por nivel de riesgo
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !houses || !riskPoints) return;
    const enabled: Record<string, boolean> = {
      inundacion,
      deslizamiento,
      incendio_forestal: incendioForestal,
    };
    setHouseStyle(houseScale, vision);
    map.getContainer().style.setProperty('--house-size', `${getHouseSize(map.getZoom())}px`);
    const group = L.featureGroup();
    // De menor a mayor prioridad, para que las críticas queden encima
    for (const level of [...RISK_LEVELS].reverse()) {
      if (hiddenLevels.includes(level)) continue;
      for (const house of houses.features) {
        if (house.geometry.type !== 'Point' || getRiskLevel(house) !== level) continue;
        if (!enabled[String(house.properties?.tipo_amenaza)]) continue;
        const [lng, lat] = house.geometry.coordinates;
        createCanvasHouse(house, [lat, lng], level).addTo(group);
      }
    }
    group.bindPopup((layer) => buildHousePopupHtml((layer as HouseLayer).house, canEditRef.current), {
      className: 'geowarn-popup',
      // Deja libre la barra superior del mapa
      autoPanPaddingTopLeft: [24, 124],
    });
    group.bindTooltip((layer) => {
      const { house } = layer as HouseLayer;
      const level = RISK_LABELS[getRiskLevel(house)].toLowerCase();
      return `${escapeHtml(house.properties?.id_inmueble ?? 'Inmueble')} · prioridad ${level}`;
    });
    group.on('mouseover mouseout', (event) => {
      const layer = event.propagatedFrom as HouseLayer;
      layer.hovered = event.type === 'mouseover';
      layer.redraw();
    });
    group.addTo(map);
    housesLayerRef.current = group;
    return () => {
      group.remove();
      housesLayerRef.current = null;
    };
  }, [houses, riskPoints, hiddenLevels, inundacion, deslizamiento, incendioForestal, houseScale]);

  // Al cambiar de modo solo cambian los colores: no se crea nada de nuevo
  useEffect(() => {
    setHouseStyle(houseScale, vision);
    housesLayerRef.current?.eachLayer((layer) => (layer as HouseLayer).redraw());
    geoLayerRef.current?.resetStyle();
    geoLayerRef.current?.eachLayer((layer) => {
      if (!(layer instanceof L.Marker) || !layer.feature) return;
      const isSelected = layer.feature.properties?.__geowarnIndex === selectedIndex;
      layer.setIcon(createHouseIcon(getRiskLevel(layer.feature as HazardFeature), isSelected));
    });
  }, [vision, dark]);

  // Reportes ciudadanos y punto elegido
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !marks.length) return;
    const group = L.layerGroup(
      marks.map(({ lat, lng, label, kind }) =>
        L.marker([lat, lng], {
          title: label,
          zIndexOffset: 70000,
          icon: L.divIcon({ className: `map-mark is-${kind}`, iconSize: [30, 30], html: kind === 'elegido' ? '📍' : kind === 'encuentro' ? '🏁' : '❔' }),
        }).bindPopup(escapeHtml(label), { className: 'geowarn-popup', maxWidth: 240 })
      )
    ).addTo(map);
    return () => {
      group.remove();
    };
  }, [marks]);

  // Caminos ficticios a los puntos de encuentro
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !routes.length) return;
    const group = L.layerGroup(
      routes.flatMap(({ points, label }) => [
        L.polyline(points, { color: '#ffffff', weight: 8, opacity: 0.9, interactive: false }),
        L.polyline(points, { color: '#12803c', weight: 4, dashArray: '9 8' }).bindTooltip(escapeHtml(label), { sticky: true }),
      ])
    ).addTo(map);
    return () => {
      group.remove();
    };
  }, [routes]);

  useEffect(() => {
    const zone = focusZone && zones.find((z) => z.id === focusZone.id);
    if (!zone) return;
    const bounds = L.geoJSON(zone.feature).getBounds();
    routes.find((r) => r.id === zone.id)?.points.forEach((p) => bounds.extend(p));
    mapRef.current?.fitBounds(bounds, { padding: [50, 50], maxZoom: 16, animate: false });
    // Solo al pedirlo: si no, el mapa saltaría con cada actualización
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusZone]);

  useEffect(() => {
    if (focusPoint) mapRef.current?.setView([focusPoint.lat, focusPoint.lng], 16, { animate: false });
  }, [focusPoint]);

  // Ir a una casa desde el buscador o la lista
  useEffect(() => {
    if (focusHouse) setHiddenLevels((prev) => (prev.length ? [] : prev));
  }, [focusHouse]);
  const focusedRef = useRef<typeof focusHouse>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusHouse || hiddenLevels.length || focusedRef.current === focusHouse) return;
    const layer = (housesLayerRef.current?.getLayers() as HouseLayer[] | undefined)?.find(
      (l) => l.house.properties?.id_inmueble === focusHouse.id
    );
    if (!layer) return;
    focusedRef.current = focusHouse;
    map.setView(layer.getLatLng(), 16, { animate: false });
    // La ficha es del grupo: se abre como si se pulsara la casa
    layer.fire('click', { latlng: layer.getLatLng() }, true);
  }, [focusHouse, houses, riskPoints, hiddenLevels, inundacion, deslizamiento, incendioForestal]);

  // Al filtrar, acercarse o alejarse hasta que se vean todas las casas elegidas
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitRequest) return;
    map.closePopup();
    if (fitRequest.all) {
      handleFitBounds(false);
      return;
    }
    setHiddenLevels((prev) => (prev.length ? [] : prev));
    const points = (houses?.features ?? []).flatMap((h) =>
      h.geometry.type === 'Point' ? [L.latLng(h.geometry.coordinates[1], h.geometry.coordinates[0])] : []
    );
    if (points.length) {
      map.fitBounds(L.latLngBounds(points), {
        paddingTopLeft: [40, 130],
        paddingBottomRight: [60, 40],
        maxZoom: 16,
        // Sin animación, para no pisar el movimiento siguiente
        animate: false,
      });
    }
    // Solo al pedirlo: no debe mover el mapa cuando cambian las casas por otra razón
  }, [fitRequest]);

  // Ondas de las casas y zonas críticas
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapHidden) return;
    const enabled: Record<string, boolean> = {
      inundacion,
      deslizamiento,
      incendio_forestal: incendioForestal,
    };
    const criticalHouses: L.LatLng[] = [];
    if (riskPoints && !hiddenLevels.includes('critico')) {
      for (const house of houses?.features ?? []) {
        if (house.geometry.type !== 'Point' || getRiskLevel(house) !== 'critico') continue;
        if (!enabled[String(house.properties?.tipo_amenaza)]) continue;
        criticalHouses.push(L.latLng(house.geometry.coordinates[1], house.geometry.coordinates[0]));
      }
    }
    const criticalZones = zones
      .filter((zone) => zoneRisks[zone.id]?.level === 'critico' && enabled[zone.tipo])
      .map((zone) => L.geoJSON(zone.feature).getBounds());
    return startWaves(map, criticalHouses, criticalZones);
  }, [houses, zones, zoneRisks, riskPoints, hiddenLevels, inundacion, deslizamiento, incendioForestal, mapHidden]);

  // Simulación de emergencia: emojis que suben despacio dentro de cada zona visible
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !simulating || mapHidden) return;
    const enabled: Record<string, boolean> = {
      inundacion,
      deslizamiento,
      incendio_forestal: incendioForestal,
    };
    return startIncidents(map, zones.filter((zone) => enabled[zone.tipo]));
  }, [zones, simulating, inundacion, deslizamiento, incendioForestal, mapHidden]);

  // Una alerta anima solo su zona, aunque su capa esté oculta
  useEffect(() => {
    const map = mapRef.current;
    const active = zones.filter((zone) => emergencyZones.includes(zone.id));
    if (!map || !active.length || simulating || mapHidden) return;
    return startIncidents(map, active);
  }, [zones, emergencyZones, simulating, mapHidden]);

  // Zoom to selected feature when triggered from table
  useEffect(() => {
    if (selectedIndex === null || !geoLayerRef.current || !mapRef.current) return;
    geoLayerRef.current.eachLayer((sublayer) => {
      const featureLayer = sublayer as L.Layer & {
        feature?: { properties?: { __geowarnIndex?: number } };
        getBounds?: () => L.LatLngBounds;
        getLatLng?: () => L.LatLng;
        openPopup?: () => void;
      };
      if (featureLayer.feature?.properties?.__geowarnIndex === selectedIndex) {
        if (featureLayer.getBounds) {
          const bounds = featureLayer.getBounds();
          if (bounds.isValid()) {
            mapRef.current?.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
          }
        } else if (featureLayer.getLatLng) {
          mapRef.current?.setView(featureLayer.getLatLng(), 15);
        }
        featureLayer.openPopup?.();
      }
    });
  }, [focusTrigger, selectedIndex]);

  const handleFitBounds = (animate = true) => {
    if (geoLayerRef.current && mapRef.current) {
      const bounds = geoLayerRef.current.getBounds();
      if (bounds.isValid()) {
        mapRef.current.fitBounds(bounds, { padding: [24, 24], animate });
      }
    }
  };

  const changeBasemap = (next: BasemapKey) => {
    setBasemap(next);
    onDarkChange(next === 'esriDark');
  };

  const selectedFeature =
    selectedIndex !== null && geoJson ? geoJson.features[selectedIndex] ?? null : null;
  const isManualPointSelected = Boolean(selectedFeature?.properties?.es_manual);

  const handlePriorityChange = (nextRiskLevel: string) => {
    if (selectedIndex === null || !onUpdateFeature) return;
    const nivelAmenaza =
      nextRiskLevel === 'critico' || nextRiskLevel === 'alto'
        ? 'alta'
        : nextRiskLevel === 'medio'
          ? 'media'
          : 'baja';
    onUpdateFeature(selectedIndex, {
      risk_level: nextRiskLevel,
      nivel_amenaza: nivelAmenaza,
    });
  };

  return (
    <div className={`map-pane globe-${globePhase}`}>
      <div
        ref={containerRef}
        className={`leaflet-canvas ${addPointMode || picking ? 'cursor-crosshair' : ''}`}
      />

      <div className="location-card">
        <span className="location-icon"><MapPin size={17} /></span>
        <div>
          <strong>Territorio Previene</strong>
          <small>Vista general · {zones.length} zonas</small>
        </div>
      </div>

      {/* Top-right floating map toolbar */}
      <div className="map-toolbar">
        <select
          aria-label="Mapa base"
          title="Cambiar el tipo de mapa"
          className="map-select"
          value={basemap}
          onChange={(e) => changeBasemap(e.target.value as BasemapKey)}
        >
          {Object.entries(BASEMAPS).map(([key, cfg]) => (
            <option key={key} value={key}>
              {cfg.label}
            </option>
          ))}
        </select>
        {canEdit && (
          <button
            type="button"
            className={`btn-icon ${addPointMode ? 'btn-active' : ''}`}
            onClick={() => setAddPointMode((v) => !v)}
            title="Pulsa en el mapa para añadir un punto"
          >
            <MapPinPlus size={15} />
            <span>{addPointMode ? 'Pulsa el mapa…' : 'Añadir punto'}</span>
          </button>
        )}
        <button type="button" className="btn-icon" onClick={() => onGlobe(true)} title="Ver la Tierra en 3D">
          <Globe size={15} />
          <span>Globo 3D</span>
        </button>
        <button type="button" className="btn-icon" onClick={() => handleFitBounds()} title="Ver todas las zonas">
          <Crosshair size={15} />
          <span>Ver todo</span>
        </button>
        <button type="button" className="btn-icon" onClick={onResetSample} title="Recargar las zonas">
          <RotateCcw size={15} />
        </button>
        <button
          type="button"
          className={`btn-icon ${showLayersMenu ? 'btn-active' : ''}`}
          onClick={() => setShowLayersMenu((v) => !v)}
          title="Mostrar u ocultar capas"
        >
          <Layers size={15} />
          <span>Capas</span>
        </button>
      </div>

      {(globe || globeReady) && (
        <Suspense fallback={globe && <section className="globe-view is-open"><p className="globe-error" role="status">Cargando el globo…</p></section>}>
          <GlobeView
            open={globe}
            vision={vision}
            dark={dark}
            onToggleDark={() => changeBasemap(dark ? 'esriLight' : 'esriDark')}
            onClose={() => onGlobe(false)}
            onPhase={setGlobePhase}
            onBlend={handleBlend}
          />
        </Suspense>
      )}

      <button
        type="button"
        className="panel-toggle"
        aria-expanded={panelOpen}
        aria-label={panelOpen ? 'Ocultar el panel' : 'Mostrar el panel'}
        title={panelOpen ? 'Ocultar el panel' : 'Mostrar el panel'}
        onClick={onTogglePanel}
      >
        <ChevronRight size={18} />
      </button>

      {/* Bottom-left toggleable hazard layers & legend */}
      {showLayersMenu && (
        <div className="layers-card">
          <div className="layers-header">Capas del mapa</div>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.inundacion}
              onChange={() => onToggleFilter('inundacion')}
            />
            <span aria-hidden="true">{getIncidentEmoji('inundacion')}</span>
            <span>Inundación</span>
          </label>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.deslizamiento}
              onChange={() => onToggleFilter('deslizamiento')}
            />
            <span aria-hidden="true">{getIncidentEmoji('deslizamiento')}</span>
            <span>Deslizamiento</span>
          </label>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.incendio_forestal}
              onChange={() => onToggleFilter('incendio_forestal')}
            />
            <span aria-hidden="true">{getIncidentEmoji('incendio_forestal')}</span>
            <span>Incendio forestal</span>
          </label>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.cauces}
              onChange={() => onToggleFilter('cauces')}
            />
            <span className="swatch swatch-line" style={{ background: HAZARD_COLORS.cauce.stroke }} />
            <span>Cauces</span>
          </label>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.riskPoints}
              onChange={() => onToggleFilter('riskPoints')}
            />
            <span>Inmuebles</span>
          </label>

          <div className="layers-divider" />
          {RISK_LEVELS.map((level) => (
            <label key={level} className="layer-toggle">
              <input
                type="checkbox"
                checked={!hiddenLevels.includes(level)}
                onChange={() =>
                  setHiddenLevels((prev) =>
                    prev.includes(level) ? prev.filter((l) => l !== level) : [...prev, level]
                  )
                }
              />
              {vision === 'normal' ? (
                <span className="swatch swatch-dot" style={{ background: RISK_COLORS[level] }} />
              ) : (
                <img src={getHouseImage(level, vision, dark)} alt="" width={20} height={20} />
              )}
              <span>{RISK_LABELS[level]}</span>
            </label>
          ))}
          {houses && (
            <label className="form-field">
              <span>Tamaño de las casas</span>
              <select value={houseScale} onChange={(e) => onHouseScale(Number(e.target.value))}>
                <option value={1}>Normal</option>
                <option value={1.4}>Grande</option>
                <option value={1.9}>Muy grande</option>
              </select>
            </label>
          )}
        </div>
      )}

      {onEmergency && (
        <button type="button" className="simulate-btn is-on" onClick={onEmergency}>
          <Siren size={16} />
          <span>Emergencia</span>
        </button>
      )}
      {!simulating && emergencyZones.length > 0 && (
        <div className="simulate-banner" role="status">Alerta activa · Sin confirmar · Demostración</div>
      )}
      {canSimulate && <button
        type="button"
        className={`simulate-btn ${simulating ? 'is-on' : ''}`}
        aria-pressed={simulating}
        onClick={() => setSimulating((v) => !v)}
      >
        <Siren size={16} />
        <span>{simulating ? 'Detener simulación' : 'Simular emergencia'}</span>
      </button>}
      {simulating && (
        <div className="simulate-banner" role="status">
          Simulación · No es una emergencia real
        </div>
      )}

      {/* Bottom-right floating editor for manually added points */}
      {isManualPointSelected && selectedFeature && selectedIndex !== null && onUpdateFeature && (
        <div className="point-editor-card">
          <div className="point-editor-header">
            <span>Editar punto anotado</span>
            <button
              type="button"
              className="btn-xs"
              onClick={() => onSelectFeature(null)}
              title="Cerrar editor"
            >
              <X size={12} />
            </button>
          </div>

          <div className="point-editor-detected">
            Zona: <strong>{String(selectedFeature.properties?.id_zona ?? 'SIN-ZONA')}</strong>
          </div>

          <label className="form-field">
            <span>Nombre / Etiqueta</span>
            <input
              type="text"
              value={String(selectedFeature.properties?.nombre_zona ?? '')}
              onChange={(e) =>
                onUpdateFeature(selectedIndex, { nombre_zona: e.target.value })
              }
            />
          </label>

          <div className="form-row-2">
            <label className="form-field">
              <span>Tipo de amenaza</span>
              <select
                value={String(selectedFeature.properties?.tipo_amenaza ?? 'otro')}
                onChange={(e) =>
                  onUpdateFeature(selectedIndex, { tipo_amenaza: e.target.value })
                }
              >
                <option value="inundacion">Inundación</option>
                <option value="deslizamiento">Deslizamiento</option>
                <option value="incendio_forestal">Incendio forestal</option>
                <option value="otro">Sin amenaza / Otro</option>
              </select>
            </label>

            <label className="form-field">
              <span>Prioridad</span>
              <select
                value={String(selectedFeature.properties?.risk_level ?? 'bajo')}
                onChange={(e) => handlePriorityChange(e.target.value)}
              >
                <option value="critico">Crítico</option>
                <option value="alto">Alto</option>
                <option value="medio">Medio</option>
                <option value="bajo">Bajo</option>
              </select>
            </label>
          </div>

          <div className="point-editor-actions">
            {onDeleteFeature && (
              <button
                type="button"
                className="btn-xs btn-danger"
                onClick={() => onDeleteFeature(selectedIndex)}
              >
                <Trash2 size={12} />
                <span>Eliminar</span>
              </button>
            )}
            <button
              type="button"
              className="btn-xs btn-primary"
              onClick={() => onSelectFeature(null)}
            >
              Listo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
