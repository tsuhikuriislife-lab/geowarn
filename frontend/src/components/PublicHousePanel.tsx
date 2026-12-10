import { useState } from 'react';
import { Info, Printer, Search } from 'lucide-react';
import type { CommunityZone } from '../types/community';
import type { PublicProperty } from '../types/plan';
import { FamilySheet } from './FamilySheet';
import { getHazardLabel } from '../utils/hazardStyles';
import { riskName } from '../utils/riskLevels';

interface PublicHousePanelProps {
  result: PublicProperty | null;
  message: string;
  onSearch: (text: string) => void;
}

/** Nivel de riesgo de una casa y qué hacer. */
export function HouseCard({ result, community }: { result: PublicProperty; community?: CommunityZone | null }) {
  return (
    <div className="audit-card" role="status">
      <div className="card-header">
        <strong>{result.id_inmueble}</strong>
        <span className={`zone-badge tone-${result.nivel_riesgo}`}>{result.por_evaluar ? `Por evaluar · zona en riesgo ${riskName(result.nivel_riesgo)}` : `Riesgo: ${riskName(result.nivel_riesgo)}`}</span>
      </div>
      <p className="zone-intro">Amenaza: {getHazardLabel(result.tipo_amenaza).toLowerCase()} · {result.nombre_zona}</p>
      <strong>Qué hacer</strong>
      <ul className="advice">{result.que_hacer.map((tip) => <li key={tip}>{tip}</li>)}</ul>
      <button type="button" className="btn-sm" onClick={() => window.print()}><Printer size={14} /> Imprimir ficha</button>
      <FamilySheet house={result} community={community} />
    </div>
  );
}

export function PublicHousePanel({ result, message, onSearch }: PublicHousePanelProps) {
  const [text, setText] = useState('');
  return (
    <section className="panel-section">
      <h2>Consulta tu casa</h2>
      <p className="zone-intro">Escribe el código de tu casa para saber su nivel de riesgo y qué hacer.</p>
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault();
          onSearch(text);
        }}
      >
        <input aria-label="Código de tu casa" placeholder="Ej.: INM-00483 o 483" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn-sm btn-primary"><Search size={14} /> Consultar</button>
      </form>
      {message && <p className="form-message" role="status">{message}</p>}
      {result && <HouseCard result={result} />}
      <p className="zone-note">
        <Info size={15} />
        <span>¿Es tu casa? Pulsa «Entrar» y elige «Soy familia» para ver su historial. La clave te la da el equipo.</span>
      </p>
    </section>
  );
}
