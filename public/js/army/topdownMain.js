// Prototype 1: BATTLE STATION : ARMY — Top-Down Twin-Stick Squad Action
import * as THREE from 'three';

const FIELD_HALF = 90;
const ORDERS = ['follow', 'charge', 'hold'];
const ORDER_LABEL = { follow: '追従（FOLLOW）', charge: '突撃（CHARGE）', hold: '防衛（HOLD）' };

// Obstacles: sandbags, stone ruins, supply crates (AABB)
const COVERS = [
  { x: -18, z: -12, w: 10, d: 2.2, h: 1.5, col: 0x9b8963 },
  { x: 18, z: 12, w: 10, d: 2.2, h: 1.5, col: 0x9b8963 },
  { x: 0, z: -26, w: 12, d: 2.4, h: 1.6, col: 0x8e8372 },
  { x: 0, z: 26, w: 12, d: 2.4, h: 1.6, col: 0x8e8372 },
  { x: -34, z: 6, w: 4.5, d: 14, h: 3.4, col: 0x7d7466 },
  { x: 34, z: -6, w: 4.5, d: 14, h: 3.4, col: 0x7d7466 },
  { x: -48, z: -32, w: 9, d: 6, h: 3.6, col: 0x7c7263 },
  { x: 48, z: 32, w: 9, d: 6, h: 3.6, col: 0x7c7263 },
  { x: -12, z: 4, w: 3.2, d: 3.2, h: 1.6, col: 0x6b563a },
  { x: 12, z: -4, w: 3.2, d: 3.2, h: 1.6, col: 0x6b563a },
  { x: -28, z: -38, w: 8, d: 2.2, h: 1.5, col: 0x9b8963 },
  { x: 28, z: 38, w: 8, d: 2.2, h: 1.5, col: 0x9b8963 },
];

const FLAGS = [
  { id: 'A', x: -46, z: -18, r: 9, owner: 'blue', progress: 100 },
  { id: 'B', x: 0, z: 0, r: 10, owner: null, progress: 0 },
  { id: 'C', x: 46, z: 18, r: 9, owner: 'red', progress: -100 },
];

// --- Minimal WebAudio ---
class ArmyAudio {
  constructor() { this.ctx = null; }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  shot(mine = true) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(mine ? 260 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.055);
    g.gain.setValueAtTime(mine ? 0.14 : 0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.065);
  }
  boom() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.38);
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.44);
  }
}

const audio = new ArmyAudio();
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

// --- Three.js Setup ---
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const ctx = hudCanvas.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x88a8ba);
scene.fog = new THREE.FogExp2(0x8ea9b8, 0.006);

const camera = new THREE.PerspectiveCamera(44, 1, 0.5, 420);
scene.add(new THREE.HemisphereLight(0xeef6ff, 0x4b5539, 1.0));
const sun = new THREE.DirectionalLight(0xfff0d2, 1.2);
sun.position.set(60, 95, 50);
scene.add(sun);

// Ground
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(FIELD_HALF * 2.2, FIELD_HALF * 2.2),
  new THREE.MeshLambertMaterial({ color: 0x5c6e44 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// Subtle dirt lane across A-B-C
const lane = new THREE.Mesh(
  new THREE.PlaneGeometry(118, 18),
  new THREE.MeshLambertMaterial({ color: 0x766c51 })
);
lane.rotation.x = -Math.PI / 2;
lane.rotation.y = Math.atan2(-36, 92);
lane.position.y = 0.03;
scene.add(lane);

// Covers
for (const c of COVERS) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(c.w, c.h, c.d),
    new THREE.MeshLambertMaterial({ color: c.col })
  );
  mesh.position.set(c.x, c.h * 0.5, c.z);
  scene.add(mesh);
}

// Decorative trees around perimeter
for (let i = 0; i < 28; i++) {
  const ang = (i / 28) * Math.PI * 2;
  const dist = 74 + (i % 3) * 7;
  const g = new THREE.Group();
  g.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
  const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.48, 3.2, 5), new THREE.MeshLambertMaterial({ color: 0x533e2a }));
  tr.position.y = 1.6;
  const cr = new THREE.Mesh(new THREE.ConeGeometry(2.8, 6.2, 6), new THREE.MeshLambertMaterial({ color: 0x2f5328 }));
  cr.position.y = 5.2;
  g.add(tr, cr);
  scene.add(g);
}

// Flags
const flagVisuals = FLAGS.map((f) => {
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.65 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(f.r - 0.5, f.r, 32), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(f.x, 0.08, f.z);
  scene.add(ring);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 9, 6), new THREE.MeshBasicMaterial({ color: 0xdce6f0 }));
  pole.position.set(f.x, 4.5, f.z);
  scene.add(pole);
  const clothMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.9), clothMat);
  cloth.position.set(f.x + 1.6, 8.0, f.z);
  scene.add(cloth);
  return { f, ringMat, clothMat };
});

// Soldier mesh factory
function makeSoldierMesh(team, isLeader = false, isPlayer = false) {
  const g = new THREE.Group();
  const bodyCol = team === 'blue' ? (isPlayer ? 0x3da2ff : 0x2f6ec4) : 0xd44b3e;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.05, 0.5), new THREE.MeshLambertMaterial({ color: bodyCol }));
  body.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 7, 6), new THREE.MeshLambertMaterial({ color: 0xead0b0 }));
  head.position.y = 1.78;
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.58),
    new THREE.MeshLambertMaterial({ color: isPlayer ? 0xffd24d : team === 'blue' ? 0x2b455e : 0x4d3230 })
  );
  helmet.position.y = 1.82;
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 1.15), new THREE.MeshLambertMaterial({ color: 0x25282c }));
  gun.position.set(0.34, 1.22, -0.45);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 0.24), new THREE.MeshLambertMaterial({ color: 0x2f3529 }));
  legL.position.set(-0.18, 0.31, 0);
  const legR = legL.clone();
  legR.position.x = 0.18;
  g.add(body, head, helmet, gun, legL, legR);

  if (isPlayer) {
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.0, 20),
      new THREE.MeshBasicMaterial({ color: 0x4dff91, side: THREE.DoubleSide })
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.y = 0.08;
    g.add(marker);
  } else if (isLeader) {
    const dot = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.82, 16),
      new THREE.MeshBasicMaterial({ color: team === 'blue' ? 0x82b8ff : 0xff9488, side: THREE.DoubleSide })
    );
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.08;
    g.add(dot);
  }
  scene.add(g);
  return { g, legL, legR };
}

// Create 2 BLUE squads (10 total) vs 2 RED squads (10 total) = 20 active soldiers!
const soldiers = [];
let playerOrder = 'follow';
let blueScore = 0;
let redScore = 0;
const bullets = [];
const grenades = [];
const fx = [];
const killFeed = [];
let orderHoldPoint = { x: -46, z: -18 };

function spawnSoldier(id, team, squadId, idx, isPlayer = false) {
  const isLeader = idx === 0;
  const { g, legL, legR } = makeSoldierMesh(team, isLeader, isPlayer);
  const baseX = team === 'blue' ? -66 : 66;
  const baseZ = (squadId % 2 === 0 ? -16 : 16) + (idx - 2) * 3.0;
  const s = {
    id, team, squadId, isPlayer, isLeader,
    x: baseX, z: baseZ, yaw: team === 'blue' ? -Math.PI / 2 : Math.PI / 2,
    hp: isPlayer ? 120 : 80, maxHp: isPlayer ? 120 : 80,
    alive: true, respawn: 0,
    ammo: 24, maxAmmo: 24, reload: 0, fireCd: 0,
    grenades: 3, grenCd: 0,
    crouch: false,
    walkPhase: 0,
    mesh: g, legL, legR,
  };
  soldiers.push(s);
  return s;
}

let sid = 1;
const player = spawnSoldier(sid++, 'blue', 0, 0, true);
for (let i = 1; i < 5; i++) spawnSoldier(sid++, 'blue', 0, i, false);
for (let i = 0; i < 5; i++) spawnSoldier(sid++, 'blue', 2, i, false);
for (let i = 0; i < 5; i++) spawnSoldier(sid++, 'red', 1, i, false);
for (let i = 0; i < 5; i++) spawnSoldier(sid++, 'red', 3, i, false);

function resolveCover(obj, r = 0.65) {
  for (const c of COVERS) {
    const minX = c.x - c.w * 0.5, maxX = c.x + c.w * 0.5;
    const minZ = c.z - c.d * 0.5, maxZ = c.z + c.d * 0.5;
    const cx = Math.max(minX, Math.min(maxX, obj.x));
    const cz = Math.max(minZ, Math.min(maxZ, obj.z));
    const dx = obj.x - cx, dz = obj.z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < r * r) {
      if (dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        obj.x += (dx / d) * (r - d);
        obj.z += (dz / d) * (r - d);
      } else obj.x = minX - r;
    }
  }
  obj.x = Math.max(-FIELD_HALF + 4, Math.min(FIELD_HALF - 4, obj.x));
  obj.z = Math.max(-FIELD_HALF + 4, Math.min(FIELD_HALF - 4, obj.z));
}

function hitsCoverPoint(x, y, z) {
  for (const c of COVERS) {
    if (y > c.h) continue;
    if (Math.abs(x - c.x) <= c.w * 0.5 && Math.abs(z - c.z) <= c.d * 0.5) return true;
  }
  return false;
}

function spawnSpark(x, y, z, col = 0xffd24d, count = 6, spd = 8) {
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), new THREE.MeshBasicMaterial({ color: col }));
    m.position.set(x, y, z);
    scene.add(m);
    fx.push({ m, vx: (Math.random() - 0.5) * spd * 2, vy: Math.random() * spd + 2, vz: (Math.random() - 0.5) * spd * 2, life: 0.4 });
  }
}

function fireBullet(s) {
  if (!s.alive || s.fireCd > 0 || s.reload > 0) return;
  if (s.ammo <= 0) { s.reload = 1.4; return; }
  s.ammo--;
  s.fireCd = s.isPlayer ? 0.13 : 0.28 + Math.random() * 0.18;
  const spread = s.crouch ? 0.025 : 0.06;
  const yaw = s.yaw + (Math.random() - 0.5) * spread;
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  const bx = s.x + dx * 0.9, bz = s.z + dz * 0.9, by = s.crouch ? 0.78 : 1.18;
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.9), new THREE.MeshBasicMaterial({ color: s.team === 'blue' ? 0xffe47a : 0xff7b66 }));
  m.position.set(bx, by, bz);
  m.rotation.y = yaw;
  scene.add(m);
  bullets.push({ m, x: bx, y: by, z: bz, vx: dx * 52, vz: dz * 52, team: s.team, ownerId: s.id, dmg: s.isPlayer ? 32 : 16, life: 1.1 });
  audio.shot(s.isPlayer);
}

function throwGrenade(s, targetX, targetZ) {
  if (!s.alive || s.grenades <= 0 || s.grenCd > 0) return;
  s.grenades--;
  s.grenCd = 1.2;
  const dx = targetX - s.x, dz = targetZ - s.z;
  const dist = Math.min(28, Math.hypot(dx, dz));
  const ang = Math.atan2(dx, dz);
  const flightT = 0.85;
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.26, 6, 6), new THREE.MeshLambertMaterial({ color: 0x3b4d32 }));
  m.position.set(s.x, 1.4, s.z);
  scene.add(m);
  grenades.push({
    m, x: s.x, y: 1.4, z: s.z,
    vx: Math.sin(ang) * (dist / flightT),
    vz: Math.cos(ang) * (dist / flightT),
    vy: 8.2, team: s.team, ownerId: s.id, timer: 1.35,
  });
}

function pushFeed(text, col) {
  killFeed.unshift({ text, col, t: 3.5 });
  if (killFeed.length > 4) killFeed.pop();
}

function cycleOrder() {
  const idx = ORDERS.indexOf(playerOrder);
  playerOrder = ORDERS[(idx + 1) % ORDERS.length];
  if (playerOrder === 'hold') orderHoldPoint = { x: player.x, z: player.z };
  pushFeed(`分隊命令 → ${ORDER_LABEL[playerOrder]}`, '#ffe082');
}

// --- Input ---
const keys = new Set();
let mouseScreen = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
let mouseFire = false;
let touchOn = 'ontouchstart' in window && window.innerWidth < 1024;
let touchMove = { x: 0, z: 0 };
let touchFire = false;
let touchCrouch = false;
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const aimWorld = new THREE.Vector3(0, 0, -10);

document.getElementById('btn-order-cycle')?.addEventListener('click', cycleOrder);
const touchOverlay = document.getElementById('army-touch');
if (touchOn) touchOverlay?.classList.add('on');
document.getElementById('btn-touch-toggle')?.addEventListener('click', () => {
  touchOn = !touchOn;
  touchOverlay?.classList.toggle('on', touchOn);
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyE') cycleOrder();
  if (e.code === 'KeyR' && player.ammo < player.maxAmmo) player.reload = 1.4;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
glCanvas.addEventListener('mousemove', (e) => { mouseScreen.x = e.clientX; mouseScreen.y = e.clientY; });
glCanvas.addEventListener('mousedown', (e) => {
  if (e.button === 0) mouseFire = true;
  if (e.button === 2) throwGrenade(player, aimWorld.x, aimWorld.z);
});
window.addEventListener('mouseup', (e) => { if (e.button === 0) mouseFire = false; });
glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

// Touch bindings
const stick = document.getElementById('at-stick');
const knob = document.getElementById('at-knob');
if (stick && knob) {
  let sidTouch = null;
  const upd = (cx, cy) => {
    const r = stick.getBoundingClientRect();
    const maxR = r.width * 0.42;
    let dx = cx - (r.left + r.width * 0.5), dy = cy - (r.top + r.height * 0.5);
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    touchMove.x = dx / maxR; touchMove.z = dy / maxR;
  };
  stick.addEventListener('touchstart', (e) => { e.preventDefault(); sidTouch = e.changedTouches[0].identifier; upd(e.changedTouches[0].clientX, e.changedTouches[0].clientY); }, { passive: false });
  stick.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === sidTouch) upd(t.clientX, t.clientY); }, { passive: false });
  const end = () => { sidTouch = null; touchMove.x = 0; touchMove.z = 0; knob.style.transform = ''; };
  stick.addEventListener('touchend', end); stick.addEventListener('touchcancel', end);
}
const hold = (id, fn) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(true); }, { passive: false });
  el.addEventListener('touchend', (e) => { e.preventDefault(); fn(false); }, { passive: false });
};
hold('at-fire', (v) => { touchFire = v; });
document.getElementById('at-crouch')?.addEventListener('click', () => { touchCrouch = !touchCrouch; });
document.getElementById('at-order')?.addEventListener('click', cycleOrder);
document.getElementById('at-gren')?.addEventListener('click', () => {
  throwGrenade(player, player.x - Math.sin(player.yaw) * 18, player.z - Math.cos(player.yaw) * 18);
});

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  hudCanvas.width = w * dpr; hudCanvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

let prevLb = false, prevB = false, prevLt = false;
let lastMs = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  lastMs = now;

  // Gamepad
  const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
  let padMx = 0, padMz = 0, padAimX = 0, padAimZ = 0, padFire = false, padCrouch = false;
  if (pad) {
    const dz = (v) => (Math.abs(v) < 0.14 ? 0 : v);
    padMx = dz(pad.axes[0] || 0); padMz = dz(pad.axes[1] || 0);
    padAimX = dz(pad.axes[2] || 0); padAimZ = dz(pad.axes[3] || 0);
    padFire = (pad.buttons[7]?.value || 0) > 0.25;
    const lt = (pad.buttons[6]?.value || 0) > 0.25;
    if (lt && !prevLt) throwGrenade(player, player.x - Math.sin(player.yaw) * 18, player.z - Math.cos(player.yaw) * 18);
    prevLt = lt;
    const lb = Boolean(pad.buttons[4]?.pressed);
    if (lb && !prevLb) cycleOrder();
    prevLb = lb;
    padCrouch = Boolean(pad.buttons[1]?.pressed);
    if (Boolean(pad.buttons[2]?.pressed) && player.ammo < player.maxAmmo && player.reload <= 0) player.reload = 1.4;
    prevB = padCrouch;
  }

  // Update ground aim point
  raycaster.setFromCamera(
    new THREE.Vector2((mouseScreen.x / window.innerWidth) * 2 - 1, -(mouseScreen.y / window.innerHeight) * 2 + 1),
    camera
  );
  raycaster.ray.intersectPlane(groundPlane, aimWorld);

  // Update soldiers
  for (const s of soldiers) {
    if (!s.alive) {
      s.mesh.visible = false;
      s.respawn -= dt;
      if (s.respawn <= 0) {
        s.alive = true; s.hp = s.maxHp; s.ammo = s.maxAmmo; s.grenades = s.isPlayer ? 3 : 1;
        s.x = s.team === 'blue' ? -66 : 66; s.z = (Math.random() - 0.5) * 32;
        s.mesh.visible = true;
      }
      continue;
    }
    if (s.reload > 0) { s.reload -= dt; if (s.reload <= 0) s.ammo = s.maxAmmo; }
    if (s.fireCd > 0) s.fireCd -= dt;
    if (s.grenCd > 0) s.grenCd -= dt;

    let mx = 0, mz = 0;
    if (s.isPlayer) {
      mx = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + padMx + touchMove.x;
      mz = (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0) + padMz + touchMove.z;
      s.crouch = keys.has('ShiftLeft') || keys.has('ShiftRight') || padCrouch || touchCrouch;
      if (Math.hypot(padAimX, padAimZ) > 0.2) {
        s.yaw = Math.atan2(-padAimX, -padAimZ);
      } else if (!touchOn) {
        s.yaw = Math.atan2(-(aimWorld.x - s.x), -(aimWorld.z - s.z));
      } else if (Math.hypot(mx, mz) > 0.2) {
        s.yaw = Math.atan2(-mx, -mz);
      }
      if (mouseFire || padFire || touchFire) fireBullet(s);
    } else {
      // Find nearest enemy
      let enemy = null, ed = Infinity;
      for (const o of soldiers) {
        if (!o.alive || o.team === s.team) continue;
        const d = Math.hypot(o.x - s.x, o.z - s.z);
        if (d < ed) { ed = d; enemy = o; }
      }
      // Squad movement goal
      let gx = 0, gz = 0;
      if (s.squadId === 0 && player.alive) {
        if (playerOrder === 'follow') {
          gx = player.x + ((s.id % 4) - 1.5) * 4.2;
          gz = player.z + 4.5;
        } else if (playerOrder === 'hold') {
          gx = orderHoldPoint.x + ((s.id % 4) - 1.5) * 5.0;
          gz = orderHoldPoint.z + (s.id % 2 === 0 ? -3.5 : 3.5);
        } else {
          const targetFlag = FLAGS.find((f) => f.owner !== 'blue') || FLAGS[1];
          gx = targetFlag.x; gz = targetFlag.z;
        }
      } else {
        const tgtFlag = FLAGS.find((f) => f.owner !== s.team) || FLAGS[1];
        gx = tgtFlag.x + ((s.id % 3) - 1) * 6; gz = tgtFlag.z + ((s.id % 2) ? 5 : -5);
      }
      const dGoal = Math.hypot(gx - s.x, gz - s.z);
      if (dGoal > 4.5) {
        mx = (gx - s.x) / dGoal; mz = (gz - s.z) / dGoal;
      }
      if (enemy && ed < 34) {
        s.yaw = Math.atan2(-(enemy.x - s.x), -(enemy.z - s.z));
        if (ed < 28 && !hitsCoverPoint((s.x + enemy.x) * 0.5, 1.1, (s.z + enemy.z) * 0.5)) {
          fireBullet(s);
        }
      } else if (Math.hypot(mx, mz) > 0.1) {
        s.yaw = Math.atan2(-mx, -mz);
      }
    }

    const mLen = Math.hypot(mx, mz);
    if (mLen > 0.05) {
      const spd = (s.isPlayer ? 11.2 : 7.6) * (s.crouch ? 0.55 : 1.0);
      s.x += (mx / Math.max(1, mLen)) * spd * dt;
      s.z += (mz / Math.max(1, mLen)) * spd * dt;
      s.walkPhase += dt * (s.crouch ? 6 : 12);
    }
    resolveCover(s, 0.65);
    s.mesh.position.set(s.x, s.crouch ? -0.35 : 0, s.z);
    s.mesh.rotation.y = s.yaw;
    s.legL.rotation.x = Math.sin(s.walkPhase) * 0.45 * (mLen > 0.1 ? 1 : 0);
    s.legR.rotation.x = -s.legL.rotation.x;
  }

  // Bullets
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.life -= dt;
    b.x += b.vx * dt; b.z += b.vz * dt;
    b.m.position.set(b.x, b.y, b.z);
    let kill = b.life <= 0 || hitsCoverPoint(b.x, b.y, b.z);
    if (!kill) {
      for (const s of soldiers) {
        if (!s.alive || s.team === b.team) continue;
        const hitR = s.crouch ? 0.55 : 0.85;
        if (Math.hypot(b.x - s.x, b.z - s.z) <= hitR) {
          kill = true;
          s.hp -= b.dmg;
          spawnSpark(b.x, b.y, b.z, 0xff9f43, 3, 5);
          if (s.hp <= 0) {
            s.alive = false; s.respawn = 4.0;
            if (b.ownerId === player.id) pushFeed(`撃破！ (${s.team.toUpperCase()})`, '#4dff91');
          }
          break;
        }
      }
    }
    if (kill) { scene.remove(b.m); bullets.splice(i, 1); }
  }

  // Grenades
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    g.timer -= dt;
    g.vy -= 19.6 * dt;
    g.x += g.vx * dt; g.y = Math.max(0.25, g.y + g.vy * dt); g.z += g.vz * dt;
    if (g.y <= 0.26) { g.vx *= 0.65; g.vz *= 0.65; g.vy = Math.abs(g.vy) * 0.25; }
    g.m.position.set(g.x, g.y, g.z);
    if (g.timer <= 0) {
      audio.boom();
      spawnSpark(g.x, 1.0, g.z, 0xff7033, 18, 14);
      for (const s of soldiers) {
        if (!s.alive || s.team === g.team) continue;
        const d = Math.hypot(s.x - g.x, s.z - g.z);
        if (d < 9.5) {
          s.hp -= Math.round(110 * (1 - d / 10));
          if (s.hp <= 0) {
            s.alive = false; s.respawn = 4.0;
            if (g.ownerId === player.id) pushFeed('手榴弾で撃破！', '#ffd24d');
          }
        }
      }
      scene.remove(g.m); grenades.splice(i, 1);
    }
  }

  // Sparks
  for (let i = fx.length - 1; i >= 0; i--) {
    const p = fx[i];
    p.life -= dt; p.vy -= 18 * dt;
    p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
    if (p.life <= 0) { scene.remove(p.m); fx.splice(i, 1); }
  }

  // Capture flags
  flagVisuals.forEach(({ f, ringMat, clothMat }) => {
    let b = 0, r = 0;
    for (const s of soldiers) {
      if (!s.alive) continue;
      if (Math.hypot(s.x - f.x, s.z - f.z) <= f.r) (s.team === 'blue' ? b++ : r++);
    }
    if (b > 0 && r === 0) f.progress = Math.min(100, f.progress + (12 + b * 5) * dt);
    if (r > 0 && b === 0) f.progress = Math.max(-100, f.progress - (12 + r * 5) * dt);
    if (f.progress >= 100) f.owner = 'blue';
    else if (f.progress <= -100) f.owner = 'red';
    const col = f.owner === 'blue' ? 0x4ca3ff : f.owner === 'red' ? 0xff6b5c : 0xeef4fa;
    ringMat.color.setHex(col); clothMat.color.setHex(col);
    if (f.owner === 'blue') blueScore += dt * 1.5;
    if (f.owner === 'red') redScore += dt * 1.5;
  });

  // Camera smoothly follows player (angled top-down ~48 deg)
  const targetCamX = player.x;
  const targetCamZ = player.z + 28;
  camera.position.x += (targetCamX - camera.position.x) * Math.min(1, dt * 6);
  camera.position.y = 33;
  camera.position.z += (targetCamZ - camera.position.z) * Math.min(1, dt * 6);
  camera.lookAt(camera.position.x, 0, camera.position.z - 27);

  renderer.render(scene, camera);

  // HUD
  const w = window.innerWidth, h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  // Score bar
  ctx.fillStyle = 'rgba(8,14,20,0.72)';
  ctx.fillRect(w * 0.5 - 125, 10, 250, 28);
  ctx.font = '800 13px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left'; ctx.fillStyle = '#5eb0ff'; ctx.fillText(`BLUE ${Math.floor(blueScore)}`, w * 0.5 - 114, 24);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffe082'; ctx.fillText('A B C', w * 0.5, 24);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ff7a6b'; ctx.fillText(`${Math.floor(redScore)} RED`, w * 0.5 + 114, 24);

  // Squad bar (bottom-left)
  const mySquad = soldiers.filter((s) => s.squadId === 0);
  const sy = touchOn ? h - 165 : h - 78;
  ctx.fillStyle = 'rgba(8,14,20,0.74)';
  ctx.fillRect(12, sy, 212, 66);
  ctx.font = '700 11px sans-serif';
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffe082';
  ctx.fillText(`命令: ${ORDER_LABEL[playerOrder]}`, 20, sy + 16);
  mySquad.forEach((m, i) => {
    const px = 20 + i * 38;
    ctx.fillStyle = m.alive ? (m.isPlayer ? '#4dff91' : '#5eb0ff') : '#555';
    ctx.fillRect(px, sy + 26, 32, 10);
    if (m.alive) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      const missing = 1 - m.hp / m.maxHp;
      if (missing > 0) ctx.fillRect(px + 32 * (1 - missing), sy + 26, 32 * missing, 10);
    }
  });
  ctx.fillStyle = '#eef4fa';
  ctx.font = '700 11px monospace';
  ctx.fillText(`AMMO ${player.reload > 0 ? 'RELOAD' : `${player.ammo}/${player.maxAmmo}`}  GRN:${player.grenades}`, 20, sy + 53);

  // Feed
  killFeed.forEach((k, i) => {
    k.t -= dt;
    ctx.font = '700 12px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = k.col || '#fff';
    ctx.fillText(k.text, w - 14, 28 + i * 18);
  });
  while (killFeed.length && killFeed[killFeed.length - 1].t <= 0) killFeed.pop();

  if (!touchOn) {
    ctx.strokeStyle = '#ffe082';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(mouseScreen.x, mouseScreen.y, 10, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
