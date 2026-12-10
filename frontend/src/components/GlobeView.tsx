import { useEffect, useRef, useState } from 'react';
import { Map as MapIcon, Moon, Pause, Play, Sun } from 'lucide-react';
import { getHouseImage } from '../utils/houseIcon';
import type { VisionMode } from '../utils/riskLevels';
import { getGlobePalette } from '../utils/globe';
import { createGlobeScene, type GlobePhase, type GlobeScene } from '../utils/globeScene';

interface GlobeViewProps {
  open: boolean;
  vision: VisionMode;
  dark: boolean;
  onToggleDark: () => void;
  onClose: () => void;
  onPhase: (phase: GlobePhase) => void;
  onBlend: (amount: number) => void;
}

/** Permanece montado: al cerrarlo solo se oculta, para que abrirlo sea inmediato. */
export default function GlobeView({ open, vision, dark, onToggleDark, onClose, onPhase, onBlend }: GlobeViewProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLButtonElement>(null);
  const [scene, setScene] = useState<GlobeScene | null>(null);
  const [phase, setPhase] = useState<GlobePhase>('closed');
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const callbacks = useRef({ onPhase, onBlend });
  callbacks.current = { onPhase, onBlend };

  useEffect(() => {
    if (!stageRef.current || !markerRef.current) return;
    let created: GlobeScene;
    try {
      created = createGlobeScene({
        stage: stageRef.current,
        marker: markerRef.current,
        onPhase: (next) => {
          setPhase(next);
          callbacks.current.onPhase(next);
        },
        onBlend: (amount) => {
          if (sectionRef.current) sectionRef.current.style.opacity = String(amount);
          callbacks.current.onBlend(amount);
        },
        onError: setError,
      });
    } catch {
      setError('Este equipo no puede mostrar gráficos 3D. El mapa sigue funcionando.');
      return;
    }
    setScene(created);
    return () => {
      created.dispose();
      setScene(null);
    };
  }, []);

  const palette = getGlobePalette(vision, dark);
  useEffect(() => scene?.setPalette(palette), [scene, palette]);
  useEffect(() => scene?.setPaused(paused), [scene, paused]);
  useEffect(() => scene?.setOpen(open), [scene, open]);

  const shown = scene ? phase : open ? 'open' : 'closed';
  return (
    <section
      ref={sectionRef}
      className={`globe-view is-${shown}`}
      aria-label="Globo terráqueo en 3D"
      style={{ background: palette.background }}
    >
      <div ref={stageRef} className="globe-stage">
        <button ref={markerRef} type="button" className="globe-marker is-behind" onClick={onClose} title="Ver este territorio en el mapa">
          <img src={getHouseImage('critico', vision, dark)} alt="" width={34} height={34} />
          <span>Territorio Previene</span>
        </button>
      </div>
      {error && <p className="globe-error" role="alert">{error}</p>}
      <div className="map-toolbar">
        <button type="button" className="btn-icon" title={paused ? 'Hacer girar la Tierra' : 'Pausar el giro'} onClick={() => setPaused((p) => !p)}>
          {paused ? <Play size={15} /> : <Pause size={15} />}
          <span>{paused ? 'Girar' : 'Pausar'}</span>
        </button>
        <button type="button" className="btn-icon" title={dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'} onClick={onToggleDark}>
          {dark ? <Sun size={15} /> : <Moon size={15} />}
          <span>{dark ? 'Modo claro' : 'Modo oscuro'}</span>
        </button>
        <button type="button" className="btn-icon btn-primary" onClick={onClose}>
          <MapIcon size={15} />
          <span>Volver al mapa</span>
        </button>
      </div>
      <p className="globe-hint">Arrástrala para girarla</p>
    </section>
  );
}
