import { createPortal } from 'react-dom';
import type { PublicProperty } from '../types/plan';
import { getHazardLabel } from '../utils/hazardStyles';
import { riskName } from '../utils/riskLevels';

const KIT = ['Documentos', 'Medicinas', 'Agua y comida', 'Linterna y radio', 'Ropa y cobija', 'Silbato'];

/** Hoja para imprimir: solo aparece en el papel, fuera de la aplicación. */
export function FamilySheet({ house }: { house: PublicProperty }) {
  return createPortal(
    <article className="family-sheet">
      <header>
        <b>GeoWarn · Ficha para la familia</b>
        <span>Casa {house.id_inmueble}</span>
      </header>
      <h1>Riesgo {riskName(house.nivel_riesgo)}</h1>
      <p>
        Amenaza: <b>{getHazardLabel(house.tipo_amenaza).toLowerCase()}</b> · {house.nombre_zona}
      </p>
      <h2>Qué hacer</h2>
      <ol>{house.que_hacer.map((tip) => <li key={tip}>{tip}</li>)}</ol>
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
