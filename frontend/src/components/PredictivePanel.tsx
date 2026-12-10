import { useEffect, useState } from 'react';
import { BrainCircuit, Clock, ShieldAlert, TrendingUp } from 'lucide-react';
import { requestAiPredictiveViability } from '../services/api';
import type {
  PredictiveCatastropheResponse,
  PredictiveViabilityResponse,
  PredictiveZoneForecast,
} from '../types/geowarn';
import { getHazardLabel } from '../utils/hazardStyles';

interface PredictivePanelProps {
  predictive: PredictiveCatastropheResponse | null;
  onSelectZone: (idZona: string) => void;
}

const VIABILITY_LABELS: Record<PredictiveViabilityResponse['viabilidad_general'], string> = {
  alta: 'Viabilidad alta para obra',
  condicionada: 'Viabilidad condicionada al tiempo',
  critica_reubicacion_inmediata: 'Crítica: reubicar temporalmente primero',
};

const URGENCY_LABELS: Record<PredictiveZoneForecast['nivel_urgencia_temporal'], string> = {
  inminente: 'Inminente',
  corto_plazo: 'Corto plazo',
  mediano_plazo: 'Mediano plazo',
  estable: 'Estable',
};

export function PredictivePanel({ predictive, onSelectZone }: PredictivePanelProps) {
  const [selectedId, setSelectedId] = useState<string>('');
  const [viability, setViability] = useState<PredictiveViabilityResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (predictive?.zonas.length && !predictive.zonas.some((z) => z.id_zona === selectedId)) {
      setSelectedId(predictive.zonas[0].id_zona);
    }
  }, [predictive, selectedId]);

  if (!predictive) return null;

  const selectedZone =
    predictive.zonas.find((z) => z.id_zona === selectedId) ?? predictive.zonas[0] ?? null;
  const { resumen } = predictive;

  const handleEvaluateViability = async () => {
    if (!selectedZone || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await requestAiPredictiveViability(selectedZone);
      setViability(result);
    } catch {
      setViability(null);
      setError('No se pudo obtener el análisis de viabilidad de QVAC Psy.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="audit-card predictive-card">
      <div className="card-header">
        <div className="card-title">
          <TrendingUp size={15} />
          <span>Modelo Predictivo de Catástrofes y Viabilidad</span>
        </div>
        <span className="source-tag tag-live">Muestra + Reportes</span>
      </div>

      <p className="predictive-note">
        Calcula el promedio (μ) y desviación estándar (σ) de días entre catástrofes por zona.{' '}
        <strong>Primero las vidas, luego lo material:</strong> si no hay tiempo suficiente (&lt;{' '}
        {predictive.parametros_modelo.dias_minimos_mitigacion} días), prioriza reubicación temporal{' '}
        <strong>únicamente de viviendas en estado crítico y alto</strong> (medio/bajo no se reubican).
      </p>

      <div className="kpi-summary-strip">
        <div className="kpi-pill">
          <span className="kpi-pill-val">{resumen.zonas_inminentes}</span>
          <span className="kpi-pill-lbl">Zonas inminentes</span>
        </div>
        <div className="kpi-pill">
          <span className="kpi-pill-val">{resumen.zonas_reubicacion_temporal_prioritaria}</span>
          <span className="kpi-pill-lbl">Reubicación temporal</span>
        </div>
        <div className="kpi-pill">
          <span className="kpi-pill-val">{resumen.personas_protegidas_primero}</span>
          <span className="kpi-pill-lbl">Personas primero</span>
        </div>
        <div className="kpi-pill">
          <span className="kpi-pill-val">{resumen.reportes_locales_incorporados}</span>
          <span className="kpi-pill-lbl">Reportes locales</span>
        </div>
      </div>

      <div className="predictive-list">
        {predictive.zonas.slice(0, 6).map((z) => (
          <button
            key={z.id_zona}
            type="button"
            className={`predictive-row ${z.id_zona === selectedZone?.id_zona ? 'active' : ''}`}
            onClick={() => {
              setSelectedId(z.id_zona);
              setViability(null);
              onSelectZone(z.id_zona);
            }}
          >
            <div className="predictive-row-top">
              <strong>
                #{z.orden_predictivo} {z.id_zona} · {z.nombre_zona}
              </strong>
              <span
                className={`badge ${
                  z.reubicacion_temporal_prioritaria ? 'badge-alerta' : 'badge-vigilancia'
                }`}
              >
                {z.probabilidad_pct}% · {URGENCY_LABELS[z.nivel_urgencia_temporal]}
              </span>
            </div>
            <div className="predictive-row-meta">
              <span>{getHazardLabel(z.tipo_amenaza)}</span>
              <span>·</span>
              <span>
                μ = {z.promedio_dias_separacion}d (σ = ±{z.desviacion_estandar_dias}d)
              </span>
              <span>·</span>
              <span>
                <Clock size={11} style={{ verticalAlign: 'middle' }} />{' '}
                {z.dias_estimados_siguiente} días est. ({z.fecha_estimada_siguiente})
              </span>
            </div>
            {z.reubicacion_temporal_prioritaria && (
              <div className="predictive-reloc-tag">
                <ShieldAlert size={12} />
                <span>
                  Reubicar solo crítico + alto: {z.inmuebles_reubicacion_temporal} viviendas (
                  {z.personas_protegidas_temporal} personas) · medio/bajo excluidas
                </span>
              </div>
            )}
          </button>
        ))}
      </div>

      {selectedZone && (
        <div className="predictive-detail">
          <div className="predictive-detail-head">
            <label className="form-field" style={{ flex: 1 }}>
              <span>Zona a evaluar con QVAC Psy</span>
              <select
                value={selectedZone.id_zona}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  setViability(null);
                  onSelectZone(e.target.value);
                }}
              >
                {predictive.zonas.map((z) => (
                  <option key={z.id_zona} value={z.id_zona}>
                    #{z.orden_predictivo} · {z.id_zona} · {z.nombre_zona} ({z.probabilidad_pct}% ·{' '}
                    {z.dias_estimados_siguiente}d)
                  </option>
                ))}
              </select>
            </label>
          </div>

          <p className="predictive-plan-msg">{selectedZone.recomendacion_plan}</p>

          <div className="button-row">
            <button
              type="button"
              className="btn-sm btn-primary"
              onClick={() => void handleEvaluateViability()}
              disabled={busy}
            >
              <BrainCircuit size={13} />
              <span>
                {busy
                  ? 'Analizando viabilidad…'
                  : 'Evaluar viabilidad de decisión (QVAC Psy)'}
              </span>
            </button>
          </div>

          {error && <div className="inline-error">{error}</div>}

          {viability && (
            <div className="ai-result" style={{ marginTop: 10 }}>
              <div className="ai-result-meta">
                QVAC Psy ({viability.runtime_mode}) ·{' '}
                <strong>{VIABILITY_LABELS[viability.viabilidad_general]}</strong>
              </div>
              <p>{viability.resumen_viabilidad}</p>
              <p>
                <strong>Análisis temporal (μ ± σ):</strong> {viability.analisis_temporal}
              </p>
              <p>
                <strong>Inversión de recursos:</strong> {viability.analisis_inversion_recursos}
              </p>
              {viability.recomendaciones_viabilidad.length > 0 && (
                <ul>
                  {viability.recomendaciones_viabilidad.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              )}
              <small style={{ color: 'var(--muted)' }}>{viability.nota_decision}</small>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
