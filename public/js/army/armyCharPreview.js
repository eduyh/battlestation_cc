// Interactive 3D Character Style Comparison Showcase for BATTLE STATION : ARMY
// Compares Pattern A (5.8-head diorama miniature) vs Pattern B (4.4-head toy soldier)
// across painted and classic "Green Army Men" molded plastic finishes.
import * as THREE from 'three';
import { createArmyTextures } from './armyTextures.js';
import {
  SOLDIER_STYLE_SPECS,
  createStyledSoldierMesh,
  setStyledSoldierBase,
  animateStyledSoldier,
} from './armySoldierStyles.js';

const CAMERA_PRESETS = Object.freeze({
  front: { yaw: 0.0, pitch: 0.14, dist: 4.35, targetY: 0.94 },
  side: { yaw: 0.95, pitch: 0.18, dist: 4.25, targetY: 0.95 },
  back: { yaw: Math.PI - 0.14, pitch: 0.20, dist: 4.35, targetY: 0.95 },
  mid20: { yaw: 0.0, pitch: 0.06, dist: 20.0, targetY: 1.02 },
  far40: { yaw: 0.0, pitch: 0.045, dist: 40.0, targetY: 1.05 },
});

const state = {
  finish: 'painted',
  pose: 'idle',
  classId: 'rifleman',
  lineup: 'both',
  withBase: false,
  showCover: false,
  preset: 'front',
};

const canvas = document.getElementById('gl-canvas');
const labelLayer = document.getElementById('label-layer');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c3);
scene.fog = new THREE.Fog(0x9fb4c3, 28, 92);

const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 160);

// Warm Normandy afternoon lighting + soft cool rim for silhouette clarity
const hemi = new THREE.HemisphereLight(0xeef6ff, 0x5c5b48, 0.92);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff1d6, 1.75);
sun.position.set(-7.5, 11.5, -8.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 36;
sun.shadow.camera.left = -7.5;
sun.shadow.camera.right = 7.5;
sun.shadow.camera.top = 6.5;
sun.shadow.camera.bottom = -4.5;
sun.shadow.bias = -0.0005;
scene.add(sun);

const rim = new THREE.DirectionalLight(0xbfd8f5, 0.62);
rim.position.set(6, 5, 8);
scene.add(rim);

// Grounded diorama stage using existing procedural Normandy textures
const tex = createArmyTextures();
tex.grass.repeat.set(10, 10);
tex.cobble.repeat.set(4, 3);
tex.sandbag.repeat.set(3, 1);

const outerGround = new THREE.Mesh(
  new THREE.CircleGeometry(64, 48),
  new THREE.MeshStandardMaterial({ map: tex.grass, roughness: 0.96, metalness: 0.0 }),
);
outerGround.rotation.x = -Math.PI / 2;
outerGround.position.y = -0.012;
outerGround.receiveShadow = true;
scene.add(outerGround);

const court = new THREE.Mesh(
  new THREE.BoxGeometry(10.5, 0.04, 6.2),
  new THREE.MeshStandardMaterial({ map: tex.cobble, roughness: 0.92, metalness: 0.02 }),
);
court.position.set(0, -0.02, 0);
court.receiveShadow = true;
scene.add(court);

// Subtle center divider line on ground to distinguish Pattern A (left) vs B (right)
const dividerMat = new THREE.MeshStandardMaterial({ color: 0xe6d4a8, roughness: 0.85, transparent: true, opacity: 0.55 });
const divider = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.008, 3.8), dividerMat);
divider.position.set(0, 0.004, 0);
scene.add(divider);

// Scale-reference props group (1.18m sandbag cover wall + height ruler pole)
const coverGroup = new THREE.Group();
coverGroup.visible = false;
scene.add(coverGroup);

const sandbagMat = new THREE.MeshStandardMaterial({ map: tex.sandbag, roughness: 0.95, metalness: 0.0 });
const bagWall = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.18, 0.42), sandbagMat);
bagWall.position.set(0, 0.59, -0.82);
bagWall.castShadow = true;
bagWall.receiveShadow = true;
coverGroup.add(bagWall);

// Top sandbag bumps for silhouette authenticity
for (let i = -4; i <= 4; i++) {
  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.17, 0.44), sandbagMat);
  bag.position.set(i * 0.60, 1.12, -0.82 + (i % 2) * 0.02);
  bag.rotation.z = (i % 2 ? 1 : -1) * 0.025;
  bag.castShadow = true;
  bag.receiveShadow = true;
  coverGroup.add(bag);
}

// Height ruler pole (1.0m / 1.5m / 1.74m marks) on right flank
function makeRulerSprite(text) {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 48;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(12, 18, 26, 0.82)';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = 'rgba(255, 224, 150, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, c.width - 3, c.height - 3);
  ctx.fillStyle = '#f8e9be';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2 + 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(0.76, 0.23, 1);
  return sp;
}

const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c343a, roughness: 0.6, metalness: 0.3 });
const tickMat = new THREE.MeshBasicMaterial({ color: 0xf6d379 });
const rulerX = 3.05;
const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.92, 8), poleMat);
pole.position.set(rulerX, 0.96, -0.35);
coverGroup.add(pole);

for (const h of [
  { y: 1.0, label: '1.00m' },
  { y: 1.18, label: '1.18m 土嚢' },
  { y: 1.64, label: '1.64m B' },
  { y: 1.74, label: '1.74m A' },
]) {
  const tick = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.018), tickMat);
  tick.position.set(rulerX - 0.10, h.y, -0.35);
  const sp = makeRulerSprite(h.label);
  sp.position.set(rulerX + 0.44, h.y, -0.35);
  coverGroup.add(tick, sp);
}

// Distant Normandy hedges & backdrop silhouettes for scale context in 20m/40m views
const hedgeMat = new THREE.MeshStandardMaterial({ map: tex.hedge, roughness: 0.95 });
for (const hx of [-11, -5.5, 5.5, 11]) {
  const hedge = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.9, 1.6), hedgeMat);
  hedge.position.set(hx, 0.95, 7.2);
  hedge.receiveShadow = true;
  hedge.castShadow = true;
  scene.add(hedge);
}
const wallMat = new THREE.MeshStandardMaterial({ map: tex.limestone, roughness: 0.92 });
const ruinWall = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.8, 1.1), wallMat);
ruinWall.position.set(-7.5, 1.9, 9.5);
ruinWall.castShadow = true;
ruinWall.receiveShadow = true;
scene.add(ruinWall);

const brickMat = new THREE.MeshStandardMaterial({ map: tex.brick, roughness: 0.92 });
const cottage = new THREE.Mesh(new THREE.BoxGeometry(6.0, 4.2, 4.2), brickMat);
cottage.position.set(7.8, 2.1, 10.6);
cottage.castShadow = true;
cottage.receiveShadow = true;
const roof = new THREE.Mesh(
  new THREE.ConeGeometry(4.5, 2.2, 4),
  new THREE.MeshStandardMaterial({ map: tex.roofTile, roughness: 0.9 }),
);
roof.rotation.y = Math.PI / 4;
roof.position.set(7.8, 5.3, 10.6);
roof.castShadow = true;
scene.add(cottage, roof);

// Soldier stage & floating HTML labels
const soldierGroup = new THREE.Group();
scene.add(soldierGroup);
let activeRigs = [];
let groupLabels = [];

function clearSoldiers() {
  while (soldierGroup.children.length) {
    soldierGroup.remove(soldierGroup.children[0]);
  }
  activeRigs = [];
  groupLabels = [];
  if (labelLayer) labelLayer.innerHTML = '';
}

function makeLabelEl(text, clsName) {
  const el = document.createElement('div');
  el.className = clsName;
  el.textContent = text;
  labelLayer.appendChild(el);
  return el;
}

function rebuildSoldiers() {
  clearSoldiers();

  const placements = [];
  if (state.lineup === 'both') {
    // Viewer looks from -Z toward +Z: left on screen is +X!
    placements.push(
      { x: 1.55, z: 0.0, style: 'diorama', team: 'blue', tag: 'Allies' },
      { x: 0.72, z: 0.0, style: 'diorama', team: 'red', tag: 'Axis' },
      { x: -0.72, z: 0.0, style: 'toy', team: 'blue', tag: 'Allies' },
      { x: -1.55, z: 0.0, style: 'toy', team: 'red', tag: 'Axis' },
    );
    groupLabels.push(
      {
        pos: new THREE.Vector3(1.135, 2.18, 0),
        el: makeLabelEl(SOLDIER_STYLE_SPECS.diorama.label, 'group-tag tag-a'),
      },
      {
        pos: new THREE.Vector3(-1.135, 2.10, 0),
        el: makeLabelEl(SOLDIER_STYLE_SPECS.toy.label, 'group-tag tag-b'),
      },
    );
  } else {
    const team = state.lineup === 'red' ? 'red' : 'blue';
    const teamText = team === 'blue' ? 'Allies' : 'Axis';
    placements.push(
      { x: 0.78, z: 0.0, style: 'diorama', team, tag: `${teamText} · A` },
      { x: -0.78, z: 0.0, style: 'toy', team, tag: `${teamText} · B` },
    );
    groupLabels.push(
      {
        pos: new THREE.Vector3(0.78, 2.18, 0),
        el: makeLabelEl(SOLDIER_STYLE_SPECS.diorama.label, 'group-tag tag-a'),
      },
      {
        pos: new THREE.Vector3(-0.78, 2.10, 0),
        el: makeLabelEl(SOLDIER_STYLE_SPECS.toy.label, 'group-tag tag-b'),
      },
    );
  }

  for (const p of placements) {
    const rig = createStyledSoldierMesh({
      style: p.style,
      finish: state.finish,
      team: p.team,
      classId: state.classId,
      withBase: state.withBase,
    });
    rig.root.position.set(p.x, 0, p.z);
    // Subtle slight angle for natural studio lineup
    rig.root.rotation.y = p.team === 'blue' ? -0.10 : 0.10;
    soldierGroup.add(rig.root);

    const tagEl = makeLabelEl(p.tag, `unit-tag ${p.team === 'blue' ? 'us' : 'ger'}`);
    activeRigs.push({
      rig,
      baseX: p.x,
      tagEl,
      tagY: p.style === 'toy' ? 1.84 : 1.94,
    });
  }

  coverGroup.visible = state.showCover;
  syncControlUI();
}

// Orbit camera state
const orbit = {
  yaw: CAMERA_PRESETS.front.yaw,
  pitch: CAMERA_PRESETS.front.pitch,
  dist: CAMERA_PRESETS.front.dist,
  targetY: CAMERA_PRESETS.front.targetY,
  goalYaw: CAMERA_PRESETS.front.yaw,
  goalPitch: CAMERA_PRESETS.front.pitch,
  goalDist: CAMERA_PRESETS.front.dist,
  goalTargetY: CAMERA_PRESETS.front.targetY,
  lerping: false,
};

function applyCameraPreset(presetId) {
  const pr = CAMERA_PRESETS[presetId] || CAMERA_PRESETS.front;
  state.preset = presetId;
  orbit.goalYaw = pr.yaw;
  orbit.goalPitch = pr.pitch;
  orbit.goalDist = pr.dist;
  orbit.goalTargetY = pr.targetY;
  orbit.lerping = true;
  syncControlUI();
}

function updateCameraTransform() {
  const cp = Math.cos(orbit.pitch);
  const sp = Math.sin(orbit.pitch);
  camera.position.set(
    Math.sin(orbit.yaw) * cp * orbit.dist,
    orbit.targetY + sp * orbit.dist,
    -Math.cos(orbit.yaw) * cp * orbit.dist,
  );
  camera.lookAt(0, orbit.targetY, 0);
}

// Pointer drag orbit + wheel / pinch zoom
const pointers = new Map();
let lastPinchDist = null;

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (pointers.size === 2) {
    const pts = [...pointers.values()];
    lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }
});

canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  orbit.lerping = false;

  if (pointers.size === 1) {
    orbit.yaw += dx * 0.0085;
    orbit.pitch = Math.max(-0.04, Math.min(0.85, orbit.pitch + dy * 0.0065));
  } else if (pointers.size === 2) {
    const pts = [...pointers.values()];
    const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    if (lastPinchDist != null && d > 10) {
      orbit.dist = Math.max(1.8, Math.min(48, orbit.dist * (lastPinchDist / d)));
    }
    lastPinchDist = d;
  }
});

function releasePointer(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) lastPinchDist = null;
}
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  orbit.lerping = false;
  orbit.dist = Math.max(1.8, Math.min(48, orbit.dist * (e.deltaY > 0 ? 1.12 : 0.89)));
}, { passive: false });

// UI button wiring
function syncControlUI() {
  document.querySelectorAll('[data-finish]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.finish === state.finish);
  });
  document.querySelectorAll('[data-pose]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.pose === state.pose);
  });
  document.querySelectorAll('[data-class]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.class === state.classId);
  });
  document.querySelectorAll('[data-lineup]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lineup === state.lineup);
  });
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === state.preset);
  });

  const baseBtn = document.getElementById('btn-base-toggle');
  if (baseBtn) {
    baseBtn.textContent = `丸台座: ${state.withBase ? 'ON' : 'OFF'}`;
    baseBtn.classList.toggle('active', state.withBase);
  }
  const coverBtn = document.getElementById('btn-cover-toggle');
  if (coverBtn) {
    coverBtn.textContent = `土嚢(1.18m): ${state.showCover ? 'ON' : 'OFF'}`;
    coverBtn.classList.toggle('active', state.showCover);
  }

  const distBadge = document.getElementById('dist-badge');
  if (distBadge) {
    distBadge.textContent = `距離: ${orbit.dist.toFixed(1)}m`;
  }
}

document.querySelectorAll('[data-finish]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.finish = btn.dataset.finish;
    rebuildSoldiers();
  });
});
document.querySelectorAll('[data-pose]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.pose = btn.dataset.pose;
    if (state.pose === 'crouch' && !state.showCover) {
      state.showCover = true;
      coverGroup.visible = true;
    }
    syncControlUI();
  });
});
document.querySelectorAll('[data-class]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.classId = btn.dataset.class;
    rebuildSoldiers();
  });
});
document.querySelectorAll('[data-lineup]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.lineup = btn.dataset.lineup;
    rebuildSoldiers();
  });
});
document.querySelectorAll('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    applyCameraPreset(btn.dataset.preset);
  });
});

document.getElementById('btn-base-toggle')?.addEventListener('click', () => {
  state.withBase = !state.withBase;
  for (const item of activeRigs) setStyledSoldierBase(item.rig, state.withBase);
  syncControlUI();
});

document.getElementById('btn-cover-toggle')?.addEventListener('click', () => {
  state.showCover = !state.showCover;
  coverGroup.visible = state.showCover;
  syncControlUI();
});

const dockToggle = document.getElementById('btn-dock-toggle');
const dockBody = document.getElementById('dock-body');
dockToggle?.addEventListener('click', () => {
  const hidden = dockBody.classList.toggle('collapsed');
  dockToggle.textContent = hidden ? '操作を開く ▲' : '操作を畳む ▼';
});

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
window.addEventListener('resize', resize);

const tmpV = new THREE.Vector3();
function projectLabels(w, h) {
  for (const gl of groupLabels) {
    tmpV.copy(gl.pos).project(camera);
    const visible = tmpV.z > -1 && tmpV.z < 1 && orbit.dist < 26;
    gl.el.style.display = visible ? 'block' : 'none';
    if (visible) {
      gl.el.style.left = `${(tmpV.x * 0.5 + 0.5) * w}px`;
      gl.el.style.top = `${(-tmpV.y * 0.5 + 0.5) * h}px`;
    }
  }
  for (const item of activeRigs) {
    const drop = state.pose === 'crouch' ? (item.rig.style === 'toy' ? 0.30 : 0.38) : 0;
    tmpV.set(item.baseX, item.tagY - drop + (state.withBase ? 0.04 : 0), 0).project(camera);
    const visible = tmpV.z > -1 && tmpV.z < 1 && orbit.dist < 22 && state.pose !== 'ko';
    item.tagEl.style.display = visible ? 'block' : 'none';
    if (visible) {
      item.tagEl.style.left = `${(tmpV.x * 0.5 + 0.5) * w}px`;
      item.tagEl.style.top = `${(-tmpV.y * 0.5 + 0.5) * h}px`;
    }
  }
}

resize();
rebuildSoldiers();
updateCameraTransform();

let lastT = performance.now();
let elapsed = 0;
let badgeTimer = 0;

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  elapsed += dt;

  if (orbit.lerping) {
    const k = Math.min(1, dt * 7.5);
    orbit.yaw += (orbit.goalYaw - orbit.yaw) * k;
    orbit.pitch += (orbit.goalPitch - orbit.pitch) * k;
    orbit.dist += (orbit.goalDist - orbit.dist) * k;
    orbit.targetY += (orbit.goalTargetY - orbit.targetY) * k;
    if (
      Math.abs(orbit.goalYaw - orbit.yaw) < 0.002 &&
      Math.abs(orbit.goalPitch - orbit.pitch) < 0.002 &&
      Math.abs(orbit.goalDist - orbit.dist) < 0.02
    ) {
      orbit.lerping = false;
    }
  }

  updateCameraTransform();

  for (let i = 0; i < activeRigs.length; i++) {
    animateStyledSoldier(activeRigs[i].rig, state.pose, elapsed + i * 0.25);
  }

  renderer.render(scene, camera);
  projectLabels(window.innerWidth, window.innerHeight);

  badgeTimer += dt;
  if (badgeTimer > 0.12) {
    badgeTimer = 0;
    const distBadge = document.getElementById('dist-badge');
    if (distBadge) distBadge.textContent = `距離: ${orbit.dist.toFixed(1)}m`;
  }
}
requestAnimationFrame(tick);
