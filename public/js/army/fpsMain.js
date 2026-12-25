// Prototype 2: BATTLE STATION : ARMY — Low-Poly Field FPS / TPS (10v10)
import * as THREE from 'three';

const FIELD_HALF = 85;
const COVERS = [
  { x: -16, z: -12, w: 12, d: 2.0, h: 1.35, col: 0x9b8963 },
  { x: 16, z: 12, w: 12, d: 2.0, h: 1.35, col: 0x9b8963 },
  { x: 0, z: -24, w: 10, d: 2.0, h: 1.4, col: 0x8e8372 },
  { x: 0, z: 24, w: 10, d: 2.0, h: 1.4, col: 0x8e8372 },
  { x: -30, z: 0, w: 4, d: 14, h: 3.4, col: 0x7b7264 },
  { x: 30, z: 0, w: 4, d: 14, h: 3.4, col: 0x7b7264 },
  { x: -10, z: 4, w: 3, d: 3, h: 1.5, col: 0x6b563a },
  { x: 10, z: -4, w: 3, d: 3, h: 1.5, col: 0x6b563a },
  { x: -46, z: -26, w: 10, d: 5, h: 3.6, col: 0x7d7466 },
  { x: 46, z: 26, w: 10, d: 5, h: 3.6, col: 0x7d7466 },
];

const FLAGS = [
  { id: 'A', x: -42, z: -12, owner: 'blue' },
  { id: 'B', x: 0, z: 0, owner: null },
  { id: 'C', x: 42, z: 12, owner: 'red' },
];

class FpsAudio {
  constructor() { this.ctx = null; }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  rifle(mine = true) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(mine ? 240 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.06);
    g.gain.setValueAtTime(mine ? 0.16 : 0.04, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.07);
  }
  hit() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.055);
  }
  boom() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + 0.4);
    g.gain.setValueAtTime(0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now); osc.stop(now + 0.45);
  }
}

const audio = new FpsAudio();
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

// Three.js scene
const glCanvas = document.getElementById('gl-canvas');
const hudCanvas = document.getElementById('hud-canvas');
const ctx = hudCanvas.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x90b5d2);
scene.fog = new THREE.FogExp2(0x9bb5c7, 0.0075);

const camera = new THREE.PerspectiveCamera(72, 1, 0.1, 320);
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xeef6ff, 0x4b5539, 1.0));
const sun = new THREE.DirectionalLight(0xfff1d4, 1.25);
sun.position.set(55, 80, 40);
scene.add(sun);

// FPS rifle viewmodel attached to camera
const viewGun = new THREE.Group();
const vgBody = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.56), new THREE.MeshLambertMaterial({ color: 0x3b352c }));
const vgBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.42), new THREE.MeshLambertMaterial({ color: 0x22262a }));
vgBarrel.position.set(0, 0.035, -0.45);
viewGun.add(vgBody, vgBarrel);
viewGun.position.set(0.24, -0.22, -0.46);
camera.add(viewGun);

// Ground + slight perimeter hills
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(FIELD_HALF * 2.4, FIELD_HALF * 2.4),
  new THREE.MeshLambertMaterial({ color: 0x5c6e44 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

for (const c of COVERS) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), new THREE.MeshLambertMaterial({ color: c.col }));
  m.position.set(c.x, c.h * 0.5, c.z);
  scene.add(m);
}
for (let i = 0; i < 26; i++) {
  const ang = (i / 26) * Math.PI * 2;
  const dist = 68 + (i % 3) * 8;
  const g = new THREE.Group();
  g.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
  const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 3.4, 5), new THREE.MeshLambertMaterial({ color: 0x533e2a }));
  tr.position.y = 1.7;
  const cr = new THREE.Mesh(new THREE.ConeGeometry(2.8, 6.4, 6), new THREE.MeshLambertMaterial({ color: 0x2f5328 }));
  cr.position.y = 5.4;
  g.add(tr, cr);
  scene.add(g);
}
for (const f of FLAGS) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 9.5, 6), new THREE.MeshBasicMaterial({ color: 0xe6eef7 }));
  pole.position.set(f.x, 4.75, f.z);
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 2.0),
    new THREE.MeshBasicMaterial({ color: f.owner === 'blue' ? 0x4ca3ff : f.owner === 'red' ? 0xff6b5c : 0xffffff, side: THREE.DoubleSide })
  );
  cloth.position.set(f.x + 1.6, 8.4, f.z);
  scene.add(pole, cloth);
}

// Blocky low-poly soldier mesh
function makeBody(team) {
  const g = new THREE.Group();
  const col = team === 'blue' ? 0x3b7fd4 : 0xd44b3e;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.0, 0.44), new THREE.MeshLambertMaterial({ color: col }));
  torso.position.y = 1.1;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), new THREE.MeshLambertMaterial({ color: 0xebd1b2 }));
  head.position.y = 1.84;
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.24, 0.54), new THREE.MeshLambertMaterial({ color: team === 'blue' ? 0x2c4259 : 0x52312f }));
  helmet.position.y = 2.06;
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.65, 0.24), new THREE.MeshLambertMaterial({ color: 0x2d3328 }));
  legL.position.set(-0.18, 0.32, 0);
  const legR = legL.clone();
  legR.position.x = 0.18;
  const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 1.1), new THREE.MeshLambertMaterial({ color: 0x25282c }));
  rifle.position.set(0.32, 1.24, -0.45);
  g.add(torso, head, helmet, legL, legR, rifle);
  scene.add(g);
  return { g, legL, legR };
}

const player = {
  x: -54, y: 0, z: 0, vy: 0,
  yaw: -Math.PI / 2, pitch: 0,
  hp: 100, maxHp: 100,
  ammo: 30, maxAmmo: 30, reload: 0, fireCd: 0, grenades: 3,
  crouch: false, onGround: true, viewMode: 'fps',
  recoil: 0, walkPhase: 0, meshObj: makeBody('blue'),
};

const bots = [];
for (let i = 0; i < 19; i++) {
  const team = i < 9 ? 'blue' : 'red';
  const m = makeBody(team);
  bots.push({
    id: i + 1, team,
    x: team === 'blue' ? -54 + (Math.random() - 0.5) * 16 : 54 + (Math.random() - 0.5) * 16,
    z: (Math.random() - 0.5) * 44,
    yaw: team === 'blue' ? -Math.PI / 2 : Math.PI / 2,
    hp: 75, maxHp: 75, alive: true, respawn: 0,
    fireCd: Math.random() * 0.8, strafe: Math.random() < 0.5 ? 1 : -1,
    walkPhase: Math.random() * 6,
    meshObj: m,
  });
}

const tracers = [];
const grenades = [];
let blueKills = 0, redKills = 0, hitMarker = 0;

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
        obj.x += (dx / d) * (r - d); obj.z += (dz / d) * (r - d);
      } else obj.x = minX - r;
    }
  }
  obj.x = Math.max(-FIELD_HALF + 4, Math.min(FIELD_HALF - 4, obj.x));
  obj.z = Math.max(-FIELD_HALF + 4, Math.min(FIELD_HALF - 4, obj.z));
}

function hitsCover(x, y, z) {
  for (const c of COVERS) {
    if (y > c.h) continue;
    if (Math.abs(x - c.x) <= c.w * 0.5 && Math.abs(z - c.z) <= c.d * 0.5) return true;
  }
  return false;
}

function spawnTracer(p0, p1, col = 0xffe48a) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = Math.max(0.5, dir.length());
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.06, Math.min(6, len)),
    new THREE.MeshBasicMaterial({ color: col })
  );
  mesh.position.copy(p0).addScaledVector(dir, 0.5);
  mesh.lookAt(p1);
  scene.add(mesh);
  tracers.push({ mesh, life: 0.08 });
}

function firePlayer() {
  if (player.fireCd > 0 || player.reload > 0) return;
  if (player.ammo <= 0) { player.reload = 1.5; return; }
  player.ammo--;
  player.fireCd = 0.11;
  player.recoil = 1.0;
  audio.rifle(true);

  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ')).normalize();
  const origin = new THREE.Vector3(player.x, player.y + (player.crouch ? 1.15 : 1.72), player.z);
  let bestT = 120;
  let hitBot = null;

  for (let d = 1.5; d < bestT; d += 1.5) {
    if (hitsCover(origin.x + dir.x * d, origin.y + dir.y * d, origin.z + dir.z * d)) { bestT = d; break; }
  }
  for (const b of bots) {
    if (!b.alive || b.team === 'blue') continue;
    const tx = b.x - origin.x, ty = 1.25 - origin.y, tz = b.z - origin.z;
    const proj = tx * dir.x + ty * dir.y + tz * dir.z;
    if (proj <= 0 || proj >= bestT) continue;
    const perp = Math.hypot(tx - dir.x * proj, ty - dir.y * proj, tz - dir.z * proj);
    if (perp < 0.85) { bestT = proj; hitBot = b; }
  }

  const endPt = origin.clone().addScaledVector(dir, bestT);
  spawnTracer(origin.clone().addScaledVector(dir, 1.2), endPt, 0xffe48a);
  if (hitBot) {
    hitMarker = 0.18;
    audio.hit();
    hitBot.hp -= 38;
    if (hitBot.hp <= 0) { hitBot.alive = false; hitBot.respawn = 4.5; blueKills++; }
  }
}

function throwGrenade() {
  if (player.grenades <= 0) return;
  player.grenades--;
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(player.pitch + 0.18, player.yaw, 0, 'YXZ')).normalize();
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), new THREE.MeshLambertMaterial({ color: 0x3b4d32 }));
  m.position.set(player.x, player.y + 1.5, player.z);
  scene.add(m);
  grenades.push({ m, x: player.x, y: player.y + 1.5, z: player.z, vx: dir.x * 22, vy: dir.y * 22, vz: dir.z * 22, timer: 1.4 });
}

// Controls
const keys = new Set();
let mouseFire = false, mouseAds = false, dragging = false;
let touchOn = 'ontouchstart' in window && window.innerWidth < 1024;
let touchMove = { x: 0, z: 0 }, touchFire = false, touchAds = false;
const touchOverlay = document.getElementById('army-touch');
if (touchOn) touchOverlay?.classList.add('on');
document.getElementById('btn-touch-toggle')?.addEventListener('click', () => {
  touchOn = !touchOn;
  touchOverlay?.classList.toggle('on', touchOn);
});
document.getElementById('btn-view-toggle')?.addEventListener('click', () => {
  player.viewMode = player.viewMode === 'fps' ? 'tps' : 'fps';
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyV') player.viewMode = player.viewMode === 'fps' ? 'tps' : 'fps';
  if (e.code === 'KeyR' && player.ammo < player.maxAmmo) player.reload = 1.5;
  if (e.code === 'KeyG') throwGrenade();
  if (e.code === 'Space' && player.onGround) { player.vy = 7.4; player.onGround = false; }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

glCanvas.addEventListener('mousedown', (e) => {
  if (!touchOn && document.pointerLockElement !== glCanvas) {
    glCanvas.requestPointerLock?.();
  }
  if (e.button === 0) { mouseFire = true; dragging = true; }
  if (e.button === 2) mouseAds = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) { mouseFire = false; dragging = false; }
  if (e.button === 2) mouseAds = false;
});
glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === glCanvas || dragging) {
    const sens = (mouseAds ? 0.0014 : 0.0026);
    player.yaw -= e.movementX * sens;
    player.pitch = Math.max(-1.0, Math.min(1.0, player.pitch - e.movementY * sens));
  }
});

// Touch controls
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
let lookTid = null, lastLx = 0, lastLy = 0;
glCanvas.addEventListener('touchstart', (e) => {
  if (!touchOn) return;
  const t = e.changedTouches[0];
  if (t.clientX > window.innerWidth * 0.35) { lookTid = t.identifier; lastLx = t.clientX; lastLy = t.clientY; }
}, { passive: true });
glCanvas.addEventListener('touchmove', (e) => {
  if (!touchOn) return;
  for (const t of e.changedTouches) {
    if (t.identifier === lookTid) {
      player.yaw -= (t.clientX - lastLx) * 0.0045;
      player.pitch = Math.max(-0.95, Math.min(0.95, player.pitch - (t.clientY - lastLy) * 0.004));
      lastLx = t.clientX; lastLy = t.clientY;
    }
  }
}, { passive: true });
glCanvas.addEventListener('touchend', (e) => { for (const t of e.changedTouches) if (t.identifier === lookTid) lookTid = null; });
const hold = (id, fn) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(true); }, { passive: false });
  el.addEventListener('touchend', (e) => { e.preventDefault(); fn(false); }, { passive: false });
};
hold('at-fire', (v) => { touchFire = v; });
document.getElementById('at-ads')?.addEventListener('click', () => { touchAds = !touchAds; });
document.getElementById('at-view')?.addEventListener('click', () => { player.viewMode = player.viewMode === 'fps' ? 'tps' : 'fps'; });
document.getElementById('at-gren')?.addEventListener('click', throwGrenade);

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

let prevR3 = false, prevX = false;
let lastMs = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  lastMs = now;
  if (player.fireCd > 0) player.fireCd -= dt;
  if (player.reload > 0) { player.reload -= dt; if (player.reload <= 0) player.ammo = player.maxAmmo; }
  if (player.recoil > 0) player.recoil = Math.max(0, player.recoil - dt * 8);
  if (hitMarker > 0) hitMarker = Math.max(0, hitMarker - dt);

  // Gamepad
  const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
  let padFwd = 0, padStrafe = 0, padFire = false, padAds = false, padCrouch = false;
  if (pad) {
    const dz = (v) => (Math.abs(v) < 0.12 ? 0 : v);
    padStrafe = dz(pad.axes[0] || 0);
    padFwd = -dz(pad.axes[1] || 0);
    player.yaw -= dz(pad.axes[2] || 0) * 2.2 * dt;
    player.pitch = Math.max(-0.95, Math.min(0.95, player.pitch - dz(pad.axes[3] || 0) * 1.6 * dt));
    padAds = (pad.buttons[6]?.value || 0) > 0.25;
    padFire = (pad.buttons[7]?.value || 0) > 0.25;
    padCrouch = Boolean(pad.buttons[1]?.pressed);
    if (Boolean(pad.buttons[0]?.pressed) && player.onGround) { player.vy = 7.4; player.onGround = false; }
    const xBtn = Boolean(pad.buttons[2]?.pressed);
    if (xBtn && !prevX) throwGrenade();
    prevX = xBtn;
    const r3 = Boolean(pad.buttons[11]?.pressed);
    if (r3 && !prevR3) player.viewMode = player.viewMode === 'fps' ? 'tps' : 'fps';
    prevR3 = r3;
  }

  // Movement
  const fwdIn = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + padFwd - touchMove.z;
  const stIn = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + padStrafe + touchMove.x;
  player.crouch = keys.has('KeyC') || keys.has('ControlLeft') || padCrouch;
  const spd = player.crouch ? 4.4 : 8.5;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  player.x += (fx * fwdIn + rx * stIn) * spd * dt;
  player.z += (fz * fwdIn + rz * stIn) * spd * dt;
  resolveCover(player, 0.6);

  player.vy -= 19.6 * dt;
  player.y += player.vy * dt;
  if (player.y <= 0) { player.y = 0; player.vy = 0; player.onGround = true; }
  if (Math.hypot(fwdIn, stIn) > 0.1) player.walkPhase += dt * 11;

  const ads = mouseAds || padAds || touchAds;
  if (mouseFire || padFire || touchFire) firePlayer();

  // Bots AI
  for (const b of bots) {
    if (!b.alive) {
      b.meshObj.g.visible = false;
      b.respawn -= dt;
      if (b.respawn <= 0) {
        b.alive = true; b.hp = b.maxHp;
        b.x = b.team === 'blue' ? -56 : 56; b.z = (Math.random() - 0.5) * 40;
        b.meshObj.g.visible = true;
      }
      continue;
    }
    b.fireCd -= dt;
    let tgt = null, bestD = Infinity;
    const enemies = b.team === 'red' ? [player, ...bots.filter((o) => o.team === 'blue' && o.alive)] : bots.filter((o) => o.team === 'red' && o.alive);
    for (const e of enemies) {
      const d = Math.hypot(e.x - b.x, e.z - b.z);
      if (d < bestD) { bestD = d; tgt = e; }
    }
    if (tgt) {
      b.yaw = Math.atan2(-(tgt.x - b.x), -(tgt.z - b.z));
      if (bestD > 18) {
        b.x += (-Math.sin(b.yaw)) * 5.2 * dt;
        b.z += (-Math.cos(b.yaw)) * 5.2 * dt;
        b.walkPhase += dt * 9;
      } else {
        b.x += Math.cos(b.yaw) * b.strafe * 2.6 * dt;
        b.z += -Math.sin(b.yaw) * b.strafe * 2.6 * dt;
      }
      if (bestD < 34 && b.fireCd <= 0 && !hitsCover((b.x + tgt.x) * 0.5, 1.2, (b.z + tgt.z) * 0.5)) {
        b.fireCd = 0.55 + Math.random() * 0.4;
        spawnTracer(new THREE.Vector3(b.x, 1.3, b.z), new THREE.Vector3(tgt.x, 1.2, tgt.z), b.team === 'blue' ? 0x99ccff : 0xff8a7a);
        if (Math.random() < 0.25) {
          if (tgt === player) {
            player.hp -= 6;
            if (player.hp <= 0) { player.hp = player.maxHp; player.x = -54; player.z = 0; redKills++; }
          } else {
            tgt.hp -= 18;
            if (tgt.hp <= 0) { tgt.alive = false; tgt.respawn = 4.5; if (b.team === 'blue') blueKills++; else redKills++; }
          }
        }
      }
    }
    resolveCover(b, 0.65);
    b.meshObj.g.position.set(b.x, 0, b.z);
    b.meshObj.g.rotation.y = b.yaw;
    b.meshObj.legL.rotation.x = Math.sin(b.walkPhase) * 0.45;
    b.meshObj.legR.rotation.x = -b.meshObj.legL.rotation.x;
  }

  // Grenades
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    g.timer -= dt; g.vy -= 19.6 * dt;
    g.x += g.vx * dt; g.y = Math.max(0.18, g.y + g.vy * dt); g.z += g.vz * dt;
    if (g.y <= 0.2) { g.vx *= 0.65; g.vz *= 0.65; g.vy = Math.abs(g.vy) * 0.25; }
    g.m.position.set(g.x, g.y, g.z);
    if (g.timer <= 0) {
      audio.boom();
      for (const b of bots) {
        if (!b.alive || b.team === 'blue') continue;
        const d = Math.hypot(b.x - g.x, b.z - g.z);
        if (d < 9.5) {
          b.hp -= Math.round(115 * (1 - d / 10));
          if (b.hp <= 0) { b.alive = false; b.respawn = 4.5; blueKills++; hitMarker = 0.25; }
        }
      }
      scene.remove(g.m); grenades.splice(i, 1);
    }
  }

  for (let i = tracers.length - 1; i >= 0; i--) {
    tracers[i].life -= dt;
    if (tracers[i].life <= 0) { scene.remove(tracers[i].mesh); tracers.splice(i, 1); }
  }

  // Camera & viewmodel (FPS vs TPS)
  const targetFov = ads ? 42 : 72;
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 14);
  camera.updateProjectionMatrix();

  const eyeY = player.y + (player.crouch ? 1.12 : 1.72);
  if (player.viewMode === 'fps') {
    player.meshObj.g.visible = false;
    viewGun.visible = true;
    camera.position.set(player.x, eyeY, player.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = player.yaw;
    camera.rotation.x = player.pitch;
    viewGun.position.set(
      ads ? 0.0 : 0.24,
      ads ? -0.14 : -0.22 + Math.sin(player.walkPhase) * 0.008,
      -0.46 + player.recoil * 0.06
    );
  } else {
    player.meshObj.g.visible = true;
    viewGun.visible = false;
    player.meshObj.g.position.set(player.x, player.crouch ? -0.35 : 0, player.z);
    player.meshObj.g.rotation.y = player.yaw;
    player.meshObj.legL.rotation.x = Math.sin(player.walkPhase) * 0.4 * (Math.hypot(fwdIn, stIn) > 0.1 ? 1 : 0);
    player.meshObj.legR.rotation.x = -player.meshObj.legL.rotation.x;
    const dist = ads ? 2.4 : 4.2;
    const backX = Math.sin(player.yaw) * dist;
    const backZ = Math.cos(player.yaw) * dist;
    const rightX = Math.cos(player.yaw) * 0.72;
    const rightZ = -Math.sin(player.yaw) * 0.72;
    camera.position.set(player.x + backX + rightX, eyeY + 0.55 - player.pitch * 1.1, player.z + backZ + rightZ);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = player.yaw;
    camera.rotation.x = player.pitch;
  }

  renderer.render(scene, camera);

  // HUD
  const w = window.innerWidth, h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  // Crosshair
  const cx = w * 0.5, cy = h * 0.5;
  const gap = ads ? 4 : 9;
  ctx.strokeStyle = hitMarker > 0 ? '#ff5b4d' : 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - gap - 7, cy); ctx.lineTo(cx - gap, cy);
  ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + 7, cy);
  ctx.moveTo(cx, cy - gap - 7); ctx.lineTo(cx, cy - gap);
  ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + 7);
  ctx.stroke();

  if (hitMarker > 0) {
    ctx.strokeStyle = '#ff6b5c';
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 7); ctx.lineTo(cx - 3, cy - 3);
    ctx.moveTo(cx + 7, cy - 7); ctx.lineTo(cx + 3, cy - 3);
    ctx.moveTo(cx - 7, cy + 7); ctx.lineTo(cx - 3, cy + 3);
    ctx.moveTo(cx + 7, cy + 7); ctx.lineTo(cx + 3, cy + 3);
    ctx.stroke();
  }

  // Score bar
  ctx.fillStyle = 'rgba(8,14,20,0.72)';
  ctx.fillRect(w * 0.5 - 120, 10, 240, 28);
  ctx.font = '800 13px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left'; ctx.fillStyle = '#5eb0ff'; ctx.fillText(`BLUE ${blueKills}`, w * 0.5 - 110, 24);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffe082'; ctx.fillText(player.viewMode.toUpperCase(), w * 0.5, 24);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ff7a6b'; ctx.fillText(`${redKills} RED`, w * 0.5 + 110, 24);

  // HP / Ammo
  const by = touchOn ? h - 165 : h - 68;
  ctx.fillStyle = 'rgba(8,14,20,0.72)';
  ctx.fillRect(12, by, 196, 54);
  ctx.font = '800 12px monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#4dff91'; ctx.fillText(`HP ${Math.max(0, player.hp)}`, 22, by + 18);
  ctx.fillStyle = '#ffe082'; ctx.fillText(`AMMO ${player.reload > 0 ? 'RELOAD' : `${player.ammo}/${player.maxAmmo}`}  G:${player.grenades}`, 22, by + 38);
  ctx.restore();

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
