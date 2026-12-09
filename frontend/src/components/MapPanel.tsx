import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Layers, MapPinPlus, RotateCcw, Trash2, X } from 'lucide-react';
import type {
  HazardFeature,
  HazardFeatureCollection,
  HazardProperties,
  LayerFilters,
} from '../types/geowarn';
import {
  getFeatureStyle,
  getHazardLabel,
  getPointColor,
  HAZARD_COLORS,
  shouldShowFeature,
} from '../utils/hazardStyles';

interface MapPanelProps {
  geoJson: HazardFeatureCollection | null;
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
  osm: {
    label: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  esriDark: {
    label: 'Esri Dark Gray',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    maxZoom: 16,
  },
  esriSatellite: {
    label: 'Esri World Imagery',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    maxZoom: 18,
  },
  openTopo: {
    label: 'OpenTopoMap',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors, SRTM | &copy; OpenTopoMap (CC-BY-SA)',
    maxZoom: 17,
  },
} as const;

type BasemapKey = keyof typeof BASEMAPS;

function buildPopupHtml(feature: HazardFeature, index: number): string {
  const p = feature.properties ?? {};
  const title = p.nombre_zona || p.id_inmueble || `Feature #${index + 1}`;
  const subtitle = getHazardLabel(String(p.tipo_amenaza ?? ''), p.elemento);
  const rows: Array<[string, string]> = [];

  if (p.id_zona) rows.push(['ID Zona', String(p.id_zona)]);
  if (p.risk_level) rows.push(['Prioridad', String(p.risk_level).toUpperCase()]);
  else if (p.nivel_amenaza) rows.push(['Amenaza', String(p.nivel_amenaza).toUpperCase()]);
  if (p.localidad) rows.push(['Localidad', String(p.localidad)]);
  if (p.barrios || p.barrio) rows.push(['Barrios', String(p.barrios || p.barrio)]);
  if (p.fuente) rows.push(['Fuente', String(p.fuente)]);
  if (p.umbral_lluvia_mm_h !== undefined && p.umbral_lluvia_mm_h !== null) {
    rows.push(['Umbral lluvia', `${p.umbral_lluvia_mm_h} mm/h`]);
  }
  if (p.risk_score !== undefined) rows.push(['Risk Score', `${p.risk_score}/100`]);
  if (p.grupo_sisben) rows.push(['SISBEN', String(p.grupo_sisben)]);
  if (p.num_personas !== undefined) rows.push(['Personas', String(p.num_personas)]);

  const rowsHtml = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:2px 8px 2px 0;color:#94a3b8;font-weight:600;">${k}</td><td style="padding:2px 0;color:#f8fafc;">${v}</td></tr>`
    )
    .join('');

  return `
    <div style="font-family:system-ui,sans-serif;min-width:210px;">
      <div style="font-size:13px;font-weight:700;color:#f8fafc;margin-bottom:2px;">${title}</div>
      <div style="font-size:11px;color:#38bdf8;margin-bottom:6px;">${subtitle}</div>
      <table style="font-size:11px;border-collapse:collapse;width:100%;">${rowsHtml}</table>
    </div>
  `;
}

export function MapPanel({
  geoJson,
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
  const hasFittedInitialRef = useRef(false);

  const [basemap, setBasemap] = useState<BasemapKey>('osm');
  const [addPointMode, setAddPointMode] = useState(false);
  const [showLayersMenu, setShowLayersMenu] = useState(true);

  const addPointModeRef = useRef(addPointMode);
  addPointModeRef.current = addPointMode;
  const onAddPointRef = useRef(onAddPoint);
  onAddPointRef.current = onAddPoint;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [10.975, -74.795],
      zoom: 12,
      zoomControl: true,
    });

    const tile = L.tileLayer(BASEMAPS.osm.url, {
      attribution: BASEMAPS.osm.attribution,
      maxZoom: BASEMAPS.osm.maxZoom,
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

    return () => {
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
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = BASEMAPS[basemap];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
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
        return getFeatureStyle(feat as HazardFeature, idx === selectedIndex);
      },
      pointToLayer: (feat, latlng) => {
        const idx = Number((feat?.properties as { __geowarnIndex?: number })?.__geowarnIndex ?? -1);
        const isSelected = idx === selectedIndex;
        const fill = getPointColor(feat as HazardFeature);
        return L.circleMarker(latlng, {
          radius: isSelected ? 9 : 7,
          color: isSelected ? '#ffffff' : '#0f172a',
          weight: isSelected ? 2.5 : 1.5,
          fillColor: fill,
          fillOpacity: 0.9,
        });
      },
      onEachFeature: (feat, featureLayer) => {
        const idx = Number((feat.properties as { __geowarnIndex?: number })?.__geowarnIndex ?? -1);
        featureLayer.bindPopup(buildPopupHtml(feat as HazardFeature, idx), {
          className: 'geowarn-popup',
          autoPan: true,
          autoPanPadding: [24, 24],
        });
        featureLayer.on('click', () => {
          if (!addPointModeRef.current && idx >= 0) {
            onSelectFeature(idx);
          }
        });
      },
    }).addTo(map);

    geoLayerRef.current = layer;

    if (!hasFittedInitialRef.current && layer.getBounds().isValid()) {
      map.fitBounds(layer.getBounds(), { padding: [24, 24] });
      hasFittedInitialRef.current = true;
    }
  }, [geoJson, filters, selectedIndex, onSelectFeature]);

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

  const handleFitBounds = () => {
    if (geoLayerRef.current && mapRef.current) {
      const bounds = geoLayerRef.current.getBounds();
      if (bounds.isValid()) {
        mapRef.current.fitBounds(bounds, { padding: [24, 24] });
      }
    }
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
    <div className="map-pane">
      <div
        ref={containerRef}
        className={`leaflet-canvas ${addPointMode ? 'cursor-crosshair' : ''}`}
      />

      {/* Top-right floating map toolbar */}
      <div className="map-toolbar">
        <select
          aria-label="Basemap"
          className="map-select"
          value={basemap}
          onChange={(e) => setBasemap(e.target.value as BasemapKey)}
        >
          {Object.entries(BASEMAPS).map(([key, cfg]) => (
            <option key={key} value={key}>
              {cfg.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={`btn-icon ${addPointMode ? 'btn-active' : ''}`}
          onClick={() => setAddPointMode((v) => !v)}
          title="Click map to insert a new GeoJSON Point feature"
        >
          <MapPinPlus size={15} />
          <span>{addPointMode ? 'Click Map…' : 'Add Point'}</span>
        </button>
        <button type="button" className="btn-icon" onClick={handleFitBounds} title="Fit to GeoJSON bounds">
          <Crosshair size={15} />
          <span>Fit</span>
        </button>
        <button type="button" className="btn-icon" onClick={onResetSample} title="Reload sample zonas_amenaza.geojson">
          <RotateCcw size={15} />
        </button>
        <button
          type="button"
          className={`btn-icon ${showLayersMenu ? 'btn-active' : ''}`}
          onClick={() => setShowLayersMenu((v) => !v)}
          title="Toggle hazard layers panel"
        >
          <Layers size={15} />
        </button>
      </div>

      {/* Bottom-left toggleable hazard layers & legend */}
      {showLayersMenu && (
        <div className="layers-card">
          <div className="layers-header">Hazard Layers &amp; Legend</div>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.inundacion}
              onChange={() => onToggleFilter('inundacion')}
            />
            <span className="swatch" style={{ background: HAZARD_COLORS.inundacion.fillAlta }} />
            <span>Inundación (Flood)</span>
          </label>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.deslizamiento}
              onChange={() => onToggleFilter('deslizamiento')}
            />
            <span className="swatch" style={{ background: HAZARD_COLORS.deslizamiento.fillAlta }} />
            <span>Deslizamiento (Landslide)</span>
          </label>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.incendio_forestal}
              onChange={() => onToggleFilter('incendio_forestal')}
            />
            <span className="swatch" style={{ background: HAZARD_COLORS.incendio_forestal.fillAlta }} />
            <span>Incendio forestal (Wildfire)</span>
          </label>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.cauces}
              onChange={() => onToggleFilter('cauces')}
            />
            <span className="swatch swatch-line" style={{ background: HAZARD_COLORS.cauce.stroke }} />
            <span>Cauces (Waterways)</span>
          </label>
          <label className="layer-toggle">
            <input
              type="checkbox"
              checked={filters.riskPoints}
              onChange={() => onToggleFilter('riskPoints')}
            />
            <span className="swatch swatch-dot" style={{ background: HAZARD_COLORS.punto.high }} />
            <span>Risk Points / Markers</span>
          </label>

          <div className="layers-divider" />
          <div className="severity-row">
            <label className="layer-toggle compact">
              <input
                type="checkbox"
                checked={filters.alta}
                onChange={() => onToggleFilter('alta')}
              />
              <span>Alta</span>
            </label>
            <label className="layer-toggle compact">
              <input
                type="checkbox"
                checked={filters.media}
                onChange={() => onToggleFilter('media')}
              />
              <span>Media</span>
            </label>
          </div>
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
