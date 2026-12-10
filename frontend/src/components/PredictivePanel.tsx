import { TrendingUp } from 'lucide-react';
import type { PredictiveCatastropheResponse } from '../types/geowarn';
import { getHazardLabel } from '../utils/hazardStyles';
import { RISK_LABELS } from '../utils/riskLevels';

interface PredictivePanelProps {
  predictive: PredictiveCatastropheResponse | null;
  onSelectZone: (idZona: string) => void;
}

export function PredictivePanel({ predictive, onSelectZone }: PredictivePanelProps) {
  if (!predictive) return null;
  const { comprobacion, resumen, horizonte_dias } = predictive;
  return (
    <section className="audit-card predictive-card">
      <div className="card-header">
        <div className="card-title">
          <TrendingUp size={15} />
          <span>Predicción: qué zonas preparar primero</span>
        </div>
      </div>
      <p className="predictive-note">
        Probabilidad de un nuevo evento en los próximos {horizonte_dias} días, según la historia de cada zona y la época
        del año. <strong>No anuncia una fecha.</strong> Se ordena por puntaje: probabilidad × personas en casas de riesgo alto o crítico. Por eso una zona con menos porcentaje, pero más gente, puede ir primero.
      </p>
      <div className="kpi-summary-strip">
        <div className="kpi-pill"><span className="kpi-pill-val">{resumen.probabilidad_media_pct}%</span><span className="kpi-pill-lbl">Promedio hoy</span></div>
        <div className="kpi-pill"><span className="kpi-pill-val">{comprobacion.estimado_pct.toLocaleString('es-CO')}%</span><span className="kpi-pill-lbl">Estimado 2019-2026</span></div>
        <div className="kpi-pill"><span className="kpi-pill-val">{comprobacion.ocurrido_pct.toLocaleString('es-CO')}%</span><span className="kpi-pill-lbl">Ocurrió en realidad</span></div>
      </div>
      <div className="predictive-list">
        {predictive.zonas.map((z) => (
          <button key={z.id_zona} type="button" className="predictive-row" onClick={() => onSelectZone(z.id_zona)}>
            <div className="predictive-row-top">
              <strong>{z.orden_predictivo}. {z.nombre_zona}</strong>
              <span className={`zone-badge tone-${z.nivel_zona}`}>{z.probabilidad_pct}%</span>
            </div>
            <div className="predictive-row-meta">
              <span>{getHazardLabel(z.tipo_amenaza)} · riesgo {RISK_LABELS[z.nivel_zona].toLowerCase()} · {z.personas_expuestas} personas · <strong>puntaje {Math.round(z.prioridad)}</strong> · {z.eventos_historicos} eventos desde 2015</span>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
