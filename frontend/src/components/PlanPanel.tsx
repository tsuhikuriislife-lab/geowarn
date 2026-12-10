import { MapPin } from 'lucide-react';
import { getHazardLabel } from '../utils/hazardStyles';
import { RISK_LABELS, RISK_LEVELS } from '../utils/riskLevels';
import { MEASURE_INFO, MEASURES, type PreventionPlan } from '../types/plan';

const n = (value: number) => value.toLocaleString('es-CO');

interface PlanPanelProps {
  plan: PreventionPlan;
  onSelectZone: (idZona: string) => void;
}

export function PlanPanel({ plan, onSelectZone }: PlanPanelProps) {
  const { meta, medidas, zonas } = plan;
  const vulnerable = meta.vulnerables_en_critico;
  return (
    <section className="panel-section">
      <h2>Plan de prevención</h2>
      <p className="zone-intro">Qué zonas atender primero, con qué medida y por qué.</p>

      <div className="goal-card">
        <span>Casas en riesgo crítico</span>
        <div className="goal-numbers">
          <b>{meta.criticos_antes}</b>
          <i aria-label="pasarían a">→</i>
          <b className="goal-after">{meta.criticos_despues}</b>
        </div>
        <small>
          Si se ejecuta el plan, {n(meta.inmuebles_que_bajan)} casas y {n(meta.personas_que_bajan)} personas
          bajarían de nivel.
        </small>
      </div>

      <div className="zone-list-head"><strong>Personas vulnerables en casas críticas</strong></div>
      <div className="stat-grid">
        <div className="stat-box"><div className="stat-val">{vulnerable.menores_5}</div><div className="stat-lbl">Menores de 5 años</div></div>
        <div className="stat-box"><div className="stat-val">{vulnerable.adultos_mayores}</div><div className="stat-lbl">Adultos mayores</div></div>
        <div className="stat-box"><div className="stat-val">{vulnerable.personas_discapacidad}</div><div className="stat-lbl">Con discapacidad</div></div>
      </div>

      <div className="zone-list-head"><strong>Las 4 medidas</strong></div>
      <div className="measure-grid">
        {MEASURES.map((m) => (
          <div key={m} className="measure-card">
            <strong><span aria-hidden="true">{MEASURE_INFO[m].emoji}</span> {MEASURE_INFO[m].label}</strong>
            <b>{n(medidas[m].inmuebles)} casas</b>
            <small>{n(medidas[m].personas)} personas</small>
            <small>{MEASURE_INFO[m].hint}</small>
          </div>
        ))}
      </div>

      <div className="zone-list-head"><strong>Orden de atención</strong></div>
      <div className="zone-list">
        {zonas.map((z) => (
          <details key={z.id_zona} className="plan-zone">
            <summary>
              <span className={`zone-icon tone-${z.nivel_zona}`}>{z.orden}</span>
              <span className="zone-text">
                <strong>{z.nombre_zona}</strong>
                <small>{getHazardLabel(z.tipo_amenaza)} · {MEASURE_INFO[z.medida_principal].label}</small>
              </span>
              <span className={`zone-badge tone-${z.nivel_zona}`}>{RISK_LABELS[z.nivel_zona]}</span>
            </summary>
            <p>{z.justificacion}</p>
            <ul className="plan-measures">
              {MEASURES.filter((m) => z.medidas[m].inmuebles > 0).map((m) => (
                <li key={m}>
                  <span>{MEASURE_INFO[m].emoji} {MEASURE_INFO[m].label}</span>
                  <span>{z.medidas[m].inmuebles} casas · {n(z.medidas[m].personas)} personas</span>
                </li>
              ))}
            </ul>
            <table className="plan-table">
              <thead><tr><th>Casas</th><th>Hoy</th><th>Con el plan</th></tr></thead>
              <tbody>
                {RISK_LEVELS.map((level) => (
                  <tr key={level}><td>{RISK_LABELS[level]}</td><td>{z.antes[level]}</td><td>{z.despues[level]}</td></tr>
                ))}
                <tr><td>Reubicadas</td><td>–</td><td>{z.despues.sin_exposicion}</td></tr>
              </tbody>
            </table>
            <button type="button" className="btn-sm" onClick={() => onSelectZone(z.id_zona)}>
              <MapPin size={14} /> Ver en el mapa
            </button>
          </details>
        ))}
      </div>

      <details className="plan-notes">
        <summary>¿Cómo se calcula?</summary>
        <p>Cada casa toma la primera medida que le corresponde:</p>
        <ol>
          <li><b>Reubicar:</b> crítica, en amenaza alta, en mal estado y de material frágil.</li>
          <li><b>Mitigar:</b> las demás críticas y altas.</li>
          <li><b>Vigilar:</b> informal o nueva sin visita.</li>
          <li><b>Comunicar:</b> el resto.</li>
        </ol>
        <p>La meta es una estimación con estos supuestos:</p>
        <ul>{plan.supuestos.map((s) => <li key={s}>{s}</li>)}</ul>
      </details>
    </section>
  );
}
