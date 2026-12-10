import { useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import type { HazardFeatureCollection, PredictiveCatastropheResponse } from '../types/geowarn';
import { getHazardLabel } from '../utils/hazardStyles';
import { compareUrgency } from '../utils/houses';
import { getRiskLevel, getScore, RISK_LABELS, RISK_LEVELS } from '../utils/riskLevels';
import { MEASURE_INFO, MEASURES, type Measure, type PreventionPlan } from '../types/plan';

const PAGE = 40;

const n = (value: number) => value.toLocaleString('es-CO');

/** En millones de pesos, sin decimales. */
const money = (cop: number) => `$${n(Math.round(cop / 1e6))} millones`;

interface PlanPanelProps {
  plan: PreventionPlan;
  predictive?: PredictiveCatastropheResponse | null;
  onSelectZone: (idZona: string) => void;
  /** Casas en el mapa; sin clave no hay y solo se ve el orden por zonas. */
  houses: HazardFeatureCollection | null;
  onSelectHouse: (id: string) => void;
}

export function PlanPanel({ plan, predictive, onSelectZone, houses, onSelectHouse }: PlanPanelProps) {
  const [byHouse, setByHouse] = useState(false);
  const [orderByPrediction, setOrderByPrediction] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const ranked = useMemo(() => [...(houses?.features ?? [])].sort(compareUrgency), [houses]);
  const showHouses = byHouse && houses !== null;
  const { meta, medidas, zonas, costos } = plan;
  const vulnerable = meta.vulnerables_en_critico;
  const forecastByZone = useMemo(
    () => new Map((predictive?.zonas ?? []).map((z) => [z.id_zona, z])),
    [predictive]
  );
  const displayZones = useMemo(() => {
    if (!orderByPrediction || !predictive) return zonas;
    return [...zonas].sort((a, b) => {
      const pa = forecastByZone.get(a.id_zona)?.orden_predictivo ?? 999;
      const pb = forecastByZone.get(b.id_zona)?.orden_predictivo ?? 999;
      return pa - pb;
    });
  }, [zonas, orderByPrediction, predictive, forecastByZone]);
  return (
    <section className="panel-section">
      <h2>Plan de prevención</h2>
      <p className="zone-intro">Qué zonas atender primero, con qué medida y por qué.</p>

      <div className="plan-overview">
      <div>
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

      </div>
      <div>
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

      </div>
      <div>
      <div className="zone-list-head"><strong>¿Cuánto costaría?</strong></div>
      <div className="cost-card">
        <div className="cost-row is-best">
          <span>El plan: mitigar y reubicar<small>Quedarían {meta.criticos_despues} casas críticas</small></span>
          <b>{money(costos.plan)}</b>
        </div>
        <div className="cost-row">
          <span>Si se reubicaran las {n(costos.casas_a_intervenir)} casas<small>Quedarían 0 casas críticas</small></span>
          <b>{money(costos.reubicar_todo)}</b>
        </div>
        <div className="cost-row">
          <span>Extra: canalizar los cauces<small>Con el plan, quedarían {meta.con_canalizacion.criticos_despues} casas críticas</small></span>
          <b>+ {money(costos.canalizacion)}</b>
        </div>
        <details>
          <summary>¿Cómo se calcula?</summary>
          <ul>{costos.supuestos.map((s) => <li key={s}>{s}</li>)}</ul>
        </details>
      </div>

      </div>
      </div>

      <div className="zone-list-head"><strong>Orden de atención</strong></div>
      {predictive && predictive.resumen.zonas_reubicacion_temporal_prioritaria > 0 && (
        <div className="predictive-plan-banner" role="status">
          <strong>
            Primero las vidas, luego lo material ({predictive.resumen.zonas_reubicacion_temporal_prioritaria}{' '}
            zonas con ventana insuficiente)
          </strong>
          <small>
            El modelo predictivo recomienda reubicar temporalmente únicamente las{' '}
            {n(predictive.resumen.inmuebles_reubicacion_temporal)} viviendas en riesgo crítico y alto
            ({n(predictive.resumen.personas_protegidas_primero)} personas) antes de iniciar obras de
            mitigación. Las viviendas en riesgo medio o bajo no se reubican.
          </small>
        </div>
      )}
      {(houses || predictive) && (
        <div className="order-switch" role="group" aria-label="Ordenar por">
          <button
            type="button"
            aria-pressed={!byHouse && !orderByPrediction}
            onClick={() => {
              setByHouse(false);
              setOrderByPrediction(false);
            }}
          >
            Por zonas
          </button>
          {predictive && (
            <button
              type="button"
              aria-pressed={!byHouse && orderByPrediction}
              onClick={() => {
                setByHouse(false);
                setOrderByPrediction(true);
              }}
            >
              Por predicción
            </button>
          )}
          {houses && (
            <button
              type="button"
              aria-pressed={byHouse}
              onClick={() => setByHouse(true)}
            >
              Por casas
            </button>
          )}
        </div>
      )}
      <p className="zone-intro">
        {showHouses
          ? 'Primero las casas a reubicar; dentro de cada medida, de mayor a menor riesgo.'
          : 'Primero las zonas con más proporción de casas críticas y más personas vulnerables en ellas.'}
      </p>
      {showHouses ? (
        <>
          <div className="zone-list">
            {ranked.slice(0, shown).map((house, i) => {
              const p = house.properties;
              const level = getRiskLevel(house);
              const measure = MEASURE_INFO[p.medida as Measure];
              return (
                <button key={p.id_inmueble} type="button" className="zone-row" onClick={() => onSelectHouse(String(p.id_inmueble))}>
                  <span className={`zone-icon tone-${level}`}>{i + 1}</span>
                  <span className="zone-text">
                    <strong>{p.id_inmueble} · {getScore(house)?.toFixed(1)}/100</strong>
                    <small>{p.barrio} · {getHazardLabel(String(p.tipo_amenaza))}</small>
                    <small>{measure?.emoji} {measure?.label}</small>
                  </span>
                  <span className={`zone-badge tone-${level}`}>{RISK_LABELS[level]}</span>
                </button>
              );
            })}
          </div>
          {ranked.length > shown && (
            <button type="button" className="btn-sm zone-more" onClick={() => setShown((s) => s + PAGE)}>Ver más</button>
          )}
        </>
      ) : (
        <div className="zone-list">
          {displayZones.map((z) => {
            const pred = forecastByZone.get(z.id_zona);
            return (
            <details key={z.id_zona} className="plan-zone">
              <summary>
                <span className={`zone-icon tone-${z.nivel_zona}`}>
                  {orderByPrediction && pred ? pred.orden_predictivo : z.orden}
                </span>
                <span className="zone-text">
                  <strong>{z.nombre_zona}</strong>
                  <small>
                    {getHazardLabel(z.tipo_amenaza)} ·{' '}
                    {pred?.reubicacion_temporal_prioritaria
                      ? 'Reubicación temporal primero'
                      : MEASURE_INFO[z.medida_principal].label}
                    {pred ? ` · Prob. ${pred.probabilidad_pct}% (${pred.dias_estimados_siguiente}d)` : ''}
                  </small>
                </span>
                <span className={`zone-badge tone-${z.nivel_zona}`}>{RISK_LABELS[z.nivel_zona]}</span>
              </summary>
              {pred && (
                <p className="predictive-plan-msg" style={{ marginBottom: 8 }}>
                  <strong>Modelo predictivo:</strong> {pred.recomendacion_plan}
                </p>
              )}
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
              <ul className="plan-measures">
                <li><span>💰 Costo del plan</span><span>{money(z.costos.plan)}</span></li>
                <li><span>Reubicar las mismas {z.costos.casas_a_intervenir} casas</span><span>{money(z.costos.reubicar_todo)}</span></li>
                {z.costos.canalizacion > 0 && (
                  <li><span>Extra: canalizar el cauce</span><span>+ {money(z.costos.canalizacion)}</span></li>
                )}
              </ul>
              <button type="button" className="btn-sm" onClick={() => onSelectZone(z.id_zona)}>
                <MapPin size={14} /> Ver en el mapa
              </button>
            </details>
            );
          })}
        </div>
      )}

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
