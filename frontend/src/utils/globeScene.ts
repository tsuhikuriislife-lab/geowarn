import * as THREE from 'three';
import { facingAngles, getLandColors, LAND_STEPS, loadMask, shortestTurn, toSphere, TURN_SECONDS, type GlobePalette } from './globe';

export type GlobePhase = 'closed' | 'opening' | 'open' | 'closing';

export interface GlobeScene {
  /** Muestra el globo alejándose del mapa, o vuelve al mapa acercándose. */
  setOpen: (open: boolean) => void;
  setPalette: (palette: GlobePalette) => void;
  setPaused: (paused: boolean) => void;
  dispose: () => void;
}

interface GlobeOptions {
  stage: HTMLElement;
  marker: HTMLElement;
  onPhase: (phase: GlobePhase) => void;
  /** 0: solo se ve el mapa; 1: solo el globo. */
  onBlend: (amount: number) => void;
  onError: (message: string) => void;
}

const FOV = 32;
const AXIS_TILT = THREE.MathUtils.degToRad(5);
/** Centro del territorio del reto. */
const TERRITORY = { lat: 10.98, lng: -74.8 };
const FACING = facingAngles(TERRITORY.lat, TERRITORY.lng);
const NEAR_DISTANCE = 1.3;
const FADE_MS = 400;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => {
  const t = clamp01(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
/** Color tal cual, sin conversiones: el sombreador trabaja con los mismos valores que el CSS. */
const rawColor = (css: string) => new THREE.Color().setStyle(css, THREE.LinearSRGBColorSpace);

const VERTEX = `
varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
void main() {
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vView = normalize(-p.xyz);
  gl_Position = projectionMatrix * p;
}`;
// La máscara dice qué es tierra (rojo), costa (verde) y cuadrícula (azul); los colores van aparte
const EARTH = `
uniform sampler2D mask; uniform vec3 land[${LAND_STEPS}]; uniform vec3 ocean; uniform vec3 coast; uniform float grid; uniform float shown;
varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
void main() {
  vec3 m = texture2D(mask, vec2(vUv.x, 1.0 - vUv.y)).rgb * shown;
  float t = clamp(1.0 - vUv.y, 0.0, 1.0) * float(${LAND_STEPS - 1});
  int i = min(int(t), ${LAND_STEPS - 2});
  vec3 color = mix(ocean, mix(land[i], land[i + 1], t - float(i)), m.r);
  color = mix(color, coast, m.g);
  color = mix(color, vec3(1.0), m.b * grid);
  vec3 n = normalize(vNormal);
  float light = 0.58 + 0.5 * max(dot(n, normalize(vec3(-0.5, 0.45, 0.8))), 0.0);
  float rim = pow(1.0 - max(dot(n, vView), 0.0), 3.0);
  gl_FragColor = vec4(color * light + vec3(0.35, 0.55, 0.7) * rim * 0.35, 1.0);
}`;
const HALO = `
varying vec3 vNormal; varying vec3 vView;
void main() {
  float d = abs(dot(normalize(vNormal), vView));
  gl_FragColor = vec4(0.45, 0.7, 0.92, 0.45 * smoothstep(0.0, 0.4, d));
}`;

/** Se crea una vez y se reutiliza: abrir y cerrar no vuelve a construir nada. */
export function createGlobeScene({ stage, marker, onPhase, onBlend, onError }: GlobeOptions): GlobeScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const el = renderer.domElement;
  stage.prepend(el);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 60);

  const texture = new THREE.Texture();
  texture.flipY = false;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const uniforms = {
    mask: { value: texture },
    land: { value: Array.from({ length: LAND_STEPS }, () => new THREE.Color()) },
    ocean: { value: new THREE.Color() },
    coast: { value: new THREE.Color() },
    grid: { value: 0 },
    shown: { value: 0 },
  };
  const sphere = new THREE.SphereGeometry(1, 96, 64);
  const surface = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: EARTH });
  const glow = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: HALO, side: THREE.BackSide, transparent: true, depthWrite: false });

  // `view` es lo que gira la persona; dentro, el eje inclinado; dentro, la Tierra que rota
  const view = new THREE.Group();
  const axis = new THREE.Group();
  const earth = new THREE.Mesh(sphere, surface);
  scene.add(view.add(axis.add(earth)));
  const halo = new THREE.Mesh(sphere, glow);
  halo.scale.setScalar(1.08);
  scene.add(halo);

  const points = new Float32Array(900 * 3);
  for (let i = 0; i < points.length; i += 3) new THREE.Vector3().randomDirection().multiplyScalar(30).toArray(points, i);
  const sky = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(points, 3));
  const starLook = new THREE.PointsMaterial({ color: 0xdbe9ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0 });
  scene.add(new THREE.Points(sky, starLook));

  // ---- Colores ----
  let palette: GlobePalette | null = null;
  let recolor: ((amount: number) => void) | null = null;
  let recolorMs = 0;
  const setPalette = (next: GlobePalette) => {
    if (next === palette) return;
    const targets: Array<[THREE.Color, THREE.Color, THREE.Color]> = [
      [uniforms.ocean.value, uniforms.ocean.value.clone(), rawColor(next.ocean)],
      [uniforms.coast.value, uniforms.coast.value.clone(), rawColor(next.coast)],
      ...getLandColors(next.land).map((css, i): [THREE.Color, THREE.Color, THREE.Color] => {
        const color = uniforms.land.value[i];
        return [color, color.clone(), rawColor(css)];
      }),
    ];
    const [gridFrom, starsFrom] = [uniforms.grid.value, starLook.opacity];
    const apply = (amount: number) => {
      for (const [color, from, to] of targets) color.lerpColors(from, to, amount);
      uniforms.grid.value = THREE.MathUtils.lerp(gridFrom, next.grid, amount);
      starLook.opacity = THREE.MathUtils.lerp(starsFrom, next.stars ? 1 : 0, amount);
    };
    const first = palette === null;
    palette = next;
    if (first || phase === 'closed') {
      recolor = null;
      apply(1);
    } else {
      recolor = apply;
      recolorMs = 0;
    }
  };

  // ---- Posición ----
  let phase: GlobePhase = 'closed';
  let paused = false;
  let farDistance = 4;
  let distance = NEAR_DISTANCE;
  let spin = FACING.spin;
  let pitch = FACING.pitch;
  let tilt = 0;
  let blend = 0;
  let move: { ms: number; total: number; apply: (p: number) => void; end: GlobePhase } | null = null;

  const setPhase = (next: GlobePhase) => {
    phase = next;
    onPhase(next);
  };

  const spot = new THREE.Vector3();
  const toCamera = new THREE.Vector3();
  const territory = new THREE.Vector3(...toSphere(TERRITORY.lat, TERRITORY.lng));
  const draw = () => {
    earth.rotation.y = spin;
    view.rotation.x = pitch;
    axis.rotation.z = -tilt;
    camera.position.z = distance;
    renderer.render(scene, camera);
    earth.localToWorld(spot.copy(territory));
    // De frente si la superficie mira a la cámara; detrás, la marca se esconde
    const facing = toCamera.copy(camera.position).sub(spot).normalize().dot(spot);
    marker.classList.toggle('is-behind', phase !== 'open' || facing < 0.08);
    spot.project(camera);
    marker.style.transform = `translate(${((spot.x + 1) / 2) * stage.clientWidth}px, ${((1 - spot.y) / 2) * stage.clientHeight}px)`;
  };

  let sized = '';
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height || sized === `${width}x${height}`) return;
    sized = `${width}x${height}`;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    const half = THREE.MathUtils.degToRad(FOV / 2);
    farDistance = 1.28 / Math.sin(Math.min(half, Math.atan(Math.tan(half) * camera.aspect)));
    camera.updateProjectionMatrix();
    if (phase === 'open') distance = farDistance;
    draw();
  };
  const observer = new ResizeObserver(() => {
    if (phase !== 'closed') resize();
  });
  observer.observe(stage);

  // ---- Arrastre ----
  let grabbed: number | null = null;
  el.addEventListener('pointerdown', (e) => {
    if (grabbed !== null || phase !== 'open') return;
    grabbed = e.pointerId;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== grabbed || phase !== 'open') return;
    spin += e.movementX * 0.005;
    pitch = THREE.MathUtils.clamp(pitch + e.movementY * 0.005, -1, 1);
  });
  el.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === grabbed) grabbed = null;
  });

  // ---- Animación ----
  let last = 0;
  const tick = (now: number) => {
    // Va por tiempo, no por cuadro; un tropiezo del equipo no produce saltos
    const ms = last ? Math.min(now - last, 50) : 0;
    last = now;
    if (recolor) {
      recolorMs += ms;
      recolor(ease(recolorMs / FADE_MS));
      if (recolorMs >= FADE_MS) recolor = null;
    }
    if (texture.image && uniforms.shown.value < 1) uniforms.shown.value = clamp01(uniforms.shown.value + ms / FADE_MS);
    if (move) {
      const current = move;
      current.ms += ms;
      const progress = clamp01(current.ms / current.total);
      current.apply(progress);
      onBlend(blend);
      if (progress === 1) {
        move = null;
        setPhase(current.end);
      }
    } else if (grabbed === null && !paused) {
      spin += (ms / 1000) * ((Math.PI * 2) / TURN_SECONDS);
    }
    draw();
    if (phase === 'closed') stop();
  };
  const start = () => {
    last = 0;
    renderer.setAnimationLoop(tick);
  };
  const stop = () => renderer.setAnimationLoop(null);

  const setOpen = (open: boolean) => {
    if (open === (phase === 'open' || phase === 'opening')) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (open && phase === 'closed') {
      resize();
      ({ spin, pitch } = FACING);
      tilt = 0;
      distance = still ? farDistance : NEAR_DISTANCE;
      start();
    }
    const from = { distance, spin, pitch, tilt, blend };
    const turn = shortestTurn(spin, FACING.spin);
    // Acercarse multiplicando la altura, no restándola: así la velocidad se siente pareja
    const zoom = (to: number, amount: number) => {
      distance = 1 + (from.distance - 1) * ((to - 1) / (from.distance - 1)) ** amount;
    };
    const { lerp } = THREE.MathUtils;
    if (still) {
      move = { ms: 0, total: 250, end: open ? 'open' : 'closed', apply: (p) => {
        if (open) distance = farDistance;
        blend = lerp(from.blend, open ? 1 : 0, p);
      } };
    } else if (open) {
      move = { ms: 0, total: 2000, end: 'open', apply: (p) => {
        blend = lerp(from.blend, 1, ease(p / 0.3));
        zoom(farDistance, ease(p));
        pitch = lerp(from.pitch, 0, ease((p - 0.2) / 0.8));
        tilt = lerp(from.tilt, AXIS_TILT, ease((p - 0.2) / 0.8));
      } };
    } else {
      move = { ms: 0, total: 1900 + (600 * Math.abs(turn)) / Math.PI, end: 'closed', apply: (p) => {
        const aim = ease(p / 0.7);
        spin = from.spin + turn * aim;
        pitch = lerp(from.pitch, FACING.pitch, aim);
        tilt = lerp(from.tilt, 0, aim);
        zoom(NEAR_DISTANCE, ease((p - 0.15) / 0.85));
        blend = lerp(from.blend, 0, ease((p - 0.7) / 0.3));
      } };
    }
    setPhase(open ? 'opening' : 'closing');
  };

  // ---- Mapamundi: se pinta una vez, en un proceso aparte si el navegador lo permite ----
  let disposed = false;
  let worker: Worker | null = null;
  const useMask = (mask: TexImageSource | null) => {
    if (disposed) return;
    worker?.terminate();
    if (!mask) {
      onError('No se pudieron cargar los continentes.');
      return;
    }
    texture.image = mask;
    texture.needsUpdate = true;
    renderer.initTexture(texture);
    if (phase === 'closed') {
      uniforms.shown.value = 1;
      resize();
      draw();
    }
  };
  const paintHere = () => loadMask().then(useMask, () => useMask(null));
  if (typeof OffscreenCanvas === 'undefined') void paintHere();
  else {
    worker = new Worker(new URL('./globe.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<ImageBitmap | null>) => useMask(e.data);
    worker.onerror = () => void paintHere();
  }

  return {
    setOpen,
    setPalette,
    setPaused: (next) => {
      paused = next;
    },
    dispose: () => {
      disposed = true;
      stop();
      worker?.terminate();
      observer.disconnect();
      for (const item of [texture, sphere, surface, glow, sky, starLook]) item.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
      onBlend(0);
      onPhase('closed');
    },
  };
}
