import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type RoleId = 'asalto' | 'explorador' | 'tirador' | 'ingeniero';
type BuildType = 'wall' | 'ramp';

interface RoleConfig {
  id: RoleId;
  name: string;
  desc: string;
  speed: number;
  maxHp: number;
  damage: number;
  fireRateMs: number;
  wallCost: number;
  rampCost: number;
  zoomFov: number;
  color: string;
  gunColor: string;
  gunLen: number;
  hasScope: boolean;
}

const ROLES: Record<RoleId, RoleConfig> = {
  asalto: {
    id: 'asalto',
    name: 'Asalto',
    desc: 'Fusil equilibrado · Vida media',
    speed: 11,
    maxHp: 100,
    damage: 25,
    fireRateMs: 135,
    wallCost: 20,
    rampCost: 25,
    zoomFov: 50,
    color: '#3b82f6',
    gunColor: '#334155',
    gunLen: 0.72,
    hasScope: false,
  },
  explorador: {
    id: 'explorador',
    name: 'Explorador',
    desc: 'Subfusil rápido · Alta velocidad',
    speed: 15,
    maxHp: 85,
    damage: 18,
    fireRateMs: 85,
    wallCost: 20,
    rampCost: 25,
    zoomFov: 56,
    color: '#10b981',
    gunColor: '#065f46',
    gunLen: 0.54,
    hasScope: false,
  },
  tirador: {
    id: 'tirador',
    name: 'Tirador',
    desc: 'Rifle de precisión · Mira telescópica',
    speed: 9.2,
    maxHp: 90,
    damage: 65,
    fireRateMs: 500,
    wallCost: 25,
    rampCost: 30,
    zoomFov: 24,
    color: '#f59e0b',
    gunColor: '#27272a',
    gunLen: 0.98,
    hasScope: true,
  },
  ingeniero: {
    id: 'ingeniero',
    name: 'Ingeniero',
    desc: 'Más vida · Muros y rampas baratos',
    speed: 10,
    maxHp: 135,
    damage: 32,
    fireRateMs: 290,
    wallCost: 10,
    rampCost: 12,
    zoomFov: 54,
    color: '#ef4444',
    gunColor: '#7f1d1d',
    gunLen: 0.62,
    hasScope: false,
  },
};

// Audio procedural
let audioCtx: AudioContext | null = null;
function ensureAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
}
function playTone(freqStart: number, freqEnd: number, duration: number, type: OscillatorType = 'square', vol = 0.08) {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + duration);
}

// Generador de mapas PBR procedurales (Color + Bump + Roughness)
function makePbrBrickSet(base: string, mortar: string, isNightMode: boolean) {
  const s = 128;
  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  const cEmissive = document.createElement('canvas');
  [cMap, cBump, cRough, cEmissive].forEach((cv) => { cv.width = s; cv.height = s; });

  const ctx = cMap.getContext('2d')!;
  const bCtx = cBump.getContext('2d')!;
  const rCtx = cRough.getContext('2d')!;
  const eCtx = cEmissive.getContext('2d')!;

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, s, s);
  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, s, s);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, s, s);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, s, s);

  // Ladrillos con relieve real en BumpMap y variación tonal
  for (let y = 0; y < s; y += 16) {
    ctx.fillStyle = mortar;
    ctx.fillRect(0, y, s, 2);
    bCtx.fillStyle = '#303030';
    bCtx.fillRect(0, y, s, 2);
    const off = (y / 16) % 2 === 0 ? 0 : 16;
    for (let x = off; x < s; x += 32) {
      ctx.fillStyle = mortar;
      ctx.fillRect(x, y, 2, 16);
      bCtx.fillStyle = '#303030';
      bCtx.fillRect(x, y, 2, 16);
      const shade = ((x + y) % 64 === 0) ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
      ctx.fillStyle = shade;
      ctx.fillRect(x + 2, y + 2, 30, 14);
    }
  }

  // Suciedad suave en la parte baja
  const grad = ctx.createLinearGradient(0, s - 28, 0, s);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, s - 28, s, 28);

  // Ventanas PBR con reflejo liso (baja rugosidad) y emisión cálida
  const wins: [number, number][] = [[14, 18], [52, 18], [90, 18], [14, 58], [52, 58], [90, 58]];
  for (let i = 0; i < wins.length; i++) {
    const [wx, wy] = wins[i];
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(wx - 3, wy - 3, 26, 26);
    bCtx.fillStyle = '#ffffff';
    bCtx.fillRect(wx - 3, wy - 3, 26, 26);
    bCtx.fillStyle = '#181818';
    bCtx.fillRect(wx, wy, 20, 20);

    const lit = isNightMode ? (i % 2 === 0) : (i % 4 === 0);
    ctx.fillStyle = lit ? '#fde047' : '#38bdf8';
    ctx.fillRect(wx, wy, 20, 20);
    const glassGrad = ctx.createLinearGradient(wx, wy, wx + 20, wy + 20);
    glassGrad.addColorStop(0, 'rgba(255,255,255,0.45)');
    glassGrad.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = glassGrad;
    ctx.fillRect(wx, wy, 20, 20);

    rCtx.fillStyle = '#181818'; // vidrio brillante
    rCtx.fillRect(wx, wy, 20, 20);

    if (lit) {
      eCtx.fillStyle = '#facc15';
      eCtx.fillRect(wx, wy, 20, 20);
    }

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(wx + 9, wy, 2, 20);
    ctx.fillRect(wx, wy + 9, 20, 2);
  }

  // Puerta metálica
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(50, 92, 28, 36);
  ctx.fillStyle = '#334155';
  ctx.fillRect(53, 95, 22, 33);
  rCtx.fillStyle = '#555555';
  rCtx.fillRect(53, 95, 22, 33);

  const toTex = (cv: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return {
    map: toTex(cMap, true),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
    emissiveMap: toTex(cEmissive, true),
  };
}

function makePbrSurface(kind: 'road' | 'grass' | 'sidewalk' | 'wood' | 'roof') {
  const s = 128;
  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  [cMap, cBump, cRough].forEach((cv) => { cv.width = s; cv.height = s; });
  const ctx = cMap.getContext('2d')!;
  const bCtx = cBump.getContext('2d')!;
  const rCtx = cRough.getContext('2d')!;

  if (kind === 'road') {
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, 0, s, s);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = '#999999';
    rCtx.fillRect(0, 0, s, s);
    for (let i = 0; i < 650; i++) {
      const px = (i * 37) % s;
      const py = (i * 73) % s;
      ctx.fillStyle = i % 2 === 0 ? '#374151' : '#111827';
      ctx.fillRect(px, py, 2, 2);
      bCtx.fillStyle = i % 2 === 0 ? '#b0b0b0' : '#404040';
      bCtx.fillRect(px, py, 2, 2);
      // Manchas levemente húmedas que reflejan la luz PBR
      if (i % 9 === 0) {
        rCtx.fillStyle = '#383838';
        rCtx.fillRect(px, py, 10, 8);
      }
    }
    ctx.fillStyle = '#eab308';
    ctx.fillRect(60, 10, 8, 34);
    ctx.fillRect(60, 74, 8, 34);
  } else if (kind === 'grass') {
    ctx.fillStyle = '#166534';
    ctx.fillRect(0, 0, s, s);
    bCtx.fillStyle = '#707070';
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = '#dcdcdc';
    rCtx.fillRect(0, 0, s, s);
    for (let i = 0; i < 550; i++) {
      const px = (i * 29) % s;
      const py = (i * 53) % s;
      ctx.fillStyle = i % 3 === 0 ? '#22c55e' : '#14532d';
      ctx.fillRect(px, py, 3, 5);
      bCtx.fillStyle = i % 2 === 0 ? '#d8d8d8' : '#303030';
      bCtx.fillRect(px, py, 2, 4);
    }
  } else if (kind === 'sidewalk') {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, s, s);
    bCtx.fillStyle = '#c8c8c8';
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = '#b8b8b8';
    rCtx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#64748b';
    bCtx.fillStyle = '#202020';
    for (let g = 0; g < s; g += 32) {
      ctx.fillRect(0, g, s, 2);
      ctx.fillRect(g, 0, 2, s);
      bCtx.fillRect(0, g, s, 2);
      bCtx.fillRect(g, 0, 2, s);
    }
  } else if (kind === 'roof') {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, s, s);
    bCtx.fillStyle = '#707070';
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = '#707070';
    rCtx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 8) {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(0, y, s, 4);
      bCtx.fillStyle = '#f0f0f0';
      bCtx.fillRect(0, y, s, 4);
    }
  } else {
    ctx.fillStyle = '#92400e';
    ctx.fillRect(0, 0, s, s);
    bCtx.fillStyle = '#909090';
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = '#b5b5b5';
    rCtx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(0, y, s, 3);
      bCtx.fillStyle = '#202020';
      bCtx.fillRect(0, y, s, 3);
    }
  }

  const toTex = (cv: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return {
    map: toTex(cMap, true),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
  };
}

// Renderer con ToneMapping cinematográfico ACES + sombras suaves PCFSoftShadowMap + HDRI (PMREM)
const scene = new THREE.Scene();
let isNight = false;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// Entorno tipo HDRI procedural (reflejos PBR reales sin descargar archivos de 20MB)
const pmrem = new THREE.PMREMGenerator(renderer);
const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
scene.environment = envRT.texture;
scene.background = new THREE.Color('#7cc4fa');
scene.fog = new THREE.FogExp2('#a7d8fb', 0.0095);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 260);
scene.add(camera);

// Post-procesado con Bloom suave (las luces, ventanas y fogonazos brillan de verdad)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.32,
  0.55,
  0.88
);
composer.addPass(bloomPass);

// Luces suaves y sombras de alta calidad
const hemiLight = new THREE.HemisphereLight('#dbeafe', '#334155', 0.7);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#fff7ed', 2.2);
sunLight.position.set(42, 68, 32);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 190;
sunLight.shadow.camera.left = -65;
sunLight.shadow.camera.right = 65;
sunLight.shadow.camera.top = 65;
sunLight.shadow.camera.bottom = -65;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// Luz suave pegada al fogonazo del arma
const muzzleLight = new THREE.PointLight('#fde047', 0, 12, 2);
camera.add(muzzleLight);
muzzleLight.position.set(0.3, -0.2, -1.2);

// Nubes suaves atmosféricas
const clouds: THREE.Mesh[] = [];
const cloudMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 1, metalness: 0 });
for (let i = 0; i < 14; i++) {
  const w = 14 + (i % 4) * 6;
  const d = 9 + (i % 3) * 5;
  const cloud = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, d), cloudMat);
  cloud.position.set((i - 7) * 20, 38 + (i % 3) * 5, ((i * 23) % 120) - 60);
  scene.add(cloud);
  clouds.push(cloud);
}

// Grupos
const mapGroup = new THREE.Group();
scene.add(mapGroup);
const buildsGroup = new THREE.Group();
scene.add(buildsGroup);

const roadPbr = makePbrSurface('road');
roadPbr.map.repeat.set(20, 20);
roadPbr.bumpMap.repeat.set(20, 20);
roadPbr.roughnessMap.repeat.set(20, 20);

const grassPbr = makePbrSurface('grass');
grassPbr.map.repeat.set(4, 4);
grassPbr.bumpMap.repeat.set(4, 4);
grassPbr.roughnessMap.repeat.set(4, 4);

const sidePbr = makePbrSurface('sidewalk');
sidePbr.map.repeat.set(2, 2);
sidePbr.bumpMap.repeat.set(2, 2);
const woodPbr = makePbrSurface('wood');
const roofPbr = makePbrSurface('roof');

const roadMat = new THREE.MeshStandardMaterial({
  map: roadPbr.map,
  bumpMap: roadPbr.bumpMap,
  bumpScale: 0.08,
  roughnessMap: roadPbr.roughnessMap,
  roughness: 0.85,
  metalness: 0.05,
});
const grassMat = new THREE.MeshStandardMaterial({
  map: grassPbr.map,
  bumpMap: grassPbr.bumpMap,
  bumpScale: 0.06,
  roughnessMap: grassPbr.roughnessMap,
  roughness: 0.95,
  metalness: 0,
});
const sidewalkMat = new THREE.MeshStandardMaterial({
  map: sidePbr.map,
  bumpMap: sidePbr.bumpMap,
  bumpScale: 0.05,
  roughness: 0.85,
  metalness: 0.02,
});
const wallMat = new THREE.MeshStandardMaterial({
  map: woodPbr.map,
  bumpMap: woodPbr.bumpMap,
  bumpScale: 0.1,
  roughness: 0.88,
  metalness: 0.02,
});
const roofMat = new THREE.MeshStandardMaterial({
  map: roofPbr.map,
  bumpMap: roofPbr.bumpMap,
  bumpScale: 0.08,
  roughness: 0.55,
  metalness: 0.35,
});

const housePalette: [string, string][] = [
  ['#b45309', '#78350f'],
  ['#a16207', '#713f12'],
  ['#0369a1', '#0c4a6e'],
  ['#9f1239', '#4c0519'],
  ['#475569', '#1e293b'],
  ['#0f766e', '#134e4a'],
];
const houseMaterials: THREE.MeshStandardMaterial[] = [];
for (let i = 0; i < housePalette.length; i++) {
  const set = makePbrBrickSet(housePalette[i][0], housePalette[i][1], false);
  houseMaterials.push(new THREE.MeshStandardMaterial({
    map: set.map,
    bumpMap: set.bumpMap,
    bumpScale: 0.14,
    roughnessMap: set.roughnessMap,
    emissive: new THREE.Color('#fef08a'),
    emissiveMap: set.emissiveMap,
    emissiveIntensity: 0.35,
    metalness: 0.12,
    roughness: 0.85,
  }));
}

const lampLights: THREE.PointLight[] = [];
const lampBulbs: THREE.MeshStandardMaterial[] = [];
const minimapHouses: { x: number; z: number; w: number; d: number }[] = [];
const minimapParks: { x: number; z: number; w: number; d: number }[] = [];
const minimapBuilds: { x: number; z: number }[] = [];
const colliders: THREE.Box3[] = [];
interface RampData { x: number; z: number; yaw: number; width: number; length: number; height: number; }
const ramps: RampData[] = [];

function addCollider(mesh: THREE.Object3D) {
  mesh.updateMatrixWorld(true);
  colliders.push(new THREE.Box3().setFromObject(mesh));
}

function addTree(x: number, z: number) {
  const trunk = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 2.9, 0.7),
    new THREE.MeshStandardMaterial({ color: '#713f12', roughness: 0.95 })
  );
  trunk.position.set(x, 1.45, z);
  trunk.castShadow = true;
  trunk.receiveShadow = true;

  const top1 = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 2.2, 3.2),
    new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.9 })
  );
  top1.position.set(x, 3.5, z);
  top1.castShadow = true;
  top1.receiveShadow = true;

  const top2 = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 1.5, 2.1),
    new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.9 })
  );
  top2.position.set(x, 5.0, z);
  top2.castShadow = true;
  mapGroup.add(trunk, top1, top2);
  addCollider(trunk);
}

function addLamp(x: number, z: number) {
  const poleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.75, roughness: 0.35 });
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 5.4, 0.24), poleMat);
  pole.position.set(x, 2.7, z);
  pole.castShadow = true;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.18, 0.18), poleMat);
  arm.position.set(x + 0.48, 5.3, z);

  const bulbMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: new THREE.Color('#fde047'),
    emissiveIntensity: isNight ? 2.8 : 0.4,
    roughness: 0.2,
  });
  lampBulbs.push(bulbMat);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.36), bulbMat);
  bulb.position.set(x + 0.82, 5.15, z);

  const pLight = new THREE.PointLight('#fde68a', isNight ? 18 : 1.5, 20, 1.6);
  pLight.position.set(x + 0.82, 4.8, z);
  lampLights.push(pLight);

  mapGroup.add(pole, arm, bulb, pLight);
}

function addCrate(x: number, z: number) {
  const c = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.55, 1.9), wallMat);
  c.position.set(x, 0.78, z);
  c.castShadow = true;
  c.receiveShadow = true;
  mapGroup.add(c);
  addCollider(c);
}

function addHouse(x: number, z: number, w: number, h: number, d: number, idx: number) {
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), houseMaterials[idx % houseMaterials.length]);
  body.position.set(x, h / 2, z);
  body.castShadow = true;
  body.receiveShadow = true;
  mapGroup.add(body);

  const base = new THREE.Mesh(new THREE.BoxGeometry(w + 1.5, 0.24, d + 1.5), sidewalkMat);
  base.position.set(x, 0.12, z);
  base.receiveShadow = true;
  mapGroup.add(base);

  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.55, d + 0.4), roofMat);
  parapet.position.set(x, h + 0.27, z);
  parapet.castShadow = true;
  parapet.receiveShadow = true;
  mapGroup.add(parapet);

  if (idx % 2 === 0) {
    const tank = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 1.35, 1.25),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45, metalness: 0.4 })
    );
    tank.position.set(x + w * 0.22, h + 1.2, z - d * 0.2);
    tank.castShadow = true;
    mapGroup.add(tank);
  }

  addCollider(body);
  minimapHouses.push({ x, z, w, d });
}

function clearMap() {
  while (mapGroup.children.length > 0) mapGroup.remove(mapGroup.children[0]);
  while (buildsGroup.children.length > 0) buildsGroup.remove(buildsGroup.children[0]);
  colliders.length = 0;
  ramps.length = 0;
  lampLights.length = 0;
  lampBulbs.length = 0;
  minimapHouses.length = 0;
  minimapParks.length = 0;
  minimapBuilds.length = 0;
}

function loadDefaultNeighborhood() {
  clearMap();
  const ground = new THREE.Mesh(new THREE.BoxGeometry(150, 1, 150), roadMat);
  ground.position.y = -0.5;
  ground.receiveShadow = true;
  mapGroup.add(ground);

  const park = new THREE.Mesh(new THREE.BoxGeometry(24, 0.22, 18), grassMat);
  park.position.set(0, 0.11, -6);
  park.receiveShadow = true;
  mapGroup.add(park);
  minimapParks.push({ x: 0, z: -6, w: 24, d: 18 });

  const court = new THREE.Mesh(
    new THREE.BoxGeometry(14, 0.06, 9),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.72, metalness: 0.08 })
  );
  court.position.set(0, 0.25, -6);
  court.receiveShadow = true;
  mapGroup.add(court);

  const lineMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
  const centerLine = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 9), lineMat);
  centerLine.position.set(0, 0.26, -6);
  mapGroup.add(centerLine);

  const houseCoords: [number, number, number, number, number][] = [
    [-22, -20, 9, 7.5, 8], [-11, -22, 7.5, 10, 7.5], [13, -22, 8.5, 8.5, 7.5], [24, -18, 8, 11, 8],
    [-24, -2, 8.5, 6.5, 9], [24, -2, 9, 7.5, 8], [-22, 15, 8, 8.5, 7.5], [-11, 18, 7.5, 6.5, 8],
    [12, 17, 8.5, 9.5, 7.5], [22, 15, 7.5, 7.5, 8], [0, -34, 15, 12, 8], [0, 32, 13, 8.5, 8],
  ];
  for (let i = 0; i < houseCoords.length; i++) {
    const [x, z, w, h, d] = houseCoords[i];
    addHouse(x, z, w, h, d, i);
  }
  [[-10, -13], [10, -13], [-10, 1], [10, 1]].forEach(([x, z]) => addTree(x, z));
  [[-15, -6], [15, -6], [-15, 10], [15, 10], [0, -24]].forEach(([x, z]) => addLamp(x, z));
  [[-5, 5], [5, 5], [-4, -15], [4, -15]].forEach(([x, z]) => addCrate(x, z));
}

// Importador GeoJSON real de OpenStreetMap
interface GeoFeature {
  type: string;
  properties?: Record<string, string | number | undefined>;
  geometry?: { type: string; coordinates: unknown; };
}
interface GeoJson { type: string; features?: GeoFeature[]; }

function parseOsmGeoJson(data: GeoJson): { buildings: number; roads: number; parks: number; spawn: THREE.Vector3 } {
  const features = data.features || [];
  let sumLat = 0, sumLon = 0, countPts = 0;
  function collectCoord(c: unknown) {
    if (!Array.isArray(c)) return;
    if (c.length >= 2 && typeof c[0] === 'number' && typeof c[1] === 'number') {
      sumLon += c[0]; sumLat += c[1]; countPts++;
    } else {
      for (let i = 0; i < c.length; i++) collectCoord(c[i]);
    }
  }
  for (let i = 0; i < features.length; i++) {
    if (features[i].geometry) collectCoord(features[i].geometry!.coordinates);
  }
  if (countPts === 0) return { buildings: 0, roads: 0, parks: 0, spawn: new THREE.Vector3(0, 1.75, 12) };

  const centerLon = sumLon / countPts;
  const centerLat = sumLat / countPts;
  const metersPerLat = 111320;
  const metersPerLon = 111320 * Math.cos((centerLat * Math.PI) / 180);
  function toXZ(lon: number, lat: number): [number, number] {
    return [(lon - centerLon) * metersPerLon, -(lat - centerLat) * metersPerLat];
  }

  clearMap();
  const baseGround = new THREE.Mesh(
    new THREE.BoxGeometry(900, 1, 900),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.92 })
  );
  baseGround.position.y = -0.5;
  baseGround.receiveShadow = true;
  mapGroup.add(baseGround);

  let buildings = 0, roads = 0, parks = 0;
  let spawn = new THREE.Vector3(0, 1.75, 0);
  let gotSpawn = false;

  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const props = f.properties || {};
    const geom = f.geometry;
    if (!geom) continue;

    if (props.building && (geom.type === 'Polygon' || geom.type === 'MultiPolygon')) {
      const rings = geom.type === 'Polygon' ? [geom.coordinates as number[][][]] : (geom.coordinates as number[][][][]);
      const levelsRaw = props['building:levels'];
      const levels = typeof levelsRaw === 'string' || typeof levelsRaw === 'number' ? Math.max(1, Math.min(8, Number(levelsRaw) || 2)) : (1 + (i % 3));
      const height = levels * 3.1;
      for (let r = 0; r < rings.length; r++) {
        const outer = rings[r][0];
        if (!outer || outer.length < 3) continue;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        const pts: THREE.Vector2[] = [];
        for (let p = 0; p < outer.length; p++) {
          const [x, z] = toXZ(outer[p][0], outer[p][1]);
          if (Math.abs(x) > 420 || Math.abs(z) > 420) continue;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
          pts.push(new THREE.Vector2(x, -z));
        }
        if (pts.length < 3 || maxX - minX < 1.2 || maxZ - minZ < 1.2) continue;
        const shape = new THREE.Shape(pts);
        const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geo, [roofMat, houseMaterials[buildings % houseMaterials.length]]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mapGroup.add(mesh);
        colliders.push(new THREE.Box3(new THREE.Vector3(minX, 0, minZ), new THREE.Vector3(maxX, height, maxZ)));
        minimapHouses.push({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, w: maxX - minX, d: maxZ - minZ });
        buildings++;
      }
      continue;
    }

    const isPark = props.leisure === 'park' || props.leisure === 'pitch' || props.landuse === 'grass' || props.landuse === 'recreation_ground';
    if (isPark && geom.type === 'Polygon') {
      const outer = (geom.coordinates as number[][][])[0];
      if (!outer || outer.length < 3) continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const pts: THREE.Vector2[] = [];
      for (let p = 0; p < outer.length; p++) {
        const [x, z] = toXZ(outer[p][0], outer[p][1]);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        pts.push(new THREE.Vector2(x, -z));
      }
      const geo = new THREE.ShapeGeometry(new THREE.Shape(pts));
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, grassMat);
      mesh.position.y = 0.08;
      mesh.receiveShadow = true;
      mapGroup.add(mesh);
      minimapParks.push({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, w: maxX - minX, d: maxZ - minZ });
      parks++;
      continue;
    }

    if (props.highway && geom.type === 'LineString') {
      const line = geom.coordinates as number[][];
      const hw = String(props.highway);
      const width = hw === 'primary' || hw === 'secondary' ? 9 : hw === 'residential' || hw === 'tertiary' ? 6.5 : 3.5;
      for (let p = 0; p < line.length - 1; p++) {
        const [x1, z1] = toXZ(line[p][0], line[p][1]);
        const [x2, z2] = toXZ(line[p + 1][0], line[p + 1][1]);
        if (Math.abs(x1) > 420 || Math.abs(z1) > 420) continue;
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.sqrt(dx * dx + dz * dz);
        if (len < 0.8) continue;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(width, 0.08, len + 0.4), roadMat);
        seg.position.set((x1 + x2) / 2, 0.04, (z1 + z2) / 2);
        seg.rotation.y = Math.atan2(dx, dz);
        seg.receiveShadow = true;
        mapGroup.add(seg);
        if (!gotSpawn && (hw === 'residential' || hw === 'tertiary' || hw === 'secondary')) {
          spawn = new THREE.Vector3((x1 + x2) / 2, 1.75, (z1 + z2) / 2);
          gotSpawn = true;
        }
      }
      roads++;
    }
  }
  return { buildings, roads, parks, spawn };
}

loadDefaultNeighborhood();

// Cargar modelo 3D real: public/models/hembrita1.glb
const gltfLoader = new GLTFLoader();
gltfLoader.load(
  '/models/hembrita1.glb',
  (gltf) => {
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const targetHeight = 1.9;
    const scaleFactor = size.y > 0 ? targetHeight / size.y : 1;
    model.scale.setScalar(scaleFactor);

    const scaledBox = new THREE.Box3().setFromObject(model);
    model.position.set(0, -scaledBox.min.y, 4);

    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });

    scene.add(model);
    console.log('Modelo hembrita1.glb cargado correctamente.');
  },
  undefined,
  (err) => {
    console.error('Error cargando hembrita1.glb:', err);
  }
);

function toggleDayNight() {
  isNight = !isNight;
  if (isNight) {
    scene.background = new THREE.Color('#090d16');
    scene.fog = new THREE.FogExp2('#0f172a', 0.012);
    hemiLight.intensity = 0.22;
    sunLight.intensity = 0.35;
    sunLight.color.set('#93c5fd');
    cloudMat.color.set('#1e293b');
    renderer.toneMappingExposure = 0.9;
    bloomPass.strength = 0.58;
  } else {
    scene.background = new THREE.Color('#7cc4fa');
    scene.fog = new THREE.FogExp2('#a7d8fb', 0.0095);
    hemiLight.intensity = 0.7;
    sunLight.intensity = 2.2;
    sunLight.color.set('#fff7ed');
    cloudMat.color.set('#f8fafc');
    renderer.toneMappingExposure = 1.05;
    bloomPass.strength = 0.32;
  }
  for (let i = 0; i < houseMaterials.length; i++) {
    houseMaterials[i].emissiveIntensity = isNight ? 1.8 : 0.35;
  }
  for (let i = 0; i < lampBulbs.length; i++) {
    lampBulbs[i].emissiveIntensity = isNight ? 2.8 : 0.4;
  }
  for (let i = 0; i < lampLights.length; i++) {
    lampLights[i].intensity = isNight ? 18 : 1.5;
  }
}

// Sistema de partículas 3D (chispas, humo y polvo al construir)
interface Particle { mesh: THREE.Mesh; vel: THREE.Vector3; ttl: number; maxTtl: number; gravity: number; }
const particles: Particle[] = [];
const particleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);

function spawnBurst(pos: THREE.Vector3, color: string, count: number, speed: number, gravity: number, ttl: number) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(particleGeo, mat.clone());
    m.position.copy(pos);
    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * speed,
      Math.random() * speed * 0.8 + 0.8,
      (Math.random() - 0.5) * speed
    );
    scene.add(m);
    particles.push({ mesh: m, vel, ttl, maxTtl: ttl, gravity });
  }
}

// Arma 3D PBR metálica
const gunGroup = new THREE.Group();
const muzzleFlash = new THREE.Mesh(
  new THREE.BoxGeometry(0.24, 0.24, 0.24),
  new THREE.MeshBasicMaterial({ color: '#fef08a' })
);
muzzleFlash.visible = false;
camera.add(gunGroup);

let recoil = 0;
let flashTimer = 0;
let bobTime = 0;

function rebuildGun(role: RoleConfig) {
  while (gunGroup.children.length > 0) gunGroup.remove(gunGroup.children[0]);
  const metal = new THREE.MeshStandardMaterial({ color: role.gunColor, metalness: 0.82, roughness: 0.28 });
  const accent = new THREE.MeshStandardMaterial({ color: role.color, metalness: 0.35, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.6, roughness: 0.4 });
  const skin = new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.78 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, role.gunLen), metal);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.05, role.gunLen * 0.55), accent);
  rail.position.set(0, 0.085, 0.05);
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.26), dark);
  barrel.position.set(0, 0.02, -role.gunLen / 2 - 0.1);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.12), dark);
  mag.position.set(0, -0.17, -0.02);
  mag.rotation.x = 0.2;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.11), dark);
  grip.position.set(0, -0.14, 0.2);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.24), skin);
  hand.position.set(0.04, -0.17, 0.28);

  if (role.hasScope) {
    const scope = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.34), metal);
    scope.position.set(0, 0.15, 0.02);
    gunGroup.add(scope);
  }
  muzzleFlash.position.set(0, 0.02, -role.gunLen / 2 - 0.28);
  gunGroup.add(body, rail, barrel, mag, grip, hand, muzzleFlash);
  gunGroup.position.set(0.32, -0.26, -0.5);
}

// Enemigos PBR con sombras suaves y barra de vida
interface EnemyBot {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  torsoMat: THREE.MeshStandardMaterial;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  hpBar: THREE.Mesh;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnAt: number;
  home: THREE.Vector3;
  patrolAngle: number;
  shootCooldown: number;
  walkPhase: number;
}
const enemies: EnemyBot[] = [];

function createEnemy(x: number, z: number) {
  const g = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.7 });
  const torsoMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.65 });
  const vestMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.4, roughness: 0.45 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 });

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.66, 0.66), skinMat);
  head.position.y = 1.9;
  head.castShadow = true;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 0.72), vestMat);
  cap.position.set(0, 2.24, 0.02);
  cap.castShadow = true;
  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.06), vestMat);
  eyeL.position.set(-0.15, 1.92, 0.34);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.15;

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.88, 0.46), torsoMat);
  torso.position.y = 1.15;
  torso.castShadow = true;
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.56, 0.5), vestMat);
  vest.position.y = 1.2;

  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.76, 0.28), torsoMat);
  armL.position.set(-0.56, 1.16, 0);
  armL.castShadow = true;
  const armR = armL.clone();
  armR.position.set(0.56, 1.16, 0.15);
  armR.rotation.x = -0.9;
  const eGun = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.62), vestMat);
  eGun.position.set(0.56, 1.28, 0.58);

  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.32), pantsMat);
  legL.position.set(-0.22, 0.36, 0);
  legL.castShadow = true;
  const legR = legL.clone();
  legR.position.set(0.22, 0.36, 0);

  const hpBg = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 0.06), new THREE.MeshBasicMaterial({ color: '#0f172a' }));
  hpBg.position.y = 2.65;
  const hpBar = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.09, 0.08), new THREE.MeshBasicMaterial({ color: '#ef4444' }));
  hpBar.position.y = 2.65;

  g.add(head, cap, eyeL, eyeR, torso, vest, armL, armR, eGun, legL, legR, hpBg, hpBar);
  g.position.set(x, 0, z);
  scene.add(g);

  enemies.push({
    group: g,
    hitMeshes: [head, cap, torso, vest, armL, armR, legL, legR],
    torsoMat,
    legL,
    legR,
    armL,
    armR,
    hpBar,
    hp: 100,
    maxHp: 100,
    alive: true,
    respawnAt: 0,
    home: new THREE.Vector3(x, 0, z),
    patrolAngle: Math.random() * Math.PI * 2,
    shootCooldown: 1 + Math.random() * 1.4,
    walkPhase: Math.random() * 10,
  });
}

function respawnEnemiesAround(center: THREE.Vector3) {
  for (let i = 0; i < enemies.length; i++) scene.remove(enemies[i].group);
  enemies.length = 0;
  const offsets: [number, number][] = [[-9, -13], [11, -12], [0, -21], [-16, 6], [16, 6]];
  for (let i = 0; i < offsets.length; i++) createEnemy(center.x + offsets[i][0], center.z + offsets[i][1]);
}

// Estado
let activeRole: RoleConfig = ROLES.asalto;
let started = false;
let dead = false;
let resources = 120;
let kills = 0;
let hp = activeRole.maxHp;
let lastShot = 0;
let isAiming = false;
let buildMode: BuildType = 'wall';
let yaw = 0;
let pitch = 0;
let velY = 0;
let onGround = true;
const eyeHeight = 1.75;
const spawnPoint = new THREE.Vector3(0, eyeHeight, 12);
const playerPos = spawnPoint.clone();
let mapStatus = 'Mapa PBR + sombras suaves + bloom (o carga tu .geojson)';
let hitmarkerTimer = 0;
let hurtFlash = 0;

respawnEnemiesAround(spawnPoint);

// Vista previa de construcción
const wallGhost = new THREE.Mesh(
  new THREE.BoxGeometry(4, 3.2, 0.6),
  new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.35 })
);
const rampGhost = new THREE.Mesh(
  new THREE.BoxGeometry(4, 0.35, 4.4),
  new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.35 })
);
wallGhost.visible = false;
rampGhost.visible = false;
scene.add(wallGhost, rampGhost);

function getBuildTransform() {
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
  const target = playerPos.clone().addScaledVector(dir, 4.5);
  const gx = Math.round(target.x / 2) * 2;
  const gz = Math.round(target.z / 2) * 2;
  const snappedYaw = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
  return { gx, gz, snappedYaw };
}

function placeBuild(type: BuildType) {
  if (!started || dead) return;
  const cost = type === 'wall' ? activeRole.wallCost : activeRole.rampCost;
  if (resources < cost) return;
  resources -= cost;
  buildMode = type;
  const { gx, gz, snappedYaw } = getBuildTransform();
  if (type === 'wall') {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3.2, 0.6), wallMat);
    wall.position.set(gx, 1.6, gz);
    wall.rotation.y = snappedYaw;
    wall.castShadow = true;
    wall.receiveShadow = true;
    buildsGroup.add(wall);
    addCollider(wall);
  } else {
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(4, 0.35, 4.4), wallMat);
    ramp.position.set(gx, 1.2, gz);
    ramp.rotation.order = 'YXZ';
    ramp.rotation.y = snappedYaw;
    ramp.rotation.x = 0.56;
    ramp.castShadow = true;
    ramp.receiveShadow = true;
    buildsGroup.add(ramp);
    ramps.push({ x: gx, z: gz, yaw: snappedYaw, width: 4, length: 4.4, height: 2.5 });
  }
  spawnBurst(new THREE.Vector3(gx, 1.2, gz), '#d97706', 12, 6, 12, 0.45);
  minimapBuilds.push({ x: gx, z: gz });
  playTone(170, 90, 0.09, 'triangle', 0.12);
}

// Trazadores
interface Tracer { mesh: THREE.Mesh; ttl: number; }
const tracers: Tracer[] = [];
function spawnTracer(start: THREE.Vector3, end: THREE.Vector3, color: string) {
  const dist = Math.max(0.2, start.distanceTo(end));
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.08, dist),
    new THREE.MeshBasicMaterial({ color })
  );
  beam.position.copy(start).lerp(end, 0.5);
  beam.lookAt(end);
  scene.add(beam);
  tracers.push({ mesh: beam, ttl: 0.08 });
}

// UI 100% createElement
const overlay = document.createElement('div');
overlay.style.cssText = 'position:fixed;inset:0;background:radial-gradient(circle at top,#1e3a8a,#0f172a 70%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:18px;z-index:20;';

const titleEl = document.createElement('h1');
titleEl.style.cssText = 'font-size:34px;letter-spacing:2px;margin:0;text-shadow:0 4px 0 #0c4a6e;';
titleEl.textContent = 'BARRIO 3D · PBR';

const mapWrap = document.createElement('div');
mapWrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:6px;';
const mapLabel = document.createElement('label');
mapLabel.style.cssText = 'background:#0284c7;color:#fff;padding:9px 16px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:700;border:2px solid #38bdf8;';
mapLabel.textContent = 'Cargar mapa real (.geojson / .json)';
const mapInput = document.createElement('input');
mapInput.type = 'file';
mapInput.accept = '.geojson,.json';
mapInput.style.display = 'none';
mapLabel.appendChild(mapInput);
const mapStatusEl = document.createElement('div');
mapStatusEl.style.cssText = 'font-size:12px;color:#cbd5e1;text-align:center;';
mapStatusEl.textContent = mapStatus;
mapWrap.appendChild(mapLabel);
mapWrap.appendChild(mapStatusEl);

const subEl = document.createElement('p');
subEl.style.cssText = 'opacity:.9;font-size:14px;margin:0;';
subEl.textContent = 'Elige tu personaje (sin poderes, pura táctica)';

const rolesContainer = document.createElement('div');
rolesContainer.style.cssText = 'display:grid;grid-template-columns:repeat(2,minmax(145px,200px));gap:10px;';
overlay.appendChild(titleEl);
overlay.appendChild(mapWrap);
overlay.appendChild(subEl);
overlay.appendChild(rolesContainer);
document.body.appendChild(overlay);

mapInput.addEventListener('change', async () => {
  const file = mapInput.files ? mapInput.files[0] : null;
  if (!file) return;
  try {
    const text = await file.text();
    const json = JSON.parse(text) as GeoJson;
    const stats = parseOsmGeoJson(json);
    spawnPoint.copy(stats.spawn);
    playerPos.copy(spawnPoint);
    respawnEnemiesAround(spawnPoint);
    mapStatus = 'Cargado: ' + file.name + ' (' + stats.buildings + ' casas, ' + stats.roads + ' calles, ' + stats.parks + ' parques)';
    mapStatusEl.textContent = mapStatus;
    mapStatusEl.style.color = '#4ade80';
  } catch {
    mapStatusEl.textContent = 'Error al leer. Exporta como GeoJSON desde overpass-turbo.eu.';
    mapStatusEl.style.color = '#f87171';
  }
});

// HUD
const hud = document.createElement('div');
hud.style.cssText = 'position:fixed;top:12px;left:12px;background:rgba(15,23,42,.82);padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.18);min-width:190px;display:none;z-index:10;';
const hudTitle = document.createElement('div');
hudTitle.style.cssText = 'font-weight:700;font-size:14px;margin-bottom:6px;';
const hpWrap = document.createElement('div');
hpWrap.style.cssText = 'height:10px;background:#334155;border-radius:5px;overflow:hidden;margin-bottom:4px;';
const hpFill = document.createElement('div');
hpFill.style.cssText = 'height:100%;background:#22c55e;width:100%;transition:width .1s;';
hpWrap.appendChild(hpFill);
const hudStats = document.createElement('div');
hudStats.style.cssText = 'font-size:12px;color:#e2e8f0;';
hud.appendChild(hudTitle);
hud.appendChild(hpWrap);
hud.appendChild(hudStats);
document.body.appendChild(hud);

const hotbar = document.createElement('div');
hotbar.style.cssText = 'position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,.78);padding:6px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.18);font-size:12px;color:#f8fafc;display:none;z-index:10;white-space:nowrap;';
hotbar.textContent = 'WASD Mover · Clic Disparo · Der. Mira · B Muro · R Rampa · Q Vista · N Día/Noche';
document.body.appendChild(hotbar);

// Minimapa
const minimap = document.createElement('canvas');
minimap.width = 132;
minimap.height = 132;
minimap.style.cssText = 'position:fixed;top:12px;right:12px;border-radius:10px;border:2px solid rgba(255,255,255,.35);background:rgba(15,23,42,.82);display:none;z-index:10;';
document.body.appendChild(minimap);
const mmCtx = minimap.getContext('2d')!;

function drawMinimap() {
  const w = minimap.width, h = minimap.height;
  mmCtx.clearRect(0, 0, w, h);
  mmCtx.fillStyle = '#0f172a';
  mmCtx.fillRect(0, 0, w, h);
  const scale = 1.45, cx = w / 2, cy = h / 2;
  mmCtx.fillStyle = '#15803d';
  for (let i = 0; i < minimapParks.length; i++) {
    const p = minimapParks[i];
    mmCtx.fillRect(cx + (p.x - playerPos.x - p.w / 2) * scale, cy + (p.z - playerPos.z - p.d / 2) * scale, p.w * scale, p.d * scale);
  }
  mmCtx.fillStyle = '#64748b';
  for (let i = 0; i < minimapHouses.length; i++) {
    const b = minimapHouses[i];
    mmCtx.fillRect(cx + (b.x - playerPos.x - b.w / 2) * scale, cy + (b.z - playerPos.z - b.d / 2) * scale, Math.max(2, b.w * scale), Math.max(2, b.d * scale));
  }
  mmCtx.fillStyle = '#f59e0b';
  for (let i = 0; i < minimapBuilds.length; i++) {
    const b = minimapBuilds[i];
    mmCtx.fillRect(cx + (b.x - playerPos.x) * scale - 2, cy + (b.z - playerPos.z) * scale - 2, 4, 4);
  }
  mmCtx.fillStyle = '#ef4444';
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.alive) continue;
    mmCtx.beginPath();
    mmCtx.arc(cx + (e.group.position.x - playerPos.x) * scale, cy + (e.group.position.z - playerPos.z) * scale, 3, 0, Math.PI * 2);
    mmCtx.fill();
  }
  mmCtx.save();
  mmCtx.translate(cx, cy);
  mmCtx.rotate(-yaw);
  mmCtx.fillStyle = '#38bdf8';
  mmCtx.beginPath();
  mmCtx.moveTo(0, -6);
  mmCtx.lineTo(4.5, 5);
  mmCtx.lineTo(-4.5, 5);
  mmCtx.closePath();
  mmCtx.fill();
  mmCtx.restore();
}

const crosshair = document.createElement('div');
crosshair.style.cssText = 'position:fixed;top:50%;left:50%;width:12px;height:12px;margin:-6px 0 0 -6px;border:2px solid #fff;border-radius:50%;pointer-events:none;display:none;z-index:10;';
document.body.appendChild(crosshair);

const hitmarker = document.createElement('div');
hitmarker.style.cssText = 'position:fixed;top:50%;left:50%;width:22px;height:22px;margin:-11px 0 0 -11px;border:2px solid #fde047;transform:rotate(45deg);pointer-events:none;display:none;z-index:11;';
document.body.appendChild(hitmarker);

const hurtOverlay = document.createElement('div');
hurtOverlay.style.cssText = 'position:fixed;inset:0;box-shadow:inset 0 0 90px rgba(220,38,38,0.85);pointer-events:none;opacity:0;z-index:9;';
document.body.appendChild(hurtOverlay);

const deadOverlay = document.createElement('div');
deadOverlay.style.cssText = 'position:fixed;inset:0;background:rgba(127,29,29,.8);display:none;flex-direction:column;align-items:center;justify-content:center;gap:12px;z-index:25;';
const deadTitle = document.createElement('h2');
deadTitle.style.cssText = 'font-size:28px;margin:0;';
deadTitle.textContent = 'ELIMINADO';
const respawnBtn = document.createElement('button');
respawnBtn.style.cssText = 'background:#fff;color:#0f172a;border:0;padding:12px 26px;border-radius:8px;font-weight:700;cursor:pointer;';
respawnBtn.textContent = 'Reaparecer';
deadOverlay.appendChild(deadTitle);
deadOverlay.appendChild(respawnBtn);
document.body.appendChild(deadOverlay);
respawnBtn.addEventListener('click', () => {
  dead = false;
  hp = activeRole.maxHp;
  playerPos.copy(spawnPoint);
  deadOverlay.style.display = 'none';
  if (!isTouch) renderer.domElement.requestPointerLock?.();
  updateHud();
});

// Controles táctiles
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const touchState = { moveX: 0, moveY: 0, lookId: -1, lastX: 0, lastY: 0 };
const mobileUi = document.createElement('div');
mobileUi.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none;z-index:15;';
if (isTouch) {
  const mMove = document.createElement('div');
  mMove.style.cssText = 'position:absolute;bottom:24px;left:24px;width:110px;height:110px;border-radius:50%;background:rgba(15,23,42,.45);border:2px solid rgba(255,255,255,.35);pointer-events:auto;';
  const mShoot = document.createElement('button');
  mShoot.textContent = 'DISP';
  mShoot.style.cssText = 'position:absolute;bottom:34px;right:24px;width:72px;height:72px;border-radius:50%;background:rgba(239,68,68,.85);color:#fff;border:2px solid #fff;font-weight:700;pointer-events:auto;';
  const mWall = document.createElement('button');
  mWall.textContent = 'Muro';
  mWall.style.cssText = 'position:absolute;bottom:118px;right:24px;padding:10px 14px;border-radius:8px;background:rgba(15,23,42,.78);color:#fff;border:1px solid #fff;pointer-events:auto;';
  const mRamp = document.createElement('button');
  mRamp.textContent = 'Rampa';
  mRamp.style.cssText = 'position:absolute;bottom:118px;right:96px;padding:10px 14px;border-radius:8px;background:rgba(15,23,42,.78);color:#fff;border:1px solid #fff;pointer-events:auto;';
  const mJump = document.createElement('button');
  mJump.textContent = 'Saltar';
  mJump.style.cssText = 'position:absolute;bottom:42px;right:108px;padding:12px 14px;border-radius:8px;background:rgba(15,23,42,.78);color:#fff;border:1px solid #fff;pointer-events:auto;';
  mobileUi.appendChild(mMove);
  mobileUi.appendChild(mShoot);
  mobileUi.appendChild(mWall);
  mobileUi.appendChild(mRamp);
  mobileUi.appendChild(mJump);
  document.body.appendChild(mobileUi);

  mMove.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    const rect = mMove.getBoundingClientRect();
    touchState.moveX = Math.max(-1, Math.min(1, (t.clientX - (rect.left + rect.width / 2)) / 40));
    touchState.moveY = Math.max(-1, Math.min(1, (t.clientY - (rect.top + rect.height / 2)) / 40));
  });
  mMove.addEventListener('touchend', () => { touchState.moveX = 0; touchState.moveY = 0; });
  mShoot.addEventListener('touchstart', (e) => { e.preventDefault(); shoot(); });
  mWall.addEventListener('touchstart', (e) => { e.preventDefault(); placeBuild('wall'); });
  mRamp.addEventListener('touchstart', (e) => { e.preventDefault(); placeBuild('ramp'); });
  mJump.addEventListener('touchstart', (e) => { e.preventDefault(); if (onGround) { velY = 9; onGround = false; } });

  renderer.domElement.addEventListener('touchstart', (e) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.clientX > window.innerWidth * 0.4 && touchState.lookId === -1) {
        touchState.lookId = t.identifier;
        touchState.lastX = t.clientX;
        touchState.lastY = t.clientY;
      }
    }
  });
  renderer.domElement.addEventListener('touchmove', (e) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === touchState.lookId) {
        yaw -= (t.clientX - touchState.lastX) * 0.005;
        pitch = Math.max(-1.25, Math.min(1.25, pitch - (t.clientY - touchState.lastY) * 0.005));
        touchState.lastX = t.clientX;
        touchState.lastY = t.clientY;
      }
    }
  });
  renderer.domElement.addEventListener('touchend', () => { touchState.lookId = -1; });
}

function updateHud() {
  hudTitle.textContent = activeRole.name + '  ·  Bajas: ' + kills;
  const pct = Math.max(0, Math.min(100, (hp / activeRole.maxHp) * 100));
  hpFill.style.width = pct + '%';
  hpFill.style.background = pct > 50 ? '#22c55e' : pct > 25 ? '#eab308' : '#ef4444';
  hudStats.textContent = 'Vida ' + Math.max(0, Math.ceil(hp)) + '/' + activeRole.maxHp + '  ·  Recursos ' + Math.floor(resources);
}

const roleIds: RoleId[] = ['asalto', 'explorador', 'tirador', 'ingeniero'];
for (let i = 0; i < roleIds.length; i++) {
  const r = ROLES[roleIds[i]];
  const btn = document.createElement('button');
  btn.style.cssText = 'background:#1e293b;border:2px solid ' + r.color + ';color:#fff;padding:12px;border-radius:10px;cursor:pointer;text-align:left;';
  const st = document.createElement('div');
  st.style.cssText = 'color:' + r.color + ';font-size:16px;font-weight:700;';
  st.textContent = r.name;
  const ds = document.createElement('div');
  ds.style.cssText = 'font-size:12px;opacity:.85;margin-top:4px;';
  ds.textContent = r.desc;
  btn.appendChild(st);
  btn.appendChild(ds);
  btn.onclick = () => {
    ensureAudio();
    activeRole = r;
    hp = r.maxHp;
    rebuildGun(r);
    started = true;
    overlay.style.display = 'none';
    hud.style.display = 'block';
    minimap.style.display = 'block';
    crosshair.style.display = 'block';
    if (isTouch) mobileUi.style.display = 'block';
    else hotbar.style.display = 'block';
    updateHud();
    if (!isTouch) renderer.domElement.requestPointerLock?.();
  };
  rolesContainer.appendChild(btn);
}

// Disparo con partículas y luz dinámica
const raycaster = new THREE.Raycaster();
function shoot() {
  if (!started || dead) return;
  const now = performance.now();
  if (now - lastShot < activeRole.fireRateMs) return;
  lastShot = now;
  ensureAudio();

  recoil = 0.14;
  flashTimer = 0.06;
  muzzleFlash.visible = true;
  muzzleLight.intensity = 10;
  playTone(activeRole.id === 'tirador' ? 420 : 280, 75, activeRole.id === 'tirador' ? 0.16 : 0.08, 'sawtooth', 0.07);

  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hitList: THREE.Mesh[] = [];
  for (let i = 0; i < enemies.length; i++) {
    if (enemies[i].alive) hitList.push.apply(hitList, enemies[i].hitMeshes);
  }
  const hits = raycaster.intersectObjects(hitList, false);

  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  const muzzleWorld = new THREE.Vector3();
  muzzleFlash.getWorldPosition(muzzleWorld);
  const end = hits.length > 0 ? hits[0].point : camera.position.clone().addScaledVector(forward, 55);
  spawnTracer(muzzleWorld, end, '#fde047');

  if (hits.length > 0) {
    spawnBurst(hits[0].point, '#fde047', 10, 7, 14, 0.32);
    const obj = hits[0].object as THREE.Mesh;
    const enemy = enemies.find((e) => e.alive && e.hitMeshes.indexOf(obj) !== -1);
    if (enemy) {
      enemy.hp -= activeRole.damage;
      hitmarkerTimer = 0.12;
      hitmarker.style.display = 'block';
      playTone(950, 1250, 0.05, 'sine', 0.07);
      enemy.torsoMat.color.set('#fef08a');
      setTimeout(() => { if (enemy.alive) enemy.torsoMat.color.set('#dc2626'); }, 90);
      enemy.hpBar.scale.x = Math.max(0.01, enemy.hp / enemy.maxHp);

      if (enemy.hp <= 0) {
        spawnBurst(enemy.group.position.clone().add(new THREE.Vector3(0, 1.3, 0)), '#ef4444', 18, 9, 15, 0.55);
        enemy.alive = false;
        enemy.group.visible = false;
        enemy.respawnAt = now + 4500;
        kills += 1;
        resources = Math.min(200, resources + 30);
        updateHud();
      }
    }
  }
}

function getSupportHeight(x: number, z: number): number {
  let maxH = 0;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const dx = x - r.x, dz = z - r.z;
    const cos = Math.cos(-r.yaw), sin = Math.sin(-r.yaw);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (Math.abs(lx) <= r.width / 2 + 0.3 && Math.abs(lz) <= r.length / 2 + 0.3) {
      const t = (r.length / 2 - lz) / r.length;
      const h = Math.max(0, Math.min(1, t)) * r.height;
      if (h > maxH) maxH = h;
    }
  }
  return maxH;
}

const keys: Record<string, boolean> = {};
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyB') placeBuild('wall');
  if (e.code === 'KeyR') placeBuild('ramp');
  if (e.code === 'KeyQ') buildMode = buildMode === 'wall' ? 'ramp' : 'wall';
  if (e.code === 'KeyN') toggleDayNight();
  if (e.code === 'Space' && onGround && started && !dead) { velY = 9; onGround = false; }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
renderer.domElement.addEventListener('click', () => {
  if (started && !dead && !isTouch && document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock?.();
  }
});
window.addEventListener('mousemove', (e) => {
  if (!started || dead || document.pointerLockElement !== renderer.domElement) return;
  yaw -= e.movementX * 0.0024;
  pitch = Math.max(-1.25, Math.min(1.25, pitch - e.movementY * 0.0024));
});
window.addEventListener('mousedown', (e) => {
  if (!started || dead || isTouch) return;
  if (e.button === 0) shoot();
  if (e.button === 2) isAiming = true;
});
window.addEventListener('mouseup', (e) => { if (e.button === 2) isAiming = false; });
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

function canStandAt(p: THREE.Vector3): boolean {
  const box = new THREE.Box3(
    new THREE.Vector3(p.x - 0.45, p.y - eyeHeight + 0.15, p.z - 0.45),
    new THREE.Vector3(p.x + 0.45, p.y + 0.1, p.z + 0.45)
  );
  for (let i = 0; i < colliders.length; i++) {
    if (box.intersectsBox(colliders[i])) return false;
  }
  return true;
}

let gpBuildCooldown = 0;
function readGamepad(dt: number) {
  const pads = navigator.getGamepads?.();
  const gp = pads ? pads[0] : null;
  if (!gp) return { mx: 0, mz: 0 };
  const dz = (v: number) => (Math.abs(v) > 0.18 ? v : 0);
  const mx = dz(gp.axes[0] || 0);
  const mz = -dz(gp.axes[1] || 0);
  yaw -= dz(gp.axes[2] || 0) * 2.2 * dt;
  pitch = Math.max(-1.25, Math.min(1.25, pitch - dz(gp.axes[3] || 0) * 1.8 * dt));
  if (gp.buttons[7] && gp.buttons[7].pressed) shoot();
  isAiming = !!(gp.buttons[6] && gp.buttons[6].pressed);
  if (gp.buttons[0] && gp.buttons[0].pressed && onGround) { velY = 9; onGround = false; }
  gpBuildCooldown = Math.max(0, gpBuildCooldown - dt);
  if (gpBuildCooldown <= 0) {
    if (gp.buttons[2] && gp.buttons[2].pressed) { placeBuild('wall'); gpBuildCooldown = 0.25; }
    if (gp.buttons[3] && gp.buttons[3].pressed) { placeBuild('ramp'); gpBuildCooldown = 0.25; }
  }
  return { mx, mz };
}

// Bucle principal
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  for (let i = 0; i < clouds.length; i++) {
    clouds[i].position.x += dt * 1.2;
    if (clouds[i].position.x > 140) clouds[i].position.x = -140;
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.ttl -= dt;
    p.vel.y -= p.gravity * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt * 4;
    p.mesh.rotation.y += dt * 4;
    (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, p.ttl / p.maxTtl);
    if (p.ttl <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
    }
  }

  if (hitmarkerTimer > 0) {
    hitmarkerTimer -= dt;
    if (hitmarkerTimer <= 0) hitmarker.style.display = 'none';
  }
  if (hurtFlash > 0) {
    hurtFlash = Math.max(0, hurtFlash - dt * 2.5);
    hurtOverlay.style.opacity = String(hurtFlash);
  }

  if (started && !dead) {
    resources = Math.min(200, resources + dt * 6);
    const gpMove = readGamepad(dt);

    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
    const right = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
    const move = new THREE.Vector3();
    if (keys['KeyW']) move.add(forward);
    if (keys['KeyS']) move.sub(forward);
    if (keys['KeyD']) move.add(right);
    if (keys['KeyA']) move.sub(right);
    if (Math.abs(touchState.moveY) > 0.1) move.addScaledVector(forward, -touchState.moveY);
    if (Math.abs(touchState.moveX) > 0.1) move.addScaledVector(right, touchState.moveX);
    if (gpMove.mz !== 0) move.addScaledVector(forward, gpMove.mz);
    if (gpMove.mx !== 0) move.addScaledVector(right, gpMove.mx);

    const isMoving = move.lengthSq() > 0.01;
    if (isMoving) {
      move.normalize().multiplyScalar(activeRole.speed * dt);
      const nextX = playerPos.clone().add(new THREE.Vector3(move.x, 0, 0));
      if (canStandAt(nextX)) playerPos.x = nextX.x;
      const nextZ = playerPos.clone().add(new THREE.Vector3(0, 0, move.z));
      if (canStandAt(nextZ)) playerPos.z = nextZ.z;
      bobTime += dt * 10;
    }

    const supportY = getSupportHeight(playerPos.x, playerPos.z) + eyeHeight;
    velY -= 24 * dt;
    playerPos.y += velY * dt;
    if (playerPos.y <= supportY) {
      playerPos.y = supportY;
      velY = 0;
      onGround = true;
    }

    const { gx, gz, snappedYaw } = getBuildTransform();
    wallGhost.visible = buildMode === 'wall';
    rampGhost.visible = buildMode === 'ramp';
    wallGhost.position.set(gx, 1.6, gz);
    wallGhost.rotation.y = snappedYaw;
    rampGhost.position.set(gx, 1.2, gz);
    rampGhost.rotation.order = 'YXZ';
    rampGhost.rotation.y = snappedYaw;
    rampGhost.rotation.x = 0.56;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) {
        if (now >= e.respawnAt) {
          e.alive = true;
          e.hp = e.maxHp;
          e.hpBar.scale.x = 1;
          e.group.visible = true;
          e.group.position.copy(e.home);
          e.torsoMat.color.set('#dc2626');
        }
        continue;
      }
      e.walkPhase += dt * 6;
      const swing = Math.sin(e.walkPhase) * 0.45;
      e.legL.rotation.x = swing;
      e.legR.rotation.x = -swing;
      e.armL.rotation.x = -swing * 0.6;

      const dist = e.group.position.distanceTo(new THREE.Vector3(playerPos.x, 0, playerPos.z));
      if (dist < 26) {
        e.group.lookAt(playerPos.x, 0, playerPos.z);
        if (dist > 7.5) {
          const step = new THREE.Vector3(playerPos.x - e.group.position.x, 0, playerPos.z - e.group.position.z).normalize();
          e.group.position.addScaledVector(step, 3.4 * dt);
        }
        e.shootCooldown -= dt;
        if (e.shootCooldown <= 0) {
          e.shootCooldown = 1.5 + Math.random() * 1.1;
          const start = e.group.position.clone().add(new THREE.Vector3(0, 1.4, 0));
          const aimErr = new THREE.Vector3((Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.5);
          spawnTracer(start, playerPos.clone().add(aimErr), '#f87171');
          if (Math.random() < 0.35) {
            hp -= 8;
            hurtFlash = 0.7;
            playTone(140, 80, 0.1, 'square', 0.08);
            if (hp <= 0) {
              dead = true;
              deadOverlay.style.display = 'flex';
              document.exitPointerLock?.();
            }
          }
        }
      } else {
        e.patrolAngle += dt * 0.8;
        e.group.position.x = e.home.x + Math.cos(e.patrolAngle) * 3;
        e.group.position.z = e.home.z + Math.sin(e.patrolAngle) * 3;
      }
    }

    recoil = Math.max(0, recoil - dt * 1.2);
    if (flashTimer > 0) {
      flashTimer -= dt;
      if (flashTimer <= 0) {
        muzzleFlash.visible = false;
        muzzleLight.intensity = 0;
      }
    }
    const targetX = isAiming ? 0.06 : 0.32;
    const targetY = isAiming ? -0.18 : -0.26 + (isMoving ? Math.sin(bobTime) * 0.015 : 0);
    gunGroup.position.x += (targetX - gunGroup.position.x) * 0.25;
    gunGroup.position.y += (targetY - gunGroup.position.y) * 0.25;
    gunGroup.position.z = -0.5 + recoil;
    gunGroup.rotation.x = recoil * 0.7;

    camera.fov += ((isAiming ? activeRole.zoomFov : 72) - camera.fov) * 0.22;
    camera.updateProjectionMatrix();
    camera.position.copy(playerPos);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
    updateHud();
    drawMinimap();
  } else {
    wallGhost.visible = false;
    rampGhost.visible = false;
  }

  for (let i = tracers.length - 1; i >= 0; i--) {
    tracers[i].ttl -= dt;
    if (tracers[i].ttl <= 0) {
      scene.remove(tracers[i].mesh);
      tracers.splice(i, 1);
    }
  }

  composer.render();
}
animate();
