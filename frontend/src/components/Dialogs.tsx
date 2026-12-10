import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { Role } from '../types/plan';

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="modal" aria-label={title} onClose={onClose}>
      <div className="modal-head">
        <h2>{title}</h2>
        <button type="button" className="btn-icon" aria-label="Cerrar" onClick={onClose}><X size={16} /></button>
      </div>
      {children}
    </dialog>
  );
}

interface LoginDialogProps {
  onLogin: (key: string) => Promise<string | null>;
  onClose: () => void;
}

/** `onLogin` devuelve un mensaje de error, o null si la clave es válida. */
export function LoginDialog({ onLogin, onClose }: LoginDialogProps) {
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Entrar" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError((await onLogin(key.trim())) ?? '');
          setBusy(false);
        }}
      >
        <p>Solo para funcionarios y equipo de campo. La vista pública no necesita clave.</p>
        <div className="search-form">
          <input type="password" autoFocus aria-label="Clave de acceso" placeholder="Clave de acceso" autoComplete="current-password" value={key} onChange={(e) => setKey(e.target.value)} />
          <button type="submit" className="btn-sm btn-primary" disabled={busy || !key.trim()}>{busy ? 'Comprobando…' : 'Entrar'}</button>
        </div>
        {error && <p className="form-message" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

type Step = [emoji: string, title: string, text: string];

const COLORS_STEP: Step = ['🎨', 'Qué significan los colores', 'Rojo es crítico, naranja alto, amarillo medio y verde bajo. Si te cuesta distinguirlos, pulsa el botón del ojo.'];

const STEPS: Record<Role, Step[]> = {
  publico: [
    ['🗺️', 'Mira tu zona', 'El mapa muestra las zonas con riesgo. Acércate con la rueda del ratón o los botones + y −, y pulsa una zona para saber más.'],
    COLORS_STEP,
    ['🏠', 'Consulta tu casa', 'En la pestaña «Mi casa» escribe tu código. Verás tu nivel de riesgo y qué hacer.'],
    ['🛡️', 'Conoce el plan', 'En «Plan» verás qué zonas se atienden primero y por qué. No mostramos datos de las familias.'],
  ],
  campo: [
    ['📋', 'Empieza por tu lista', 'En «Visitas» están las casas por visitar, de la más a la menos urgente, con el motivo.'],
    ['📍', 'Ubica la casa', 'Pulsa una casa de la lista, o escribe su código en el buscador de arriba, y el mapa te lleva a ella.'],
    ['🔎', 'Filtra tu recorrido', 'Elige tu barrio o localidad para ver solo las casas cercanas.'],
    COLORS_STEP,
  ],
  funcionario: [
    ['🗺️', 'Ubica lo urgente', 'Las zonas y casas críticas emiten ondas rojas. Pulsa una casa para ver su puntaje y qué lo sube.'],
    ['🛡️', 'Revisa el plan', 'En «Plan» está el orden de las zonas, la medida de cada una y cuánto bajaría el riesgo.'],
    ['📋', 'Encuentra casas', 'En «Casas» filtra por barrio, zona o medida. También puedes buscar por código arriba.'],
    ['📊', 'Datos y alertas', 'En «Datos» están los indicadores, la lluvia y el envío de alertas de prueba.'],
    COLORS_STEP,
  ],
};

export function Tutorial({ role, onClose }: { role: Role; onClose: () => void }) {
  const steps = STEPS[role];
  const [index, setIndex] = useState(0);
  const [emoji, title, text] = steps[index];
  const last = index === steps.length - 1;
  return (
    <Modal title="Cómo usar GeoWarn" onClose={onClose}>
      <div className="tutorial-step" aria-live="polite">
        <span aria-hidden="true">{emoji}</span>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
      <div className="tutorial-nav">
        <button type="button" className="btn-sm" disabled={index === 0} onClick={() => setIndex(index - 1)}>Atrás</button>
        <small>Paso {index + 1} de {steps.length}</small>
        <button type="button" className="btn-sm btn-primary" onClick={() => (last ? onClose() : setIndex(index + 1))}>{last ? 'Listo' : 'Siguiente'}</button>
      </div>
    </Modal>
  );
}
