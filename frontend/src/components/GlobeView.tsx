import { useEffect, useRef, useState } from 'react';
import { Map as MapIcon, Moon, Pause, Play, Sun } from 'lucide-react';
import * as THREE from 'three';
import { getHouseImage } from '../utils/houseIcon';
import type { VisionMode } from '../utils/riskLevels';
import { continueRing, getGlobePalette, paintEarth, toSphere, TURN_SECONDS, type Ring } from '../utils/globe';

interface GlobeViewProps {
  vision: VisionMode;
  dark: boolean;
  onToggleDark: () => void;
  onClose: () => void;
}

const FOV = 32;
const AXIS_TILT = THREE.MathUtils.degToRad(23.4);
/** Centro del territorio del reto: latitud y longitud. */
const TERRITORY = { lat: 10.98, lng: -74.8 };
/** Empieza con el territorio a la vista, un poco a la izquierda. */
const START_TURN = -0.75;

export default function GlobeView({ vision, dark, onToggleDark, onClose }: GlobeViewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLButtonElement>(null);
  const earthRef = useRef<{ canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; stars: THREE.Points } | null>(null);
  const [land, setLand] = useState<Ring[][] | null>(null);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    let current = true;
    fetch('/data/continentes.json')
      .then((res) => (res.ok ? (res.json() as Promise<Ring[][]>) : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((polygons) => current && setLand(polygons.map((rings) => rings.map(continueRing))))
      .catch(() => current && setError('No se pudieron cargar los continentes.'));
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setError('Este equipo no puede mostrar gráficos 3D. El mapa sigue funcionando.');
      return;
    }
    stage.prepend(renderer.domElement);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-3, 2, 4);
    scene.add(sun);

    const canvas = document.createElement('canvas');
    canvas.width = 4096;
    canvas.height = 2048;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    // `view` es lo que gira la persona; dentro, el eje inclinado; dentro, la Tierra que rota
    const view = new THREE.Group();
    const axis = new THREE.Group();
    axis.rotation.z = -AXIS_TILT;
    const sphere = new THREE.SphereGeometry(1, 96, 64);
    const surface = new THREE.MeshStandardMaterial({ map: texture, roughness: 1 });
    const earth = new THREE.Mesh(sphere, surface);
    earth.rotation.y = START_TURN;
    scene.add(view.add(axis.add(earth)));

    const glow = new THREE.MeshBasicMaterial({ color: 0x8fc7ee, transparent: true, opacity: 0.25, side: THREE.BackSide });
    const halo = new THREE.Mesh(sphere, glow);
    halo.scale.setScalar(1.03);
    scene.add(halo);

    const spots = new Float32Array(900 * 3);
    for (let i = 0; i < spots.length; i += 3) {
      const spot = new THREE.Vector3().randomDirection().multiplyScalar(30);
      spot.toArray(spots, i);
    }
    const sky = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(spots, 3));
    const starLook = new THREE.PointsMaterial({ color: 0xdbe9ff, size: 1.6, sizeAttenuation: false });
    const stars = new THREE.Points(sky, starLook);
    scene.add(stars);
    earthRef.current = { canvas, texture, stars };

    const territory = new THREE.Vector3(...toSphere(TERRITORY.lat, TERRITORY.lng));
    const spot = new THREE.Vector3();
    const toCamera = new THREE.Vector3();
    const draw = () => {
      renderer.render(scene, camera);
      const marker = markerRef.current;
      if (!marker) return;
      earth.localToWorld(spot.copy(territory));
      // De frente si la superficie mira a la cámara; detrás, la marca se esconde
      const facing = toCamera.copy(camera.position).sub(spot).normalize().dot(spot);
      marker.classList.toggle('is-behind', facing < 0.08);
      spot.project(camera);
      marker.style.transform = `translate(${((spot.x + 1) / 2) * stage.clientWidth}px, ${((1 - spot.y) / 2) * stage.clientHeight}px)`;
    };

    const resize = () => {
      const { clientWidth: width, clientHeight: height } = stage;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      const half = THREE.MathUtils.degToRad(FOV / 2);
      const narrow = Math.min(half, Math.atan(Math.tan(half) * camera.aspect));
      camera.position.z = 1.28 / Math.sin(narrow);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();

    let grabbed: number | null = null;
    const grab = (e: PointerEvent) => {
      if (grabbed !== null) return;
      grabbed = e.pointerId;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const drag = (e: PointerEvent) => {
      if (e.pointerId !== grabbed) return;
      earth.rotation.y += e.movementX * 0.005;
      view.rotation.x = THREE.MathUtils.clamp(view.rotation.x + e.movementY * 0.005, -1, 1);
    };
    const release = (e: PointerEvent) => {
      if (e.pointerId === grabbed) grabbed = null;
    };
    const surfaceEl = renderer.domElement;
    surfaceEl.addEventListener('pointerdown', grab);
    surfaceEl.addEventListener('pointermove', drag);
    surfaceEl.addEventListener('lostpointercapture', release);

    let last: number | null = null;
    renderer.setAnimationLoop((now) => {
      // Va por tiempo y no por cuadro: dura lo mismo en cualquier equipo
      const seconds = last === null ? 0 : Math.min((now - last) / 1000, 0.25);
      last = now;
      if (grabbed === null && !pausedRef.current) {
        earth.rotation.y = (earth.rotation.y + (seconds * Math.PI * 2) / TURN_SECONDS) % (Math.PI * 2);
      }
      view.updateMatrixWorld();
      draw();
    });

    return () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      earthRef.current = null;
      for (const item of [texture, sphere, surface, glow, sky, starLook]) item.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      surfaceEl.remove();
    };
  }, []);

  // Cambiar de tema solo vuelve a pintar la superficie: el giro no se interrumpe
  useEffect(() => {
    const earth = earthRef.current;
    if (!earth) return;
    paintEarth(earth.canvas, land ?? [], getGlobePalette(vision, dark));
    earth.texture.needsUpdate = true;
    earth.stars.visible = dark;
  }, [land, vision, dark]);

  const palette = getGlobePalette(vision, dark);
  return (
    <section className="globe-view" aria-label="Globo terráqueo en 3D" style={{ background: palette.background }}>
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
