import { createPortal } from 'react-dom';
import type { CommunityZone } from '../types/community';

const meters = (n: number) => n.toLocaleString('es-CO');

/** Pasos para actuar sin internet. Sirve en pantalla y en el papel. */
export function CommunitySteps({ zone }: { zone: CommunityZone }) {
  return (
    <ol className="community-steps">
      <li><b>Observa:</b> {zone.observar}</li>
      {zone.umbral_lluvia_mm_h != null && (
        <li><b>Mide la lluvia:</b> alerta si caen más de {zone.umbral_lluvia_mm_h} mm en una hora.</li>
      )}
      <li><b>Silbato:</b> {zone.senales.AMARILLO} {zone.senales.ROJO}</li>
      <li>
        <b>Sal hacia el punto de encuentro:</b>{' '}
        {zone.punto
          ? `al ${zone.punto.rumbo}, a unos ${meters(zone.punto.metros)} m del centro de la zona (${zone.punto.minutos} minutos a pie). `
          : 'pregunta al equipo. '}
        No cruces arroyos ni pases por laderas. Si el camino está cerrado, aléjate del peligro por otro lado.
      </li>
      <li><b>Ayuda primero</b> a niños, personas mayores y personas con discapacidad. Llama al 123 si hay señal.</li>
    </ol>
  );
}

/** Ficha del centinela: solo aparece en el papel. */
export function SentinelSheet({ zone }: { zone: CommunityZone }) {
  return createPortal(
    <article className="family-sheet">
      <header>
        <b>GeoWarn · Ficha del centinela</b>
        <span>{zone.id_zona}</span>
      </header>
      <h1>{zone.nombre_zona}</h1>
      <p><b>FICTICIO · SOLO DEMOSTRACIÓN.</b> No uses este punto de encuentro en una emergencia real.</p>
      <h2>Qué hacer sin internet</h2>
      <CommunitySteps zone={zone} />
      <h2>Código para avisar por SMS o radio</h2>
      <p style={{ fontSize: '24pt', fontWeight: 700, margin: 0 }}>{zone.codigo}</p>
      <p>Cambia ROJO por AMARILLO si hay que alistarse, y OK por BLOQUEADA si la ruta está cerrada.</p>
      <p>Si no hay señal, pásalo de voz en voz o por radio. <b>Nunca te acerques al agua o a la ladera para mirar.</b></p>
      <h2>Completa a mano</h2>
      <p className="sheet-line">Centinela principal:</p>
      <p className="sheet-line">Centinela suplente:</p>
      <footer>
        <b>Emergencias: 123</b>
        <span>Datos sintéticos. No reemplaza la orientación oficial.</span>
      </footer>
    </article>,
    document.body
  );
}
