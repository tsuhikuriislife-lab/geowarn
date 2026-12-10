import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Crosshair, Globe, Layers, Map as MapIcon, MapPinPlus, RotateCcw, X } from 'lucide-react';
import type { Role } from '../types/plan';
import { getHouseImage } from '../utils/houseIcon';
import { RISK_LABELS, RISK_LEVELS, type RiskLevel } from '../utils/riskLevels';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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
  onLogin: (email: string, password: string) => Promise<string | null>;
  onFamilyLogin: (house: string, key: string) => Promise<string | null>;
  onRegister: (payload: {
    email: string;
    password: string;
    full_name: string;
    role: 'equipo' | 'campo';
  }) => Promise<string | null>;
  onClose: () => void;
}

/** Modal de inicio de sesión (cookies HttpOnly + JWT + Redis, o clave familiar) y registro. */
export function LoginDialog({ onLogin, onFamilyLogin, onRegister, onClose }: LoginDialogProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'familia'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'equipo' | 'campo'>('campo');
  const [house, setHouse] = useState('');
  const [familyKey, setFamilyKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <Modal
      title={mode === 'register' ? 'Crear cuenta' : mode === 'familia' ? 'Acceso para familias' : 'Entrar'}
      onClose={onClose}
    >
      <div className="order-switch" role="group" aria-label="Tipo de acceso">
        <button
          type="button"
          aria-pressed={mode === 'login'}
          onClick={() => {
            setMode('login');
            setError('');
          }}
        >
          Equipo o campo
        </button>
        <button
          type="button"
          aria-pressed={mode === 'familia'}
          onClick={() => {
            setMode('familia');
            setError('');
          }}
        >
          Soy familia
        </button>
        <button
          type="button"
          aria-pressed={mode === 'register'}
          onClick={() => {
            setMode('register');
            setError('');
          }}
        >
          Registrarse
        </button>
      </div>

      <form
        className="form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          const err =
            mode === 'familia'
              ? await onFamilyLogin(house.trim(), familyKey.trim())
              : mode === 'login'
                ? await onLogin(email.trim(), password)
                : await onRegister({
                    email: email.trim(),
                    password,
                    full_name: fullName.trim(),
                    role,
                  });
          setError(err ?? '');
          setBusy(false);
        }}
      >
        {mode === 'familia' ? (
          <>
            <p style={{ margin: 0 }}>
              Escribe el código de tu casa y la clave que te dio el equipo.
            </p>
            <label className="form-field">
              <span>Código de tu casa</span>
              <input
                autoFocus
                required
                placeholder="Ej.: 483"
                value={house}
                onChange={(e) => setHouse(e.target.value)}
              />
            </label>
            <label className="form-field">
              <span>Clave de tu casa</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="Clave de tu casa"
                value={familyKey}
                onChange={(e) => setFamilyKey(e.target.value)}
              />
            </label>
            <div className="button-row">
              <button
                type="submit"
                className="btn-sm btn-primary"
                disabled={busy || !house.trim() || !familyKey.trim()}
              >
                {busy ? 'Comprobando…' : 'Entrar'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: 0 }}>
              Para el equipo responsable de la prevención del riesgo y los funcionarios de campo.
            </p>

            {mode === 'register' && (
              <label className="form-field">
                <span>Nombre completo</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  placeholder="Ej. Ana Gómez"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </label>
            )}

            <label className="form-field">
              <span>Correo electrónico</span>
              <input
                type="email"
                required
                autoFocus
                autoComplete="email"
                placeholder="funcionario@geowarn.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>

            <label className="form-field">
              <span>Contraseña</span>
              <input
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder={mode === 'register' ? 'Mínimo 8 caracteres' : '••••••••'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>

            {mode === 'register' && (
              <label className="form-field">
                <span>Rol</span>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'equipo' | 'campo')}
                >
                  <option value="campo">Funcionario de campo</option>
                  <option value="equipo">Equipo de prevención</option>
                </select>
              </label>
            )}

            <div className="button-row">
              <button
                type="submit"
                className="btn-sm btn-primary"
                disabled={busy || !email.trim() || !password}
              >
                {busy ? 'Verificando…' : mode === 'login' ? 'Entrar' : 'Crear cuenta'}
              </button>
            </div>

            {mode === 'login' && (
              <small style={{ opacity: 0.75 }}>
                Cuentas demo: <code>funcionario@geowarn.local</code> o <code>campo@geowarn.local</code> · Clave: <code>GeoWarn2026!</code>
              </small>
            )}
          </>
        )}

        {error && <p className="form-message" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

type Step = [emoji: string, title: string, text: string, guide?: 'botones' | 'capas' | 'daltonismo'];

const COLORS_STEP: Step = ['🎨', 'Qué significan los colores', 'Rojo es crítico, naranja alto, amarillo medio y verde bajo. Si te cuesta distinguirlos, mira la guía para daltonismo al final de este tutorial.'];
const BUTTONS_STEP: Step = ['🧭', 'Los botones del mapa', 'Están arriba, en la esquina derecha del mapa.', 'botones'];
const LAYERS_STEP: Step = ['🗂️', 'Elige qué ver con «Capas»', 'Quita la marca de lo que no necesites. Nada se borra: al marcarlo de nuevo, vuelve.', 'capas'];
const PANEL_STEP: Step = ['↔️', 'Cambia el tamaño del panel', 'La flecha en el borde derecho del mapa oculta o muestra el panel. «Ampliar», junto a las pestañas, lo abre en toda la pantalla para leer con comodidad.'];
const VISION_STEP: Step = ['👁️', 'Guía para daltonismo', 'Pulsa el ojo de arriba y elige letras o figuras. Acércate al mapa para verlas bien.', 'daltonismo'];

const STEPS: Record<Role, Step[]> = {
  publico: [
    ['🗺️', 'Mira tu zona', 'El mapa muestra las zonas con riesgo. Acércate con la rueda del ratón o los botones + y −, y pulsa una zona para saber más.'],
    ['🏠', 'Consulta tu casa', 'En la pestaña «Mi casa» escribe tu código. Verás tu nivel de riesgo y qué hacer.'],
    ['📍', 'Avisa si falta algo', 'En «Reportar» marca en el mapa una casa o zona que no aparece. Es anónimo. En una emergencia, usa el botón rojo «SOS».'],
    ['🛡️', 'Conoce el plan', 'En «Plan» verás qué zonas se atienden primero y por qué. No mostramos datos de las familias.'],
  ],
  familia: [
    ['🏠', 'Tu casa', 'En «Mi casa» ves tu nivel de riesgo, qué hacer y tu próxima visita. El mapa muestra solo tu casa.'],
    ['🕑', 'Tu historial', 'En «Historial» está lo que ha pasado en tu casa y en tu zona.'],
    ['🧳', '¿Piensas mudarte?', 'En «Mudarme» compara otras zonas o casas antes de decidir.'],
    ['🆘', 'Si hay una emergencia', 'Pulsa «SOS» para llamar al 123 y avisar al equipo.'],
  ],
  campo: [
    ['📋', 'Empieza por tu lista', 'En «Visitas» están primero las que agendaste y luego las casas por visitar, de la más a la menos urgente.'],
    ['📅', 'Registra o agenda', 'Debajo de cada casa o zona puedes registrar una visita hecha o agendar una futura. Sin internet también: se envía al volver la conexión.'],
    ['🗂️', 'Consulta lo anterior', 'En «Registros» están los eventos y las visitas, con buscador y filtros.'],
    ['📍', 'Ubica la casa', 'Pulsa una casa de la lista, o escribe su código en el buscador de arriba, y el mapa te lleva a ella.'],
    ['🔎', 'Filtra tu recorrido', 'Elige tu barrio o localidad: el mapa te lleva allí y muestra solo esas casas.'],
  ],
  equipo: [
    ['🗺️', 'Ubica lo urgente', 'Las zonas y casas críticas emiten ondas rojas. Pulsa una casa para ver su puntaje y qué lo sube.'],
    ['🛡️', 'Revisa el plan', 'En «Plan» está el orden de las zonas, la medida de cada una y cuánto bajaría el riesgo.'],
    ['📋', 'Encuentra casas', 'En «Casas» filtra por barrio, zona o medida. También puedes buscar por código arriba.'],
    ['🗂️', 'Registros y reportes', 'En «Registros» está el histórico por zonas e inmuebles. Allí también apruebas los reportes ciudadanos.'],
    ['🔑', 'Clave para una familia', 'Busca la casa, pulsa su ficha en el mapa y luego «Ver clave de la familia».'],
    ['📊', 'Datos y alertas', 'En «Datos» están los indicadores, la lluvia y el envío de alertas de prueba.'],
  ],
};

const FIGURES: Record<RiskLevel, string> = {
  critico: 'Líneas',
  alto: 'Triángulo',
  medio: 'Círculo',
  bajo: 'Cuadrado',
};

function ButtonsGuide({ role }: { role: Role }) {
  return (
    <ul className="guide-list">
      <li><MapIcon size={18} /><span><b>Tipo de mapa:</b> claro, oscuro, calles, satélite o relieve. Con el oscuro, toda la app se oscurece.</span></li>
      {role === 'equipo' && <li><MapPinPlus size={18} /><span><b>Añadir punto:</b> púlsalo y luego pulsa el mapa para marcar un lugar.</span></li>}
      <li><Globe size={18} /><span><b>Globo 3D:</b> muestra la Tierra girando. Pulsa la marca o «Volver al mapa» para regresar.</span></li>
      <li><Crosshair size={18} /><span><b>Ver todo:</b> aleja el mapa hasta que se ven todas las zonas.</span></li>
      <li><RotateCcw size={18} /><span><b>Recargar:</b> vuelve a cargar las zonas{role === 'equipo' ? ' y borra los puntos que añadiste' : ''}.</span></li>
      <li><Layers size={18} /><span><b>Capas:</b> elige qué se ve en el mapa{role === 'publico' || role === 'familia' ? '' : ' y el tamaño de las casas'}. Lo explicamos en el siguiente paso.</span></li>
    </ul>
  );
}

function LayersGuide({ role }: { role: Role }) {
  const houses = role === 'campo' || role === 'equipo';
  return (
    <ul className="guide-list">
      <li><span aria-hidden="true">💧</span><span><b>Inundación, deslizamiento e incendio:</b> muestran u ocultan las zonas con esa amenaza{houses ? ' y sus casas' : ''}.</span></li>
      <li><span aria-hidden="true">〰️</span><span><b>Cauces:</b> las líneas azules por donde corre el agua. Ayudan a ver por qué una zona se inunda.</span></li>
      {houses && (
        <>
          <li><span aria-hidden="true">🏠</span><span><b>Inmuebles:</b> muestra u oculta todas las casas. Sin ellas se ven mejor las zonas.</span></li>
          <li><span aria-hidden="true">🚦</span><span><b>Crítica, alta, media y baja:</b> eligen qué casas ver según su riesgo. Por ejemplo, deja solo «Crítica» para ver las más urgentes.</span></li>
          <li><span aria-hidden="true">🔍</span><span><b>Tamaño de las casas:</b> hazlas más grandes si te cuesta verlas.</span></li>
        </>
      )}
    </ul>
  );
}

function VisionGuide({ dark }: { dark: boolean }) {
  return (
    <table className="vision-guide">
      <thead><tr><th>Riesgo</th><th>Letras</th><th>Figuras</th></tr></thead>
      <tbody>
        {RISK_LEVELS.map((level) => (
          <tr key={level}>
            <th>{RISK_LABELS[level]}</th>
            <td><img src={getHouseImage(level, 'letras', dark)} alt="" width={36} height={36} />{RISK_LABELS[level][0]}</td>
            <td><img src={getHouseImage(level, 'figuras', dark)} alt="" width={36} height={36} />{FIGURES[level]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Tutorial({ role, dark, onClose }: { role: Role; dark: boolean; onClose: () => void }) {
  const [first, ...rest] = STEPS[role];
  const steps = [first, COLORS_STEP, PANEL_STEP, ...rest, BUTTONS_STEP, LAYERS_STEP, VISION_STEP];
  const [index, setIndex] = useState(0);
  const [emoji, title, text, guide] = steps[index];
  const last = index === steps.length - 1;
  return (
    <Modal title="Cómo usar GeoWarn" onClose={onClose}>
      <div className="tutorial-step" aria-live="polite">
        <span aria-hidden="true">{emoji}</span>
        <h3>{title}</h3>
        <p>{text}</p>
        {guide === 'botones' && <ButtonsGuide role={role} />}
        {guide === 'capas' && <LayersGuide role={role} />}
        {guide === 'daltonismo' && <VisionGuide dark={dark} />}
      </div>
      <div className="tutorial-nav">
        <button type="button" className="btn-sm" disabled={index === 0} onClick={() => setIndex(index - 1)}>Atrás</button>
        <small>Paso {index + 1} de {steps.length}</small>
        <button type="button" className="btn-sm btn-primary" onClick={() => (last ? onClose() : setIndex(index + 1))}>{last ? 'Listo' : 'Siguiente'}</button>
      </div>
    </Modal>
  );
}
