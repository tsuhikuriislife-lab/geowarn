import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BrainCircuit,
  CloudRain,
  Layers,
  MapPinned,
  RefreshCw,
  Send,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type {
  AiCraftAlertResponse,
  AiRiskBriefResponse,
  AutoDispatchSummary,
  DataQualityReport,
  HazardFeatureCollection,
  NotificationRecord,
  RainfallWarning,
  RiskSummary,
  ServiceHealth,
} from '../types/geowarn';
import {
  checkAllServicesHealth,
  fetchDataQuality,
  fetchRainfallWarning,
  fetchRiskPointsGeoJson,
  fetchRiskSummary,
  requestAiCraftAlert,
  requestAiRiskBrief,
  sendNotification,
  triggerAutoDispatch,
} from '../services/api';
import { getHazardLabel, HAZARD_COLORS } from '../utils/hazardStyles';

interface AuditRiskPanelProps {
  geoJson: HazardFeatureCollection | null;
  onMergeRiskPoints: (points: HazardFeatureCollection) => void;
}

function pct(part: number, total: number): string {
  if (!total) return '0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

function getHazardColor(tipo: string): string {
  if (tipo === 'inundacion') return HAZARD_COLORS.inundacion.fillAlta;
  if (tipo === 'deslizamiento') return HAZARD_COLORS.deslizamiento.fillAlta;
  if (tipo === 'incendio_forestal') return HAZARD_COLORS.incendio_forestal.fillAlta;
  return '#64748b';
}

export function AuditRiskPanel({ geoJson, onMergeRiskPoints }: AuditRiskPanelProps) {
  const [health, setHealth] = useState<ServiceHealth[]>([]);
  const [quality, setQuality] = useState<DataQualityReport | null>(null);
  const [riskSummary, setRiskSummary] = useState<RiskSummary | null>(null);
  const [rainfall, setRainfall] = useState<RainfallWarning | null>(null);
  const [loading, setLoading] = useState(false);

  // AI & Notifications interactive state
  const [selectedZoneId, setSelectedZoneId] = useState('ZI-01');
  const [audience, setAudience] = useState('adultos mayores y familias con menores de 5 años');
  const [channel, setChannel] = useState<'whatsapp' | 'sms' | 'email'>('whatsapp');
  const [recipient, setRecipient] = useState('+573001112233');
  const [aiBrief, setAiBrief] = useState<AiRiskBriefResponse | null>(null);
  const [craftedAlert, setCraftedAlert] = useState<AiCraftAlertResponse | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [dispatchLog, setDispatchLog] = useState<NotificationRecord[]>([]);
  const [autoDispatchBusy, setAutoDispatchBusy] = useState(false);
  const [autoDispatchResult, setAutoDispatchResult] = useState<AutoDispatchSummary | null>(null);
  const [autoDispatchError, setAutoDispatchError] = useState<string | null>(null);
  const [pointsLoadedSource, setPointsLoadedSource] = useState<string | null>(null);

  const uniqueZones = Array.from(
    new Map(
      (geoJson?.features ?? [])
        .filter((f) => f.properties?.id_zona)
        .map((f) => [
          String(f.properties?.id_zona),
          {
            id_zona: String(f.properties?.id_zona),
            nombre_zona: String(f.properties?.nombre_zona ?? f.properties?.id_zona),
            tipo_amenaza: String(f.properties?.tipo_amenaza ?? 'inundacion'),
            nivel_amenaza: String(f.properties?.nivel_amenaza ?? 'alta'),
          },
        ])
    ).values()
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [h, q, r, rain] = await Promise.all([
        checkAllServicesHealth(),
        fetchDataQuality(),
        fetchRiskSummary(),
        fetchRainfallWarning(),
      ]);
      setHealth(h);
      setQuality(q);
      setRiskSummary(r);
      setRainfall(rain);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLoadRiskPoints = async () => {
    const result = await fetchRiskPointsGeoJson();
    onMergeRiskPoints(result.data);
    setPointsLoadedSource(
      `${result.data.features.length} inmuebles (${result.source === 'live' ? 'API en vivo' : 'vista previa'})`
    );
  };

  const handleGenerateBrief = async () => {
    const zone = uniqueZones.find((z) => z.id_zona === selectedZoneId) ?? {
      id_zona: selectedZoneId,
      nombre_zona: 'Inundación San Isidro - La Esperanza',
      tipo_amenaza: 'inundacion',
      nivel_amenaza: 'alta',
    };
    setAiBusy(true);
    try {
      const [brief, alert] = await Promise.all([
        requestAiRiskBrief(zone),
        requestAiCraftAlert({
          id_zona: zone.id_zona,
          nombre_zona: zone.nombre_zona,
          tipo_amenaza: zone.tipo_amenaza,
          audience,
          channel,
        }),
      ]);
      setAiBrief(brief);
      setCraftedAlert(alert);
    } finally {
      setAiBusy(false);
    }
  };

  const handleSendAlert = async () => {
    const message =
      craftedAlert?.message ||
      `[GeoWarn] Alerta preventiva en zona ${selectedZoneId}. Siga las recomendaciones de Gestión del Riesgo.`;
    const res = await sendNotification({
      channel,
      recipient,
      severity: 'alta',
      message,
      subject: `GeoWarn Alerta Preventiva · ${selectedZoneId}`,
      metadata: { id_zona: selectedZoneId },
    });
    setDispatchLog((prev) => [res.record, ...prev].slice(0, 6));
  };

  const handleAutoDispatch = async (mode: 'zone' | 'rainfall') => {
    setAutoDispatchBusy(true);
    setAutoDispatchError(null);
    try {
      const zone = uniqueZones.find((z) => z.id_zona === selectedZoneId);
      const summary = await triggerAutoDispatch({
        ...(mode === 'zone' ? { zone_id: selectedZoneId } : {}),
        severity: 'alta',
        hazard_type: zone?.tipo_amenaza,
        message: craftedAlert?.message,
        limit: 25,
      });
      setAutoDispatchResult(summary);
    } catch {
      setAutoDispatchResult(null);
      setAutoDispatchError(
        'No se pudo ejecutar el despacho automático a hogares mock. Verifica que Notifications y Mailpit estén activos.'
      );
    } finally {
      setAutoDispatchBusy(false);
    }
  };

  const totalProps = riskSummary?.total_properties ?? 0;
  const dist = riskSummary?.risk_distribution;

  return (
    <div className="audit-pane">
      {/* 1. Métricas de Prioridades de Inmuebles */}
      {riskSummary && dist && (
        <section className="audit-card">
          <div className="card-header">
            <div className="card-title">
              <AlertTriangle size={15} />
              <span>Prioridades de Inmuebles</span>
            </div>
            <div className="header-actions">
              <button type="button" className="btn-xs btn-primary" onClick={handleLoadRiskPoints}>
                <MapPinned size={12} />
                <span>Ver en mapa</span>
              </button>
              <button type="button" className="btn-xs" onClick={loadAll} disabled={loading}>
                <RefreshCw size={12} className={loading ? 'spin' : ''} />
              </button>
            </div>
          </div>

          <div className="kpi-summary-strip">
            <div className="kpi-pill">
              <span className="kpi-pill-val">{riskSummary.total_properties.toLocaleString()}</span>
              <span className="kpi-pill-lbl">Inmuebles</span>
            </div>
            <div className="kpi-pill">
              <span className="kpi-pill-val">{riskSummary.total_households.toLocaleString()}</span>
              <span className="kpi-pill-lbl">Hogares</span>
            </div>
            <div className="kpi-pill">
              <span className="kpi-pill-val">{riskSummary.total_people.toLocaleString()}</span>
              <span className="kpi-pill-lbl">Personas</span>
            </div>
            <div className="kpi-pill">
              <span className="kpi-pill-val">{riskSummary.average_risk_score.toFixed(1)}</span>
              <span className="kpi-pill-lbl">Índice prom.</span>
            </div>
          </div>

          {pointsLoadedSource && (
            <div className="inline-notice">Cargados {pointsLoadedSource} en el mapa.</div>
          )}

          {/* 4 niveles de prioridad */}
          <div className="priority-grid">
            <div className="priority-card tier-critico">
              <div className="priority-top">
                <span className="priority-label">Crítico</span>
                <span className="priority-pct">{pct(dist.critico, totalProps)}</span>
              </div>
              <div className="priority-val">{dist.critico}</div>
              <div className="priority-range">Puntaje ≥ 75</div>
            </div>

            <div className="priority-card tier-alto">
              <div className="priority-top">
                <span className="priority-label">Alto</span>
                <span className="priority-pct">{pct(dist.alto, totalProps)}</span>
              </div>
              <div className="priority-val">{dist.alto}</div>
              <div className="priority-range">Puntaje 55 – 74.9</div>
            </div>

            <div className="priority-card tier-medio">
              <div className="priority-top">
                <span className="priority-label">Medio</span>
                <span className="priority-pct">{pct(dist.medio, totalProps)}</span>
              </div>
              <div className="priority-val">{dist.medio}</div>
              <div className="priority-range">Puntaje 35 – 54.9</div>
            </div>

            <div className="priority-card tier-bajo">
              <div className="priority-top">
                <span className="priority-label">Bajo</span>
                <span className="priority-pct">{pct(dist.bajo, totalProps)}</span>
              </div>
              <div className="priority-val">{dist.bajo}</div>
              <div className="priority-range">Puntaje &lt; 35</div>
            </div>
          </div>

          {/* Barra apilada de distribución */}
          <div className="stacked-bar" aria-label="Distribución de prioridades de inmuebles">
            <div
              className="bar-seg seg-critico"
              style={{ width: pct(dist.critico, totalProps) }}
              title={`Crítico: ${dist.critico}`}
            />
            <div
              className="bar-seg seg-alto"
              style={{ width: pct(dist.alto, totalProps) }}
              title={`Alto: ${dist.alto}`}
            />
            <div
              className="bar-seg seg-medio"
              style={{ width: pct(dist.medio, totalProps) }}
              title={`Medio: ${dist.medio}`}
            />
            <div
              className="bar-seg seg-bajo"
              style={{ width: pct(dist.bajo, totalProps) }}
              title={`Bajo: ${dist.bajo}`}
            />
          </div>
        </section>
      )}

      {/* 2. Cantidad de Inmuebles por Tipo de Riesgo */}
      {riskSummary && riskSummary.by_hazard_type.length > 0 && (
        <section className="audit-card">
          <div className="card-header">
            <div className="card-title">
              <Layers size={15} />
              <span>Inmuebles por Tipo de Riesgo</span>
            </div>
            <span className={`source-tag tag-${riskSummary.source}`}>
              {riskSummary.source === 'live' ? 'Live :8001' : 'Sample Preview'}
            </span>
          </div>

          <div className="hazard-breakdown-list">
            {riskSummary.by_hazard_type.map((item) => {
              const color = getHazardColor(item.tipo_amenaza);
              const hd = item.distribucion_riesgo;
              return (
                <div key={item.tipo_amenaza} className="hazard-breakdown-item">
                  <div className="hazard-breakdown-head">
                    <div className="hazard-breakdown-title">
                      <span className="hazard-dot" style={{ backgroundColor: color }} />
                      <span>{getHazardLabel(item.tipo_amenaza)}</span>
                    </div>
                    <div className="hazard-breakdown-count">
                      <strong>{item.inmuebles}</strong> inmuebles{' '}
                      <span className="muted">({pct(item.inmuebles, totalProps)})</span>
                    </div>
                  </div>

                  <div className="hazard-breakdown-sub">
                    <span>{item.zonas} zonas</span>
                    <span>·</span>
                    <span>{item.personas.toLocaleString()} personas expuestas</span>
                  </div>

                  <div className="stacked-bar stacked-bar-sm">
                    <div
                      className="bar-seg seg-critico"
                      style={{ width: pct(hd.critico, item.inmuebles) }}
                      title={`Crítico: ${hd.critico}`}
                    />
                    <div
                      className="bar-seg seg-alto"
                      style={{ width: pct(hd.alto, item.inmuebles) }}
                      title={`Alto: ${hd.alto}`}
                    />
                    <div
                      className="bar-seg seg-medio"
                      style={{ width: pct(hd.medio, item.inmuebles) }}
                      title={`Medio: ${hd.medio}`}
                    />
                    <div
                      className="bar-seg seg-bajo"
                      style={{ width: pct(hd.bajo, item.inmuebles) }}
                      title={`Bajo: ${hd.bajo}`}
                    />
                  </div>

                  <div className="tier-mini-pills">
                    <span className="mini-pill pill-critico">Crítico: {hd.critico}</span>
                    <span className="mini-pill pill-alto">Alto: {hd.alto}</span>
                    <span className="mini-pill pill-medio">Medio: {hd.medio}</span>
                    <span className="mini-pill pill-bajo">Bajo: {hd.bajo}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Población Vulnerable */}
      {riskSummary && (
        <section className="audit-card">
          <div className="card-header">
            <div className="card-title">
              <Users size={15} />
              <span>Población Vulnerable y Exposición</span>
            </div>
          </div>
          <div className="stat-grid">
            <div className="stat-box">
              <div className="stat-val">{riskSummary.vulnerable_populations.sisben_a_households}</div>
              <div className="stat-lbl">Hogares SISBEN A</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">{riskSummary.vulnerable_populations.informal_properties}</div>
              <div className="stat-lbl">Ocupación Informal</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">{riskSummary.vulnerable_populations.menores_5}</div>
              <div className="stat-lbl">Menores &lt; 5 años</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">{riskSummary.vulnerable_populations.adultos_mayores}</div>
              <div className="stat-lbl">Adultos Mayores</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">
                {riskSummary.vulnerable_populations.personas_discapacidad}
              </div>
              <div className="stat-lbl">Discapacidad</div>
            </div>
            <div className="stat-box danger">
              <div className="stat-val">{riskSummary.high_risk_properties}</div>
              <div className="stat-lbl">Crítico + Alto</div>
            </div>
          </div>
        </section>
      )}

      {/* 4. Estaciones de Lluvia (Alerta Temprana) */}
      {rainfall && (
        <section className="audit-card">
          <div className="card-header">
            <div className="card-title">
              <CloudRain size={15} />
              <span>Estaciones de Lluvia (Alerta Temprana)</span>
            </div>
            <span className={`source-tag tag-${rainfall.source}`}>
              {rainfall.source === 'live' ? 'Live :8001' : 'Sample Preview'}
            </span>
          </div>
          <div className="rainfall-list">
            {rainfall.stations.map((st) => (
              <div key={st.id_estacion} className="rainfall-row">
                <div>
                  <div className="rainfall-name">
                    {st.id_estacion} · {st.nombre}
                  </div>
                  <div className="cell-sub">Zonas: {st.zonas_cubiertas}</div>
                </div>
                <div className="rainfall-right">
                  <span className="mono">
                    {st.max_lluvia_mm_h} / {st.umbral_alerta_mm_h} mm/h
                  </span>
                  <span className={`badge badge-${st.estado}`}>{st.estado}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Auditoría de Calidad de Datos */}
      {quality && (
        <section className="audit-card">
          <div className="card-header">
            <div className="card-title">
              <ShieldAlert size={15} />
              <span>Auditoría de Calidad de Datos (PySpark ETL)</span>
            </div>
            <span className={`source-tag tag-${quality.source}`}>
              {quality.source === 'live' ? 'Live :8001' : 'Sample Preview'}
            </span>
          </div>
          <div className="stat-grid">
            <div className="stat-box">
              <div className="stat-val">{quality.total_properties_cleaned}</div>
              <div className="stat-lbl">Limpios (de {quality.total_properties_raw})</div>
            </div>
            <div className="stat-box warn">
              <div className="stat-val">{quality.anomalies.duplicate_rows}</div>
              <div className="stat-lbl">Duplicados</div>
            </div>
            <div className="stat-box warn">
              <div className="stat-val">{quality.anomalies.inverted_coordinates}</div>
              <div className="stat-lbl">Lat/Lon Invertidas</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">{quality.anomalies.uppercase_barrios}</div>
              <div className="stat-lbl">Barrios MAYÚSC.</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">
                {quality.anomalies.missing_estado_estructural} /{' '}
                {quality.anomalies.missing_material_predominante}
              </div>
              <div className="stat-lbl">Sin Estado / Material</div>
            </div>
            <div className="stat-box danger">
              <div className="stat-val">{quality.anomalies.new_builds_2026}</div>
              <div className="stat-lbl">Obras 2026 sin visita</div>
            </div>
          </div>
        </section>
      )}

      {/* 6. IA QVAC Psy + Despacho de Alertas */}
      <section className="audit-card">
        <div className="card-header">
          <div className="card-title">
            <BrainCircuit size={15} />
            <span>Alertas IA (QVAC Psy) y Despacho Multicanal</span>
          </div>
          <span className="source-tag tag-fallback">AI :8002 + Notify :8003</span>
        </div>

        <div className="form-grid">
          <label className="form-field">
            <span>Zona de amenaza objetivo</span>
            <select
              value={selectedZoneId}
              onChange={(e) => setSelectedZoneId(e.target.value)}
            >
              {uniqueZones.length > 0 ? (
                uniqueZones.map((z) => (
                  <option key={z.id_zona} value={z.id_zona}>
                    {z.id_zona} · {z.nombre_zona}
                  </option>
                ))
              ) : (
                <option value="ZI-01">ZI-01 · Inundación San Isidro - La Esperanza</option>
              )}
            </select>
          </label>

          <label className="form-field">
            <span>Perfil de audiencia vulnerable</span>
            <input
              type="text"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            />
          </label>

          <div className="form-row-2">
            <label className="form-field">
              <span>Canal</span>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as 'whatsapp' | 'sms' | 'email')}
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </select>
            </label>
            <label className="form-field">
              <span>Destinatario (Dry-Run)</span>
              <input
                type="text"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="button-row">
          <button
            type="button"
            className="btn-sm btn-primary"
            onClick={handleGenerateBrief}
            disabled={aiBusy}
          >
            <BrainCircuit size={13} />
            <span>{aiBusy ? 'Generando…' : 'Generar Alerta QVAC Psy'}</span>
          </button>
          <button type="button" className="btn-sm" onClick={handleSendAlert}>
            <Send size={13} />
            <span>Despachar Alerta</span>
          </button>
        </div>

        <div className="button-row">
          <button
            type="button"
            className="btn-sm"
            onClick={() => handleAutoDispatch('zone')}
            disabled={autoDispatchBusy}
          >
            <Bell size={13} />
            <span>
              {autoDispatchBusy ? 'Enviando lote…' : `Enviar a hogares ${selectedZoneId} (Mailpit)`}
            </span>
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={() => handleAutoDispatch('rainfall')}
            disabled={autoDispatchBusy}
          >
            <CloudRain size={13} />
            <span>Auto por lluvia</span>
          </button>
        </div>

        {autoDispatchError && (
          <div className="inline-notice" style={{ color: '#fca5a5', borderColor: 'rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.12)' }}>
            {autoDispatchError}
          </div>
        )}

        {autoDispatchResult && (
          <div className="inline-notice">
            <div>
              <strong>Lote Mailpit ({autoDispatchResult.zones.join(', ') || 'sin zonas en alerta'}):</strong>{' '}
              {autoDispatchResult.sent} enviados · {autoDispatchResult.skipped_habeas_data} omitidos (Habeas Data) ·{' '}
              {autoDispatchResult.escalated_field_visit} visita presencial (de {autoDispatchResult.processed} procesados / {autoDispatchResult.total_households_in_scope} en alcance).
            </div>
            <div style={{ marginTop: 4 }}>
              <a
                href={autoDispatchResult.mailpit_ui_url}
                target="_blank"
                rel="noreferrer"
                style={{ color: '#38bdf8', textDecoration: 'underline' }}
              >
                Abrir bandeja Mailpit ({autoDispatchResult.mailpit_ui_url})
              </a>
            </div>
          </div>
        )}

        {aiBrief && (
          <div className="ai-result">
            <div className="ai-result-meta">
              Modelo: <strong>{aiBrief.model}</strong> ({aiBrief.source})
            </div>
            <p>{aiBrief.summary}</p>
            {aiBrief.recommendations.length > 0 && (
              <ul>
                {aiBrief.recommendations.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {craftedAlert && (
          <div className="alert-preview">
            <div className="ai-result-meta">
              <Bell size={12} /> Alerta {craftedAlert.channel.toUpperCase()}:
            </div>
            <p>{craftedAlert.message}</p>
          </div>
        )}

        {dispatchLog.length > 0 && (
          <div className="dispatch-log">
            <div className="ai-result-meta">Registro de envíos recientes</div>
            {dispatchLog.map((rec) => (
              <div key={rec.id} className="dispatch-row">
                <span className="badge badge-cauce">{rec.channel}</span>
                <span className="mono">{rec.recipient}</span>
                <span className="muted">{rec.status}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 7. Estado de Microservicios */}
      <section className="audit-card">
        <div className="card-header">
          <div className="card-title">
            <Activity size={15} />
            <span>Estado de Microservicios</span>
          </div>
          <button type="button" className="btn-xs" onClick={loadAll} disabled={loading}>
            <RefreshCw size={12} className={loading ? 'spin' : ''} />
            <span>Actualizar</span>
          </button>
        </div>
        <div className="health-grid">
          {health.map((svc) => (
            <div key={svc.name} className={`health-item ${svc.online ? 'online' : 'offline'}`}>
              <span className="status-dot" />
              <div>
                <div className="health-name">{svc.name}</div>
                <div className="health-meta">
                  {svc.url} · {svc.statusText}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
