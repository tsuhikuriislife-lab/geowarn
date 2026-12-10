import { createPortal } from 'react-dom';
import type { CommunityZone } from '../types/community';
import { CommunitySteps } from './CommunityCard';
import type { PublicProperty } from '../types/plan';
import { getHazardLabel } from '../utils/hazardStyles';
import { riskName } from '../utils/riskLevels';

const KIT = ['Documentos', 'Medicinas', 'Agua y comida', 'Linterna y radio', 'Ropa y cobija', 'Silbato'];

/** Hoja para imprimir: solo aparece en el papel, fuera de la aplicación. */
export function FamilySheet({ house, community }: { house: PublicProperty; community?: CommunityZone | null }) {
  return createPortal(
    <article className="family-sheet">
      <header>
        <b>GeoWarn · Ficha para la familia</b>
        <span>Casa {house.id_inmueble}</span>
      </header>
      <h1>{house.por_evaluar ? `Por evaluar · zona en riesgo ${riskName(house.nivel_riesgo)}` : `Riesgo ${riskName(house.nivel_riesgo)}`}</h1>
      <p>
        Amenaza: <b>{getHazardLabel(house.tipo_amenaza).toLowerCase()}</b> · {house.nombre_zona}
      </p>
      <h2>Qué hacer</h2>
      <ol>{house.que_hacer.map((tip) => <li key={tip}>{tip}</li>)}</ol>
      {community && (
        <>
          <h2>Si se va el internet</h2>
          <p><b>FICTICIO · SOLO DEMOSTRACIÓN.</b> No uses este punto de encuentro en una emergencia real.</p>
          <CommunitySteps zone={community} />
        </>
      )}
      <h2>Ten lista una maleta con</h2>
      <ul className="sheet-kit">{KIT.map((item) => <li key={item}>☐ {item}</li>)}</ul>
      <h2>Completa con tu familia</h2>
      <p className="sheet-line">Punto de encuentro:</p>
      <p className="sheet-line">A quién llamar:</p>
      <p className="sheet-line">Quién ayuda a niños, mayores o personas con discapacidad:</p>
      <footer>
        <b>Emergencias: 123</b>
        <span>Ficha de demostración con datos sintéticos. No reemplaza la orientación oficial.</span>
      </footer>
    </article>,
    document.body
  );
}
