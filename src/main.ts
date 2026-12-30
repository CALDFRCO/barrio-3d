import * as THREE from 'three';

type RoleId = 'asalto' | 'explorador' | 'tirador' | 'ingeniero';

interface RoleConfig {
  name: string;
  desc: string;
  speed: number;
  maxHp: number;
  damage: number;
  fireRateMs: number;
  wallCost: number;
  zoomFov: number;
  color: string;
}

const ROLES: Record<RoleId, RoleConfig> = {
  asalto: {
    name: 'Asalto',
    desc: 'Fusil equilibrado · Vida media',
    speed: 10,
    maxHp: 100,
    damage: 25,
    fireRateMs: 140,
    wallCost: 20,
    zoomFov: 52,
    color: '#3b82f6',
  },
  explorador: {
    name: 'Explorador',
    desc: 'Subfusil rápido · Alta velocidad',
    speed: 14,
    maxHp: 85,
    damage: 18,
    fireRateMs: 95,
    wallCost: 20,
    zoomFov: 58,
    color: '#10b981',
  },
  tirador: {
    name: 'Tirador',
    desc: 'Rifle de precisión · Zoom alto',
    speed: 8.5,
    maxHp: 90,
    damage: 60,
    fireRateMs: 520,
    wallCost: 25,
    zoomFov: 28,
    color: '#f59e0b',
  },
  ingeniero: {
    name: 'Ingeniero',
    desc: 'Más vida · Muros baratos',
    speed: 9.5,
    maxHp: 130,
    damage: 32,
    fireRateMs: 320,
    wallCost: 10,
    zoomFov: 56,
    color: '#ef4444',
  },
};

// Generador de texturas pixel art (sin imágenes externas)
function makePixelTexture(base: string, detail: string, grid = 16, mode: 'brick' | 'road' | 'grass' | 'wall' = 'brick') {
  const c = document.createElement('canvas');
  c.width = grid;
  c.height = grid;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, grid, grid);

  if (mode === 'brick') {
    ctx.fillStyle = detail;
    for (let y = 0; y < grid; y += 4) {
      ctx.fillRect(0, y, grid, 1);
      const offset = (y / 4) % 2 === 0 ? 0 : 4;
      for (let x = offset; x < grid; x += 8) ctx.fillRect(x, y, 1, 4);
    }
    // Ventanas pixeladas en las fachadas
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(3, 5, 3, 3);
    ctx.fillRect(10, 5, 3, 3);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(3, 10, 3, 3);
    ctx.fillRect(10, 10, 3, 3);
  } else if (mode === 'road') {
    ctx.fillStyle = detail;
    for (let i = 0; i < 18; i++) {
      ctx.fillRect((i * 5) % grid, (i * 7) % grid, 1, 1);
    }
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(7, 2, 2, 4);
    ctx.fillRect(7, 10, 2, 4);
  } else if (mode === 'grass') {
    ctx.fillStyle = detail;
    for (let i = 0; i < 24; i++) {
      ctx.fillRect((i * 3) % grid, (i * 5) % grid, 2, 1);
    }
  } else {
    ctx.fillStyle = detail;
    ctx.fillRect(0, 0, grid, 2);
    ctx.fillRect(0, grid - 2, grid, 2);
    ctx.fillRect(0, 7, grid, 2);
    for (let x = 0; x < grid; x += 4) ctx.fillRect(x, 0, 1, grid);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// Escena Three.js
const scene = new THREE.Scene();
scene.background = new THREE.Color('#7dd3fc');
scene.fog = new THREE.Fog('#7dd3fc', 35, 110);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 180);
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight('#ffffff', 0.85));
const sun = new THREE.DirectionalLight('#fff7ed', 0.9);
sun.position.set(30, 50, 20);
scene.add(sun);

// Suelo tipo barrio
const roadTex = makePixelTexture('#334155', '#475569', 16, 'road');
roadTex.repeat.set(14, 14);
const ground = new THREE.Mesh(
  new THREE.BoxGeometry(120, 1, 120),
  new THREE.MeshLambertMaterial({ map: roadTex })
);
ground.position.y = -0.5;
scene.add(ground);

// Cancha/parque central
const grassTex = makePixelTexture('#16a34a', '#15803d', 16, 'grass');
grassTex.repeat.set(4, 4);
const park = new THREE.Mesh(
  new THREE.BoxGeometry(20, 0.2, 16),
  new THREE.MeshLambertMaterial({ map: grassTex })
);
park.position.set(0, 0.1, -6);
scene.add(park);

// Colisiones AABB
const colliders: THREE.Box3[] = [];
function addCollider(mesh: THREE.Object3D) {
  mesh.updateMatrixWorld(true);
  colliders.push(new THREE.Box3().setFromObject(mesh));
}

// Casas estilo Pixel Gun 3D (simulando calles de barrio)
const housePalette = [
  ['#ea580c', '#9a3412'],
  ['#eab308', '#854d0e'],
  ['#0ea5e9', '#075985'],
  ['#e11d48', '#881337'],
  ['#94a3b8', '#475569'],
  ['#14b8a6', '#115e59'],
];

const houseCoords: [number, number, number, number, number][] = [
  [-22, -20, 8, 7, 8], [-12, -22, 7, 9, 7], [14, -22, 8, 8, 7], [24, -18, 7, 10, 8],
  [-24, -2, 8, 6, 9], [24, -2, 9, 7, 8], [-22, 14, 8, 8, 7], [-12, 18, 7, 6, 8],
  [12, 16, 8, 9, 7], [22, 14, 7, 7, 8], [0, -34, 14, 11, 8], [0, 32, 12, 8, 8],
];

houseCoords.forEach(([x, z, w, h, d], i) => {
  const [c1, c2] = housePalette[i % housePalette.length];
  const tex = makePixelTexture(c1, c2, 16, 'brick');
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ map: tex })
  );
  mesh.position.set(x, h / 2, z);
  scene.add(mesh);
  addCollider(mesh);
});

// Blancos / bots básicos para probar puntería
interface Target { mesh: THREE.Mesh; hp: number; maxHp: number; respawnAt: number; }
const targets: Target[] = [];
const targetMat = () => new THREE.MeshLambertMaterial({ color: '#dc2626' });

[[-6, -6], [6, -6], [0, -14], [-14, 4], [14, 4]].forEach(([x, z]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 1.1), targetMat());
  m.position.set(x, 1.1, z);
  scene.add(m);
  targets.push({ mesh: m, hp: 100, maxHp: 100, respawnAt: 0 });
});

// Estado del jugador
let activeRole: RoleConfig = ROLES.asalto;
let started = false;
let resources = 80;
let hp = activeRole.maxHp;
let lastShot = 0;
let isAiming = false;
let yaw = 0;
let pitch = 0;
let velY = 0;
let onGround = true;
const eyeHeight = 1.75;
const playerPos = new THREE.Vector3(0, eyeHeight, 10);

// Trazadores visuales
interface Tracer { mesh: THREE.Mesh; ttl: number; }
const tracers: Tracer[] = [];

// Construcción tipo Fortnite (muros voxel)
const wallTex = makePixelTexture('#78350f', '#451a03', 16, 'wall');
function buildWall() {
  if (!started || resources < activeRole.wallCost) return;
  resources -= activeRole.wallCost;
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
  const targetPos = playerPos.clone().addScaledVector(dir, 4.5);
  const gx = Math.round(targetPos.x / 2) * 2;
  const gz = Math.round(targetPos.z / 2) * 2;
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(4, 3.2, 0.7),
    new THREE.MeshLambertMaterial({ map: wallTex })
  );
  wall.position.set(gx, 1.6, gz);
  wall.rotation.y = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
  scene.add(wall);
  addCollider(wall);
  updateHud();
}

// Disparo
const raycaster = new THREE.Raycaster();
function shoot() {
  if (!started) return;
  const now = performance.now();
  if (now - lastShot < activeRole.fireRateMs) return;
  lastShot = now;

  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const activeTargets = targets.filter((t) => t.hp > 0).map((t) => t.mesh);
  const hits = raycaster.intersectObjects(activeTargets, false);

  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  const start = camera.position.clone().addScaledVector(forward, 0.8);
  const end = hits.length > 0 ? hits[0].point : start.clone().addScaledVector(forward, 45);

  const dist = start.distanceTo(end);
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.08, dist),
    new THREE.MeshBasicMaterial({ color: '#fde047' })
  );
  beam.position.copy(start).lerp(end, 0.5);
  beam.lookAt(end);
  scene.add(beam);
  tracers.push({ mesh: beam, ttl: 0.09 });

  if (hits.length > 0) {
    const t = targets.find((x) => x.mesh === hits[0].object);
    if (t) {
      t.hp -= activeRole.damage;
      (t.mesh.material as THREE.MeshLambertMaterial).color.set('#fef08a');
      setTimeout(() => {
        if (t.hp > 0) (t.mesh.material as THREE.MeshLambertMaterial).color.set('#dc2626');
      }, 90);
      if (t.hp <= 0) {
        t.mesh.visible = false;
        t.respawnAt = now + 4000;
        resources = Math.min(200, resources + 25);
        updateHud();
      }
    }
  }
}

// UI de inicio + HUD
const overlay = document.createElement('div');
overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.9);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;z-index:20;';
overlay.innerHTML = `<h1 style="font-size:28px;letter-spacing:1px;">BARRIO 3D</h1><p style="opacity:.85;font-size:14px;">Elige tu personaje (sin poderes, pura táctica)</p><div id="roles" style="display:grid;grid-template-columns:repeat(2,minmax(140px,190px));gap:10px;"></div>`;
document.body.appendChild(overlay);

const hud = document.createElement('div');
hud.style.cssText = 'position:fixed;top:12px;left:12px;background:rgba(15,23,42,.72);padding:8px 12px;border-radius:8px;font-size:13px;line-height:1.45;display:none;z-index:10;';
document.body.appendChild(hud);

const crosshair = document.createElement('div');
crosshair.style.cssText = 'position:fixed;top:50%;left:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border:2px solid #fff;border-radius:50%;pointer-events:none;display:none;z-index:10;';
document.body.appendChild(crosshair);

function updateHud() {
  hud.innerHTML = `<b>${activeRole.name}</b><br>Vida: ${hp}/${activeRole.maxHp}<br>Recursos: ${Math.floor(resources)} (Muro: ${activeRole.wallCost})<br><span style="opacity:.75;font-size:11px;">WASD · Espacio · Clic Disp. · Clic Der. Mira · B Muro</span>`;
}

const rolesContainer = overlay.querySelector('#roles')!;
(Object.keys(ROLES) as RoleId[]).forEach((id) => {
  const r = ROLES[id];
  const btn = document.createElement('button');
  btn.style.cssText = `background:#1e293b;border:2px solid ${r.color};color:#fff;padding:12px;border-radius:10px;cursor:pointer;text-align:left;`;
  btn.innerHTML = `<strong style="color:${r.color};font-size:15px;">${r.name}</strong><div style="font-size:12px;opacity:.85;margin-top:4px;">${r.desc}</div>`;
  btn.onclick = () => {
    activeRole = r;
    hp = r.maxHp;
    started = true;
    overlay.style.display = 'none';
    hud.style.display = 'block';
    crosshair.style.display = 'block';
    updateHud();
    renderer.domElement.requestPointerLock?.();
  };
  rolesContainer.appendChild(btn);
});

// Controles teclado/ratón
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyB') buildWall();
  if (e.code === 'Space' && onGround && started) {
    velY = 9;
    onGround = false;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

renderer.domElement.addEventListener('click', () => {
  if (started && document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock?.();
  }
});
window.addEventListener('mousemove', (e) => {
  if (!started || document.pointerLockElement !== renderer.domElement) return;
  yaw -= e.movementX * 0.0024;
  pitch = Math.max(-1.25, Math.min(1.25, pitch - e.movementY * 0.0024));
});
window.addEventListener('mousedown', (e) => {
  if (!started) return;
  if (e.button === 0) shoot();
  if (e.button === 2) isAiming = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 2) isAiming = false;
});
window.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Bucle principal
const clock = new THREE.Clock();
function canStandAt(p: THREE.Vector3): boolean {
  const box = new THREE.Box3(
    new THREE.Vector3(p.x - 0.45, p.y - eyeHeight + 0.1, p.z - 0.45),
    new THREE.Vector3(p.x + 0.45, p.y + 0.1, p.z + 0.45)
  );
  return !colliders.some((c) => box.intersectsBox(c));
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  if (started) {
    // Regeneración tipo Clash Royale
    resources = Math.min(200, resources + dt * 5);

    // Movimiento
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
    const right = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
    const move = new THREE.Vector3();
    if (keys.has('KeyW')) move.add(forward);
    if (keys.has('KeyS')) move.sub(forward);
    if (keys.has('KeyD')) move.add(right);
    if (keys.has('KeyA')) move.sub(right);
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(activeRole.speed * dt);
      const nextX = playerPos.clone().add(new THREE.Vector3(move.x, 0, 0));
      if (canStandAt(nextX)) playerPos.x = nextX.x;
      const nextZ = playerPos.clone().add(new THREE.Vector3(0, 0, move.z));
      if (canStandAt(nextZ)) playerPos.z = nextZ.z;
    }

    // Gravedad
    velY -= 24 * dt;
    playerPos.y += velY * dt;
    if (playerPos.y <= eyeHeight) {
      playerPos.y = eyeHeight;
      velY = 0;
      onGround = true;
    }

    // Respawn de blancos
    targets.forEach((t) => {
      if (t.hp <= 0 && now >= t.respawnAt) {
        t.hp = t.maxHp;
        t.mesh.visible = true;
        (t.mesh.material as THREE.MeshLambertMaterial).color.set('#dc2626');
      }
    });

    camera.fov += ((isAiming ? activeRole.zoomFov : 72) - camera.fov) * 0.2;
    camera.updateProjectionMatrix();
    camera.position.copy(playerPos);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
    updateHud();
  }

  for (let i = tracers.length - 1; i >= 0; i--) {
    tracers[i].ttl -= dt;
    if (tracers[i].ttl <= 0) {
      scene.remove(tracers[i].mesh);
      tracers.splice(i, 1);
    }
  }

  renderer.render(scene, camera);
}
animate();