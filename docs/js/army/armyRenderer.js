// Three.js renderer for BATTLE STATION : ARMY (Ramelle Bridge — Normandy / Arnhem European town)
import * as THREE from 'three';
import { getArmyWeaponSpec } from '../../games/army/armyClasses.js';
import {
  ARMY_BRIDGES,
  ARMY_CANAL,
  ARMY_COVERS,
  ARMY_FLAGS,
  ARMY_MAP_HALF,
  ARMY_MAP_ID,
  ARMY_PILLBOX_ROOFS,
  ARMY_TREES,
  ARMY_WATER_LEVEL,
  getArmyGroundHeight,
  getArmyMap,
  getArmySmokeDensityAt,
  getArmyTerrainBaseHeight,
  getBridgeAt,
  getBridgeDeckY,
  isArmyCoverAlive,
  isLineBlockedByArmySmoke,
  normalizeArmyMapId,
  raycastArmyCover,
} from '../../games/army/armyTerrain.js';
import { ARMY_PEEK_MAX_RISE, getAimDir, getEyeHeight, getSoldierAdsOrigin, getSoldierPoseOffset } from '../../games/army/ArmyWorld.js';
import { animateSoldierRig, createFirstPersonWeapon, createSoldierMesh } from './armyMesh.js';
import { createArmyTextures } from './armyTextures.js';

function makeClockTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#e7dec6';
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#312f2a';
  ctx.lineWidth = 7;
  ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.strokeStyle = '#252320';
    ctx.lineWidth = i % 3 === 0 ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(64 + Math.sin(a) * 40, 64 - Math.cos(a) * 40);
    ctx.lineTo(64 + Math.sin(a) * 51, 64 - Math.cos(a) * 51);
    ctx.stroke();
  }
  ctx.strokeStyle = '#181818';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(64, 64); ctx.lineTo(86, 82);
  ctx.moveTo(64, 64); ctx.lineTo(42, 40);
  ctx.stroke();
  ctx.fillStyle = '#181818';
  ctx.beginPath();
  ctx.arc(64, 64, 5, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Pure-Three.js static mesh batcher: groups static meshes by Material and merges
// position/normal/uv into one BufferGeometry per material, cutting draw calls dramatically.
function mergeStaticByMaterial(rootGroup) {
  rootGroup.updateMatrixWorld(true);
  const buckets = new Map();
  rootGroup.traverse((node) => {
    if (!node.isMesh || !node.geometry || !node.material) return;
    if (Array.isArray(node.material)) return;
    let list = buckets.get(node.material);
    if (!list) {
      list = [];
      buckets.set(node.material, list);
    }
    list.push(node);
  });

  const mergedGroup = new THREE.Group();
  for (const [mat, meshes] of buckets.entries()) {
    const parts = [];
    let totalVerts = 0;
    let hasUv = false;
    for (const m of meshes) {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      if (!g.attributes.normal) g.computeVertexNormals();
      const pos = g.attributes.position;
      const nrm = g.attributes.normal;
      if (!pos || !nrm || pos.count <= 0) {
        g.dispose();
        continue;
      }
      const uv = g.attributes.uv || null;
      if (uv) hasUv = true;
      parts.push({ g, pos, nrm, uv });
      totalVerts += pos.count;
    }
    if (totalVerts === 0) continue;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;
    let off = 0;
    for (const p of parts) {
      positions.set(p.pos.array, off * 3);
      normals.set(p.nrm.array, off * 3);
      if (uvs && p.uv) uvs.set(p.uv.array, off * 2);
      off += p.pos.count;
      p.g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    if (uvs) geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    mergedGroup.add(new THREE.Mesh(geo, mat));
  }
  return mergedGroup;
}

function makeGableTriangle(span, rise, thickness, mat) {
  const half = span * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(half, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.translate(0, 0, -thickness * 0.5);
  return new THREE.Mesh(geo, mat);
}

function scaleGeoUv(geo, scaleU, scaleV) {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * scaleU, uv.getY(i) * scaleV);
  }
  uv.needsUpdate = true;
  return geo;
}

function buildContouredRoadMesh(b, width, edgeBaseY, segs, mat) {
  const geo = new THREE.PlaneGeometry(b.length, width, segs, 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    pos.setY(i, Math.max(edgeBaseY, getBridgeDeckY(b, b.x + vx)));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(b.x, 0, b.z);
  return mesh;
}

function buildContouredRibbonMesh(b, xStart, xEnd, segs, yBotFn, yTopFn, thicknessZ, mat, uvScale = 0.25) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segs; i++) {
    const x = xStart + ((xEnd - xStart) * i) / segs;
    const y = yTopFn(x);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const x = xStart + ((xEnd - xStart) * i) / segs;
    shape.lineTo(x, yBotFn(x));
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thicknessZ, bevelEnabled: false });
  geo.translate(0, 0, -thicknessZ * 0.5);
  scaleGeoUv(geo, uvScale, uvScale);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(b.x, 0, 0);
  return mesh;
}

function buildStoneArchBodyMesh(b, segs, mat) {
  const halfL = b.length * 0.5;
  const shape = new THREE.Shape();
  // Smooth contoured upper deck curve from west (-15) to east (+15)
  for (let i = 0; i <= segs; i++) {
    const x = -halfL + (b.length * i) / segs;
    const y = getBridgeDeckY(b, b.x + x) - 0.01;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  // Underside going right-to-left: east abutment -> east arch -> east pier -> center arch -> west pier -> west arch -> west abutment
  shape.lineTo(halfL, -0.35);
  shape.lineTo(10.8, -0.35);
  shape.lineTo(10.8, -2.35);
  shape.lineTo(10.4, -2.35);
  const sideArchSegs = 8;
  for (let i = 0; i <= sideArchSegs; i++) {
    const t = i / sideArchSegs;
    const x = 10.4 - 2.8 * t;
    shape.lineTo(x, -1.25 + 1.70 * Math.sin(t * Math.PI));
  }
  shape.lineTo(7.6, -2.35);
  shape.lineTo(5.9, -2.35);
  const centerArchSegs = 14;
  for (let i = 0; i <= centerArchSegs; i++) {
    const t = i / centerArchSegs;
    const x = 5.9 - 11.8 * t;
    shape.lineTo(x, -1.10 + 1.80 * Math.sin(t * Math.PI));
  }
  shape.lineTo(-5.9, -2.35);
  shape.lineTo(-7.6, -2.35);
  for (let i = 0; i <= sideArchSegs; i++) {
    const t = i / sideArchSegs;
    const x = -7.6 - 2.8 * t;
    shape.lineTo(x, -1.25 + 1.70 * Math.sin(t * Math.PI));
  }
  shape.lineTo(-10.4, -2.35);
  shape.lineTo(-10.8, -2.35);
  shape.lineTo(-10.8, -0.35);
  shape.lineTo(-halfL, -0.35);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: b.width, bevelEnabled: false });
  geo.translate(0, 0, -b.width * 0.5);
  scaleGeoUv(geo, 0.22, 0.22);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(b.x, 0, b.z);
  return mesh;
}

export class ArmyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxPixelRatio = 2;
    this.currentPixelRatio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this._sizedOnce = true;

    this.scene = new THREE.Scene();
    // Overcast Saving Private Ryan / A Bridge Too Far Normandy haze
    this.scene.background = new THREE.Color(0xa5b0b4);
    this.scene.fog = new THREE.FogExp2(0xa5b0b4, 0.0064);

    this.camera = new THREE.PerspectiveCamera(70, this.width / this.height, 0.05, 520);
    this.scene.add(this.camera);

    const hemi = new THREE.HemisphereLight(0xd9e4ec, 0x45493a, 1.02);
    this.scene.add(hemi);
    this._sunDir = new THREE.Vector3(-110, 115, 78).normalize();
    const sun = new THREE.DirectionalLight(0xffebd0, 1.40);
    sun.position.copy(this._sunDir).multiplyScalar(175);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.035;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 360;
    sun.shadow.camera.left = -56;
    sun.shadow.camera.right = 56;
    sun.shadow.camera.top = 56;
    sun.shadow.camera.bottom = -56;
    this.sun = sun;
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    sun.target = this.sunTarget;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x9fb9cf, 0.42);
    rim.position.set(120, 70, -90);
    this.scene.add(rim);

    // Lightweight procedural PMREM sky IBL environment map for metallic reflections
    this._envMap = this._buildSkyEnvMap();
    this.scene.environment = this._envMap;

    this.tex = createArmyTextures();
    const maxAniso = Math.min(8, this.renderer.capabilities?.getMaxAnisotropy?.() || 1);
    for (const val of Object.values(this.tex)) {
      if (val?.isTexture) val.anisotropy = maxAniso;
    }
    if (this.tex.bump) {
      for (const val of Object.values(this.tex.bump)) {
        if (val?.isTexture) val.anisotropy = maxAniso;
      }
    }
    this.soldierMeshes = new Map();
    this.coverMeshes = new Map();
    this.trenchMeshes = new Map();
    this.flagVisuals = new Map();
    this.tracers = [];
    this.particles = [];
    this.muzzleFlashes = [];
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this._hitBoxGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    this._breakBoxGeo = new THREE.BoxGeometry(0.28, 0.22, 0.28);
    this._particleMats = new Map();
    this._tracerMats = {
      blue: new THREE.LineBasicMaterial({ color: 0xffe48a, transparent: true, opacity: 0.9 }),
      red: new THREE.LineBasicMaterial({ color: 0xff9b6a, transparent: true, opacity: 0.9 }),
    };
    this._bbGeo = new THREE.SphereGeometry(0.055, 6, 5);
    this._bbMat = new THREE.MeshBasicMaterial({ color: 0xf8fcff });
    this._bbMeshes = [];
    this._maxBbMeshes = 260;
    for (let i = 0; i < this._maxBbMeshes; i++) {
      const m = new THREE.Mesh(this._bbGeo, this._bbMat);
      m.visible = false;
      this.fxGroup.add(m);
      this._bbMeshes.push(m);
    }

    this.atmoQuality = 'high';
    this._mistPlanes = [];
    this._smokePuffs = [];
    this._dustPoints = null;
    this._contactShadows = null;
    this._shadowDummy = new THREE.Object3D();
    this._flashMat = new THREE.SpriteMaterial({
      map: this._makeRadialTex(64, [
        [0.0, 'rgba(255,244,200,0.95)'],
        [0.35, 'rgba(255,190,105,0.68)'],
        [1.0, 'rgba(255,120,40,0.0)'],
      ]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._camFwd = new THREE.Vector3();
    this._sunWorldPt = new THREE.Vector3();

    this.fpWeapon = null;
    this.fpKey = '';
    this.fpBoltKick = 0;
    this._boltCasingSpawned = false;
    this._fpMuzzleLight = new THREE.PointLight(0xffb454, 0, 7.5, 2.0);
    this._fpMuzzleLight.position.set(0.15, -0.10, -0.75);
    this.camera.add(this._fpMuzzleLight);
    this._fpMuzzleFlashLife = 0;
    this._fpMuzzleFlash = this._createFpMuzzleFlash();
    this._shellCasings = [];
    this._shellGeo = new THREE.CylinderGeometry(0.004, 0.0045, 0.026, 6);
    this._shellMat = new THREE.MeshStandardMaterial({ color: 0xd4ac4e, roughness: 0.28, metalness: 0.88 });
    this._ejectTmp = new THREE.Vector3();
    this.recoilPitch = 0;
    this.recoilKickZ = 0;
    this._fpBaseX = 0.21;
    this._fpBaseY = -0.19;
    this._fpBaseZ = -0.34;
    this._fpRecZ = 0;
    this._fpRecZVel = 0;
    this._fpRecPitch = 0;
    this._fpRecPitchVel = 0;
    this._fpRecYaw = 0;
    this._fpRecRoll = 0;
    this._recoilFovKick = 0;
    this._scopeKickY = 0;
    this.hitFlinch = 0;
    this.camPos = new THREE.Vector3();
    this.currentFov = 70;
    this._camEyeY = null;
    this._camSelfId = null;
    this._camWasAlive = false;
    this._deathCamTime = 0;
    this._deathCamActive = false;
    this._deathCamStartYaw = 0;
    this._deathCamStartPos = new THREE.Vector3();
    this._deathCamPos = new THREE.Vector3();
    this._deathCamLook = new THREE.Vector3();
    this._tmpVec = new THREE.Vector3();

    // Pooled 3D ankle-height terrain-conforming warning rings for incoming mortar shells (NO warning smoke!)
    this._mortarRingSegs = 36;
    this._ringUnitCircle = Array.from({ length: this._mortarRingSegs + 1 }, (_, i) => {
      const a = (i / this._mortarRingSegs) * Math.PI * 2;
      return { c: Math.cos(a), s: Math.sin(a) };
    });
    this._mortarRings = [];
    for (let i = 0; i < 12; i++) {
      const grp = new THREE.Group();
      const outerGeo = this._createRibbonGeometry(this._mortarRingSegs);
      const bandGeo = this._createRibbonGeometry(this._mortarRingSegs);
      const innerGeo = this._createRibbonGeometry(this._mortarRingSegs);
      const outerMat = new THREE.MeshBasicMaterial({
        color: 0xffe047,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const bandMat = new THREE.MeshBasicMaterial({
        color: 0xffe047,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xfff8d6,
        transparent: true,
        opacity: 0.90,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const outer = new THREE.Mesh(outerGeo, outerMat);
      const band = new THREE.Mesh(bandGeo, bandMat);
      const inner = new THREE.Mesh(innerGeo, innerMat);
      outer.frustumCulled = false;
      band.frustumCulled = false;
      inner.frustumCulled = false;
      grp.add(outer, band, inner);
      grp.visible = false;
      this.fxGroup.add(grp);
      this._mortarRings.push({
        grp,
        outer, outerGeo, outerMat,
        band, bandGeo, bandMat,
        inner, innerGeo, innerMat,
        lastX: NaN, lastZ: NaN, lastR: NaN,
      });
    }
    this._binoAimRing = new THREE.Group();
    this._binoAimOuterGeo = this._createRibbonGeometry(this._mortarRingSegs);
    this._binoAimBandGeo = this._createRibbonGeometry(this._mortarRingSegs);
    this._binoAimRingMat = new THREE.MeshBasicMaterial({
      color: 0x76ff9e,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._binoAimBandMat = new THREE.MeshBasicMaterial({
      color: 0x76ff9e,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const binoOuter = new THREE.Mesh(this._binoAimOuterGeo, this._binoAimRingMat);
    const binoBand = new THREE.Mesh(this._binoAimBandGeo, this._binoAimBandMat);
    binoOuter.frustumCulled = false;
    binoBand.frustumCulled = false;
    this._binoAimRing.add(binoOuter, binoBand);
    this._binoAimRing.visible = false;
    this._binoLastPos = { x: NaN, z: NaN };
    this.fxGroup.add(this._binoAimRing);

    // Mortar impact smoke clouds, fireball flash & expanding shockwave rings
    this.explosionClouds = [];
    this.blastRings = [];
    this._shockwaveRingGeo = new THREE.RingGeometry(0.76, 1.0, 32);
    this._shockwaveRingGeo.rotateX(-Math.PI / 2);
    this._matTrenchPit = new THREE.MeshStandardMaterial({ color: 0x3b2f22, roughness: 0.98 });
    this._matTrenchBerm = new THREE.MeshStandardMaterial({ color: 0x5e4d36, roughness: 0.96 });
    this._matTrenchTimber = new THREE.MeshStandardMaterial({ color: 0x6b5338, roughness: 0.90 });
    this._trenchGeos = {
      pit: new THREE.BoxGeometry(3.15, 0.06, 1.65),
      duckboard: new THREE.BoxGeometry(2.85, 0.04, 0.24),
      bermMain: new THREE.BoxGeometry(3.35, 0.72, 0.72),
      bermTop: new THREE.BoxGeometry(3.05, 0.22, 0.46),
      plank: new THREE.BoxGeometry(3.12, 0.56, 0.08),
      stake: new THREE.BoxGeometry(0.09, 0.76, 0.09),
      sideBerm: new THREE.BoxGeometry(0.45, 0.46, 0.95),
    };
    this._matSandbag = new THREE.MeshStandardMaterial({
      map: this.tex.sandbag,
      bumpMap: this.tex.bump?.sandbag || null,
      bumpScale: 0.06,
      roughness: 0.95,
    });
    this._sandbagUnitGeo = new THREE.BoxGeometry(0.96, 0.37, 0.78);
    this._sandbagMaxCount = 48;
    this._sandbagInstanced = new THREE.InstancedMesh(this._sandbagUnitGeo, this._matSandbag, this._sandbagMaxCount * 8);
    this._sandbagInstanced.count = 0;
    this._sandbagInstanced.frustumCulled = false;
    this._sandbagInstanced.castShadow = true;
    this._sandbagInstanced.receiveShadow = true;
    this.scene.add(this._sandbagInstanced);
    this._sandbagDummy = new THREE.Object3D();
    this._lastSandbagSig = '';
    // Pooled low-poly tactical smoke screen clusters (max 6 = 3 per team, zero per-frame allocations)
    this._smokeCloudGeo = new THREE.IcosahedronGeometry(1, 1);
    const puffOffsets = [
      [0, 0.42, 0, 1.0, 0.74],
      [0.42, 0.30, 0.24, 0.68, 0.56],
      [-0.40, 0.34, -0.22, 0.66, 0.54],
      [0.08, 0.72, -0.18, 0.58, 0.50],
    ];
    this._smokeCloudPool = [];
    for (let i = 0; i < 6; i++) {
      const grp = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({
        color: 0xd8dde2,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const puffs = puffOffsets.map(([ox, oy, oz, sx, sy]) => {
        const m = new THREE.Mesh(this._smokeCloudGeo, mat);
        m.position.set(ox, oy, oz);
        m.scale.set(sx, sy, sx);
        grp.add(m);
        return { m, ox, oy, oz, sx, sy };
      });
      grp.visible = false;
      this.scene.add(grp);
      this._smokeCloudPool.push({ grp, mat, puffs });
    }
    this._smokeCanisters = [];
    this._canisterGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.16, 7);
    this._canisterMat = new THREE.MeshLambertMaterial({ color: 0x3b443e });
    this._blastSmokeTex = this._makeRadialTex(64, [
      [0.0, 'rgba(38,36,34,0.82)'],
      [0.42, 'rgba(72,68,62,0.54)'],
      [0.78, 'rgba(108,102,94,0.20)'],
      [1.0, 'rgba(122,116,108,0.0)'],
    ]);
    this._blastFireTex = this._makeRadialTex(64, [
      [0.0, 'rgba(255,252,226,1.0)'],
      [0.32, 'rgba(255,176,58,0.88)'],
      [0.68, 'rgba(218,74,22,0.38)'],
      [1.0, 'rgba(120,28,8,0.0)'],
    ]);

    this.mapGroup = new THREE.Group();
    this.scene.add(this.mapGroup);
    this.currentMapId = null;
    this.loadMap(ARMY_MAP_ID);
  }

  loadMap(mapId) {
    const nextId = normalizeArmyMapId(mapId);
    if (this.currentMapId === nextId) return;
    while (this.mapGroup.children.length > 0) {
      this.mapGroup.remove(this.mapGroup.children[0]);
    }
    for (const entry of this.coverMeshes.values()) {
      this.scene.remove(entry.grp);
    }
    this.coverMeshes.clear();
    for (const grp of this.trenchMeshes.values()) {
      this.scene.remove(grp);
    }
    this.trenchMeshes.clear();
    this.flagVisuals.clear();
    this._mistPlanes = [];
    this._smokePuffs = [];
    this._lastSandbagSig = '';
    this._binoLastPos = { x: NaN, z: NaN };
    this.currentMapId = nextId;

    const map = getArmyMap(nextId);
    const fogHex = map.fogHex ?? 0xa5b0b4;
    this.scene.background.setHex(fogHex);
    this.scene.fog.color.setHex(fogHex);
    this.scene.fog.density = nextId === 'arnhem_station'
      ? 0.0072
      : (nextId === 'normandy_beach'
        ? 0.0058
        : ((nextId === 'bunker_maze' || nextId === 'abbey_courtyard' || nextId === 'bocage_crossroads' || nextId === 'toy_sandbox') ? 0.0052 : 0.0064));

    this._buildBattlefield(nextId);
    this._buildAtmosphere(nextId);
    this.setAtmosphereQuality(this.atmoQuality);
  }

  setMaxPixelRatio(maxDpr) {
    this.maxPixelRatio = maxDpr;
    this.currentPixelRatio = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(this.width, this.height, false);
  }

  getRenderStats() {
    const r = this.renderer.info?.render;
    return {
      calls: r?.calls ?? 0,
      triangles: r?.triangles ?? 0,
    };
  }

  resize(w, h) {
    const nw = Math.max(1, Math.floor(w));
    const nh = Math.max(1, Math.floor(h));
    const desiredPR = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    if (this._sizedOnce && nw === this.width && nh === this.height && Math.abs(this.currentPixelRatio - desiredPR) <= 0.01) {
      return;
    }
    this.width = nw;
    this.height = nh;
    this.currentPixelRatio = desiredPR;
    this.renderer.setPixelRatio(desiredPR);
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
    this._sizedOnce = true;
  }

  _buildBattlefield(mapId = ARMY_MAP_ID) {
    const map = getArmyMap(mapId);
    const tex = this.tex;
    const staticWorld = new THREE.Group();

    // Shared PBR materials for the European Normandy / Arnhem diorama
    const bump = tex.bump || {};
    const matStone = new THREE.MeshStandardMaterial({ map: tex.limestone, bumpMap: bump.limestone || null, bumpScale: 0.055, roughness: 0.90 });
    const matStoneTrim = new THREE.MeshStandardMaterial({ color: 0x99907d, roughness: 0.88 });
    const matBrick = new THREE.MeshStandardMaterial({ map: tex.brick, bumpMap: bump.brick || null, bumpScale: 0.06, roughness: 0.90 });
    const matRoof = new THREE.MeshStandardMaterial({ map: tex.roofTile, bumpMap: bump.roofTile || null, bumpScale: 0.065, roughness: 0.84 });
    const matSlate = new THREE.MeshStandardMaterial({ color: 0x454d54, roughness: 0.78, metalness: 0.14 });
    const matConcrete = new THREE.MeshStandardMaterial({ map: tex.concrete, bumpMap: bump.concrete || null, bumpScale: 0.045, roughness: 0.92 });
    const matSandbag = new THREE.MeshStandardMaterial({ map: tex.sandbag, bumpMap: bump.sandbag || null, bumpScale: 0.06, roughness: 0.95 });
    const matCrate = new THREE.MeshStandardMaterial({ map: tex.crate, bumpMap: bump.crate || null, bumpScale: 0.045, roughness: 0.84 });
    const matWood = new THREE.MeshStandardMaterial({ map: tex.woodPlank, bumpMap: bump.woodPlank || null, bumpScale: 0.045, roughness: 0.88 });
    const matDarkWood = new THREE.MeshStandardMaterial({ color: 0x3b2c1e, roughness: 0.90 });
    const matHedge = new THREE.MeshStandardMaterial({ map: tex.hedge, bumpMap: bump.hedge || null, bumpScale: 0.08, roughness: 0.98 });
    const matWreck = new THREE.MeshStandardMaterial({ color: 0x3b352f, roughness: 0.86, metalness: 0.45 });
    const matWreckDark = new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.90, metalness: 0.35 });
    const matIron = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.50, metalness: 0.72 });
    const matWindow = new THREE.MeshStandardMaterial({ map: tex.window, roughness: 0.24, metalness: 0.45 });
    const matShutterBlue = new THREE.MeshStandardMaterial({ color: 0x4f6473, roughness: 0.84 });
    const matShutterGreen = new THREE.MeshStandardMaterial({ color: 0x465b45, roughness: 0.84 });
    const matLampGlow = new THREE.MeshBasicMaterial({ color: 0xf4e3b2 });
    const matRoad = new THREE.MeshStandardMaterial({ map: tex.cobble, bumpMap: bump.cobble || null, bumpScale: 0.065, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -1 });
    const matDirtLane = new THREE.MeshStandardMaterial({ color: 0x6f644d, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1 });
    const matClock = new THREE.MeshStandardMaterial({ map: makeClockTexture(), roughness: 0.65 });
    const matRubble = new THREE.MeshStandardMaterial({ color: 0x777063, roughness: 0.96 });

    // 1. Displaced terrain mesh (per-map relief + green grass matching ramelle_bridge on both maps)
    const size = ARMY_MAP_HALF * 2 + 120;
    if (map.id === 'arnhem_station') {
      const segs = 160;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const y = getArmyTerrainBaseHeight(x, z, map);
        pos.setY(i, y);
        let r = 1.0;
        let g = 1.0;
        let b = 1.0;
        if (y < -0.06) {
          const t = Math.min(1, (-y - 0.06) / 0.50);
          r = 1.0 + (0.42 - 1.0) * t;
          g = 1.0 + (0.36 - 1.0) * t;
          b = 1.0 + (0.28 - 1.0) * t;
        } else if (y > 0.08) {
          const t = Math.min(1, (y - 0.08) / 0.36);
          r = 1.0 + (0.74 - 1.0) * t;
          g = 1.0 + (0.66 - 1.0) * t;
          b = 1.0 + (0.52 - 1.0) * t;
        }
        cols[i * 3] = r;
        cols[i * 3 + 1] = g;
        cols[i * 3 + 2] = b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      const terrain = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ map: tex.grass, bumpMap: bump.grass || null, bumpScale: 0.045, vertexColors: true, roughness: 0.96, metalness: 0.0 }),
      );
      this.mapGroup.add(terrain);

      // Cobblestone West/East avenues + town flag plazas (kept clear of craters & ditches)
      for (const side of [-1, 1]) {
        const road = new THREE.Mesh(new THREE.PlaneGeometry(85, 12), matRoad);
        road.rotation.x = -Math.PI / 2;
        road.position.set(side * 71.5, 0.05, 0);
        staticWorld.add(road);
        for (const sz of [-1, 1]) {
          const curb = new THREE.Mesh(new THREE.BoxGeometry(85, 0.14, 0.5), matStoneTrim);
          curb.position.set(side * 71.5, 0.06, sz * 6.25);
          staticWorld.add(curb);
        }
      }
      for (const f of map.flags) {
        if (f.id === 'A' || f.id === 'C') {
          const plaza = new THREE.Mesh(new THREE.CylinderGeometry(f.radius + 1.8, f.radius + 2.0, 0.10, 20), matRoad);
          plaza.position.set(f.x, 0.03, f.z);
          staticWorld.add(plaza);
        }
      }
      const bMedallion = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.5, 0.09, 24), matRoad);
      bMedallion.position.set(0, 0.03, 0);
      const bPlazaRing = new THREE.Mesh(new THREE.RingGeometry(6.8, 7.6, 28), matStoneTrim);
      bPlazaRing.rotation.x = -Math.PI / 2;
      bPlazaRing.position.set(0, 0.085, 0);
      staticWorld.add(bMedallion, bPlazaRing);

      // Steel railway tracks & wooden sleepers across North station & South freight yard
      for (const rz of map.railTracks) {
        const ballast = new THREE.Mesh(new THREE.BoxGeometry(248, 0.08, 4.4), matRubble);
        ballast.position.set(0, 0.02, rz);
        staticWorld.add(ballast);
        for (const offZ of [-0.92, 0.92]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(248, 0.14, 0.14), matIron);
          rail.position.set(0, 0.12, rz + offZ);
          staticWorld.add(rail);
        }
        for (let sx = -120; sx <= 120; sx += 3.6) {
          const tie = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 2.7), matDarkWood);
          tie.position.set(sx, 0.06, rz);
          staticWorld.add(tie);
        }
      }
      // Station platform apron at Flag D
      const platform = new THREE.Mesh(new THREE.BoxGeometry(28, 0.12, 9), matStoneTrim);
      platform.position.set(0, 0.04, -64);
      staticWorld.add(platform);

      // Unmistakable 3D sculpted shell craters & shallow walk-over defense trenches (batched, zero AABB snagging)
      const matCraterDirt = new THREE.MeshStandardMaterial({ color: 0x3a3025, roughness: 0.98 });
      const matCraterRim = new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 0.96 });
      const rimGeo = new THREE.DodecahedronGeometry(1.0, 0);
      for (const cr of map.craters) {
        const mudFloor = new THREE.Mesh(
          new THREE.CylinderGeometry(cr.r * 0.72, cr.r * 0.85, 0.08, 16),
          matCraterDirt,
        );
        mudFloor.position.set(cr.x, -cr.depth + 0.06, cr.z);
        staticWorld.add(mudFloor);
        const moundCount = 12;
        for (let i = 0; i < moundCount; i++) {
          const a = (i / moundCount) * Math.PI * 2 + (cr.x * 0.07);
          const rx = cr.x + Math.cos(a) * (cr.r + 0.45);
          const rz = cr.z + Math.sin(a) * (cr.r + 0.45);
          const mound = new THREE.Mesh(rimGeo, matCraterRim);
          mound.scale.set(1.55, 0.42, 1.25);
          mound.position.set(rx, getArmyTerrainBaseHeight(rx, rz, map) - 0.05, rz);
          mound.rotation.y = a;
          staticWorld.add(mound);
        }
      }
      for (const ln of map.ditchLines) {
        const dGrp = new THREE.Group();
        const cx = (ln.x0 + ln.x1) * 0.5;
        const cz = (ln.z0 + ln.z1) * 0.5;
        const len = Math.hypot(ln.x1 - ln.x0, ln.z1 - ln.z0);
        const yaw = Math.atan2(ln.x1 - ln.x0, ln.z1 - ln.z0);
        dGrp.position.set(cx, ln.baseY || 0, cz);
        dGrp.rotation.y = yaw;

        const floor = new THREE.Mesh(new THREE.BoxGeometry(ln.halfW * 1.45, 0.08, len + 0.6), matCraterDirt);
        floor.position.y = -ln.depth + 0.05;
        dGrp.add(floor);

        const boardCnt = Math.max(2, Math.floor(len / 1.6));
        for (let i = 0; i < boardCnt; i++) {
          const lz = -len * 0.5 + ((i + 0.5) / boardCnt) * len;
          const board = new THREE.Mesh(new THREE.BoxGeometry(ln.halfW * 1.15, 0.05, 0.45), matDarkWood);
          board.position.set(0, -ln.depth + 0.11, lz);
          dGrp.add(board);
        }

        const stakeCnt = Math.max(2, Math.floor(len / 2.2) + 1);
        const moundCnt = Math.max(2, Math.floor(len / 2.6) + 1);
        for (const side of [-1, 1]) {
          const plank = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.56, len), matDarkWood);
          plank.position.set(side * (ln.halfW - 0.12), -ln.depth * 0.45, 0);
          dGrp.add(plank);
          for (let i = 0; i < stakeCnt; i++) {
            const lz = -len * 0.5 + (i / Math.max(1, stakeCnt - 1)) * len;
            const stake = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.12), matDarkWood);
            stake.position.set(side * (ln.halfW - 0.10), -ln.depth * 0.32, lz);
            dGrp.add(stake);
          }
          for (let i = 0; i < moundCnt; i++) {
            const lz = -len * 0.5 + (i / Math.max(1, moundCnt - 1)) * len;
            const mound = new THREE.Mesh(rimGeo, matCraterRim);
            mound.scale.set(1.1, 0.46, 1.45);
            mound.position.set(side * (ln.halfW + 0.72), ln.rimH * 0.55, lz);
            dGrp.add(mound);
          }
        }
        staticWorld.add(dGrp);
      }
    } else if (map.id === 'normandy_beach') {
      const segs = 160;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const y = getArmyTerrainBaseHeight(x, z, map);
        pos.setY(i, y);

        // Smooth coastal blend: wet surf sand -> warm Normandy sand -> lush green inland meadow
        let r = 0.78;
        let g = 0.71;
        let b = 0.55;
        if (x < -120) {
          const wt = Math.max(0, Math.min(1, (-120 - x) / 14));
          r = 0.78 + (0.46 - 0.78) * wt;
          g = 0.71 + (0.42 - 0.71) * wt;
          b = 0.55 + (0.33 - 0.55) * wt;
        } else if (x > -14) {
          const gt = Math.max(0, Math.min(1, (x + 14) / 24));
          const gs = gt * gt * (3 - 2 * gt);
          r = 0.78 + (0.33 - 0.78) * gs;
          g = 0.71 + (0.38 - 0.71) * gs;
          b = 0.55 + (0.24 - 0.55) * gs;
        }

        // Darken crater bowls & inland shallow ditch floors/rims
        let shelfY = 0;
        if (x <= -122) shelfY = -0.25 - Math.min(1.0, (-122 - x) / 18) * 0.95;
        else if (x < -24) shelfY = -0.25 * (1 - (x + 122) / 98);
        else if (x <= 16) {
          const u = (x + 24) / 40;
          shelfY = 1.25 * (u * u * (3 - 2 * u));
        } else shelfY = 1.25;
        const dy = y - shelfY;
        if (dy < -0.06) {
          const dt = Math.min(1, (-dy - 0.06) / 0.45);
          r *= 1 - dt * 0.48;
          g *= 1 - dt * 0.48;
          b *= 1 - dt * 0.50;
        } else if (dy > 0.08) {
          const rt = Math.min(1, (dy - 0.08) / 0.34);
          r = r + (0.60 - r) * rt * 0.55;
          g = g + (0.52 - g) * rt * 0.55;
          b = b + (0.39 - b) * rt * 0.55;
        }
        cols[i * 3] = r;
        cols[i * 3 + 1] = g;
        cols[i * 3 + 2] = b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      const terrain = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ map: tex.beachTerrain, bumpMap: bump.beachTerrain || null, bumpScale: 0.04, vertexColors: true, roughness: 0.96, metalness: 0.0 }),
      );
      this.mapGroup.add(terrain);

      // English Channel surf plane + twin translucent white-foam bands along the waterline
      const seaGeo = new THREE.PlaneGeometry(160, size);
      const seaMat = new THREE.MeshStandardMaterial({
        map: tex.water,
        bumpMap: bump.water || null,
        bumpScale: 0.04,
        roughness: 0.22,
        metalness: 0.35,
        transparent: true,
        opacity: 0.88,
      });
      const sea = new THREE.Mesh(seaGeo, seaMat);
      sea.rotation.x = -Math.PI / 2;
      sea.position.set(-202, -0.35, 0);
      this.mapGroup.add(sea);

      const foamMat = new THREE.MeshBasicMaterial({ color: 0xe6eff2, transparent: true, opacity: 0.42, depthWrite: false });
      for (const [fx, fw, op] of [[-121.0, 2.8, 0.44], [-123.8, 1.9, 0.30]]) {
        const fMat = op === 0.44 ? foamMat : foamMat.clone();
        fMat.opacity = op;
        const foam = new THREE.Mesh(new THREE.PlaneGeometry(fw, size), fMat);
        foam.rotation.x = -Math.PI / 2;
        foam.position.set(fx, -0.22, 0);
        this.mapGroup.add(foam);
      }

      // Coastal dirt tracks leading inland from the 3 seawall crank breaches
      for (const k of map.seawallCranks) {
        const exitZ = k.z - k.dir * 8.4;
        const track = new THREE.Mesh(new THREE.PlaneGeometry(34, 4.6), matDirtLane);
        track.rotation.x = -Math.PI / 2;
        track.position.set(22, 1.29, exitZ);
        staticWorld.add(track);
      }

      // Beach shell craters & inland shallow communication ditches
      const matSandDirt = new THREE.MeshStandardMaterial({ color: 0x6f5f46, roughness: 0.98 });
      const matSandRim = new THREE.MeshStandardMaterial({ color: 0x9c8b68, roughness: 0.96 });
      const matMudDirt = new THREE.MeshStandardMaterial({ color: 0x3a3025, roughness: 0.98 });
      const matMudRim = new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 0.96 });
      const rimGeo = new THREE.DodecahedronGeometry(1.0, 0);
      for (const cr of map.craters) {
        const baseC = getArmyTerrainBaseHeight(cr.x, cr.z, map);
        const bowl = new THREE.Mesh(
          new THREE.CylinderGeometry(cr.r * 0.72, cr.r * 0.85, 0.08, 16),
          matSandDirt,
        );
        bowl.position.set(cr.x, baseC + 0.04, cr.z);
        staticWorld.add(bowl);
        const moundCount = 10;
        for (let i = 0; i < moundCount; i++) {
          const a = (i / moundCount) * Math.PI * 2 + (cr.x * 0.07);
          const rx = cr.x + Math.cos(a) * (cr.r + 0.45);
          const rz = cr.z + Math.sin(a) * (cr.r + 0.45);
          const mound = new THREE.Mesh(rimGeo, matSandRim);
          mound.scale.set(1.45, 0.36, 1.2);
          mound.position.set(rx, getArmyTerrainBaseHeight(rx, rz, map) - 0.05, rz);
          mound.rotation.y = a;
          staticWorld.add(mound);
        }
      }
      for (const ln of map.ditchLines) {
        const dGrp = new THREE.Group();
        const cx = (ln.x0 + ln.x1) * 0.5;
        const cz = (ln.z0 + ln.z1) * 0.5;
        const len = Math.hypot(ln.x1 - ln.x0, ln.z1 - ln.z0);
        const yaw = Math.atan2(ln.x1 - ln.x0, ln.z1 - ln.z0);
        dGrp.position.set(cx, ln.baseY || 0, cz);
        dGrp.rotation.y = yaw;

        const floor = new THREE.Mesh(new THREE.BoxGeometry(ln.halfW * 1.45, 0.08, len + 0.6), matMudDirt);
        floor.position.y = -ln.depth + 0.05;
        dGrp.add(floor);

        const boardCnt = Math.max(2, Math.floor(len / 1.6));
        for (let i = 0; i < boardCnt; i++) {
          const lz = -len * 0.5 + ((i + 0.5) / boardCnt) * len;
          const board = new THREE.Mesh(new THREE.BoxGeometry(ln.halfW * 1.15, 0.05, 0.45), matDarkWood);
          board.position.set(0, -ln.depth + 0.11, lz);
          dGrp.add(board);
        }

        const stakeCnt = Math.max(2, Math.floor(len / 2.2) + 1);
        const moundCnt = Math.max(2, Math.floor(len / 2.6) + 1);
        for (const side of [-1, 1]) {
          const plank = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.56, len), matDarkWood);
          plank.position.set(side * (ln.halfW - 0.12), -ln.depth * 0.45, 0);
          dGrp.add(plank);
          for (let i = 0; i < stakeCnt; i++) {
            const lz = -len * 0.5 + (i / Math.max(1, stakeCnt - 1)) * len;
            const stake = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.12), matDarkWood);
            stake.position.set(side * (ln.halfW - 0.10), -ln.depth * 0.32, lz);
            dGrp.add(stake);
          }
          for (let i = 0; i < moundCnt; i++) {
            const lz = -len * 0.5 + (i / Math.max(1, moundCnt - 1)) * len;
            const mound = new THREE.Mesh(rimGeo, matMudRim);
            mound.scale.set(1.1, 0.46, 1.45);
            mound.position.set(side * (ln.halfW + 0.72), ln.rimH * 0.55, lz);
            dGrp.add(mound);
          }
        }
        staticWorld.add(dGrp);
      }
    } else if (map.id === 'bunker_maze') {
      const segs = 64;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pos.setY(i, getArmyTerrainBaseHeight(pos.getX(i), pos.getZ(i), map));
      }
      geo.computeVertexNormals();
      const terrain = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ map: tex.grass, bumpMap: bump.grass || null, bumpScale: 0.045, roughness: 0.96, metalness: 0.0 }),
      );
      this.mapGroup.add(terrain);

      // Weathered concrete fortress floor slab + perimeter curb framing the 19x19 labyrinth
      const slabSize = (map.concreteCoreHalf || 96) * 2 + 4;
      const floorSlab = new THREE.Mesh(
        new THREE.PlaneGeometry(slabSize, slabSize),
        new THREE.MeshStandardMaterial({ map: tex.concrete, bumpMap: bump.concrete || null, bumpScale: 0.04, color: 0xaab0b4, roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -1 }),
      );
      floorSlab.rotation.x = -Math.PI / 2;
      floorSlab.position.y = 0.04;
      staticWorld.add(floorSlab);

      // Subtle tactical courtyard floor paint for fast spatial orientation
      const zoneColors = {
        A: 0x3b5873,
        B: 0x8a7542,
        C: 0x73423b,
        D: 0x626a70,
        E: 0x626a70,
      };
      for (const f of map.flags) {
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(f.radius + 1.2, f.radius + 1.2, 0.05, 24),
          new THREE.MeshStandardMaterial({ color: zoneColors[f.id] || 0x626a70, roughness: 0.90, transparent: true, opacity: 0.65 }),
        );
        pad.position.set(f.x, 0.045, f.z);
        staticWorld.add(pad);
      }

      // Landmark superstructures rising above 3.4m walls (seated cleanly on wall corners, non-colliding)
      // Central B: 4 concrete watch-pylons
      for (const [px, pz] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) {
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(2.8, 7.8, 2.8), matConcrete);
        pylon.position.set(px, 3.9, pz);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.5, 3.3), matStoneTrim);
        cap.position.set(px, 7.9, pz);
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 1.4), matLampGlow);
        beacon.position.set(px, 8.4, pz);
        staticWorld.add(pylon, cap, beacon);
      }
      // North A: 2 brick/concrete vent towers
      for (const vx of [-15, 15]) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.6, 2.6), matBrick);
        tower.position.set(vx, 4.3, -55);
        const hood = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.7, 3.4), matIron);
        hood.position.set(vx, 8.8, -55);
        staticWorld.add(tower, hood);
      }
    } else if (map.id === 'abbey_courtyard') {
      const segs = 64;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setY(i, getArmyTerrainBaseHeight(pos.getX(i), pos.getZ(i), map));
      geo.computeVertexNormals();
      this.mapGroup.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex.grass, bumpMap: bump.grass || null, bumpScale: 0.045, roughness: 0.96, metalness: 0.0 })));

      // Cobblestone cloister plaza around B & north/south walkways to A/C
      const cloister = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), matRoad);
      cloister.rotation.x = -Math.PI / 2;
      cloister.position.set(0, 0.04, 0);
      const nsWalk = new THREE.Mesh(new THREE.PlaneGeometry(14, 96), matRoad);
      nsWalk.rotation.x = -Math.PI / 2;
      nsWalk.position.set(0, 0.035, 0);
      const ewWalk = new THREE.Mesh(new THREE.PlaneGeometry(126, 9), matDirtLane);
      ewWalk.rotation.x = -Math.PI / 2;
      ewWalk.position.set(0, 0.03, 0);
      const bRing = new THREE.Mesh(new THREE.RingGeometry(6.0, 6.8, 28), matStoneTrim);
      bRing.rotation.x = -Math.PI / 2;
      bRing.position.set(0, 0.06, 0);
      staticWorld.add(cloister, nsWalk, ewWalk, bRing);
    } else if (map.id === 'bocage_crossroads') {
      const segs = 128;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const y = getArmyTerrainBaseHeight(x, z, map);
        pos.setY(i, y);
        let r = 1.0; let g = 1.0; let b = 1.0;
        if (y < -0.06) {
          const t = Math.min(1, (-y - 0.06) / 0.50);
          r = 1.0 + (0.42 - 1.0) * t;
          g = 1.0 + (0.36 - 1.0) * t;
          b = 1.0 + (0.28 - 1.0) * t;
        } else if (y > 0.08) {
          const t = Math.min(1, (y - 0.08) / 0.36);
          r = 1.0 + (0.74 - 1.0) * t;
          g = 1.0 + (0.66 - 1.0) * t;
          b = 1.0 + (0.52 - 1.0) * t;
        }
        cols[i * 3] = r; cols[i * 3 + 1] = g; cols[i * 3 + 2] = b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      this.mapGroup.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex.grass, vertexColors: true, roughness: 0.96, metalness: 0.0 })));

      // Intersecting Normandy dirt country lanes
      const ewLane = new THREE.Mesh(new THREE.PlaneGeometry(148, 8.6), matDirtLane);
      ewLane.rotation.x = -Math.PI / 2; ewLane.position.y = 0.04;
      const nsLane = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 128), matDirtLane);
      nsLane.rotation.x = -Math.PI / 2; nsLane.position.y = 0.045;
      staticWorld.add(ewLane, nsLane);

      const matCraterDirt = new THREE.MeshStandardMaterial({ color: 0x3a3025, roughness: 0.98 });
      const matCraterRim = new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 0.96 });
      const rimGeo = new THREE.DodecahedronGeometry(1.0, 0);
      for (const cr of map.craters) {
        const floor = new THREE.Mesh(new THREE.CylinderGeometry(cr.r * 0.72, cr.r * 0.85, 0.08, 16), matCraterDirt);
        floor.position.set(cr.x, getArmyTerrainBaseHeight(cr.x, cr.z, map) + 0.04, cr.z);
        staticWorld.add(floor);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          const rx = cr.x + Math.cos(a) * (cr.r + 0.45);
          const rz = cr.z + Math.sin(a) * (cr.r + 0.45);
          const mound = new THREE.Mesh(rimGeo, matCraterRim);
          mound.scale.set(1.45, 0.38, 1.2);
          mound.position.set(rx, getArmyTerrainBaseHeight(rx, rz, map) - 0.05, rz);
          mound.rotation.y = a;
          staticWorld.add(mound);
        }
      }
      for (const ln of map.ditchLines) {
        const dGrp = new THREE.Group();
        const len = Math.hypot(ln.x1 - ln.x0, ln.z1 - ln.z0);
        dGrp.position.set((ln.x0 + ln.x1) * 0.5, ln.baseY || 0, (ln.z0 + ln.z1) * 0.5);
        dGrp.rotation.y = Math.atan2(ln.x1 - ln.x0, ln.z1 - ln.z0);
        const floor = new THREE.Mesh(new THREE.BoxGeometry(ln.halfW * 1.45, 0.08, len + 0.6), matCraterDirt);
        floor.position.y = -ln.depth + 0.05;
        dGrp.add(floor);
        for (const side of [-1, 1]) {
          const plank = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.56, len), matDarkWood);
          plank.position.set(side * (ln.halfW - 0.12), -ln.depth * 0.45, 0);
          dGrp.add(plank);
          const moundCnt = Math.max(2, Math.floor(len / 2.6) + 1);
          for (let i = 0; i < moundCnt; i++) {
            const lz = -len * 0.5 + (i / Math.max(1, moundCnt - 1)) * len;
            const mound = new THREE.Mesh(rimGeo, matCraterRim);
            mound.scale.set(1.1, 0.46, 1.45);
            mound.position.set(side * (ln.halfW + 0.72), ln.rimH * 0.55, lz);
            dGrp.add(mound);
          }
        }
        staticWorld.add(dGrp);
      }
    } else if (map.id === 'toy_sandbox') {
      const segs = 128;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      const halfBox = map.sandboxHalf ?? 68;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const y = getArmyTerrainBaseHeight(x, z, map);
        pos.setY(i, y);
        const inside = Math.max(Math.abs(x), Math.abs(z)) <= halfBox + 1.0;
        let r = inside ? 0.86 : 0.36;
        let g = inside ? 0.76 : 0.52;
        let b = inside ? 0.52 : 0.28;
        if (inside && y < -0.06) {
          const dt = Math.min(1, (-y - 0.06) / 0.45);
          r *= 1 - dt * 0.34;
          g *= 1 - dt * 0.34;
          b *= 1 - dt * 0.38;
        }
        cols[i * 3] = r; cols[i * 3 + 1] = g; cols[i * 3 + 2] = b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      this.mapGroup.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex.beachTerrain, bumpMap: bump.beachTerrain || null, bumpScale: 0.04, vertexColors: true, roughness: 0.94, metalness: 0.0 })));

      const matSandRim = new THREE.MeshStandardMaterial({ color: 0xb9a172, roughness: 0.95 });
      const matSandBowl = new THREE.MeshStandardMaterial({ color: 0x8d764d, roughness: 0.98 });
      const rimGeo = new THREE.DodecahedronGeometry(1.0, 0);
      for (const cr of map.craters) {
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(cr.r * 0.72, cr.r * 0.85, 0.08, 16), matSandBowl);
        bowl.position.set(cr.x, getArmyTerrainBaseHeight(cr.x, cr.z, map) + 0.04, cr.z);
        staticWorld.add(bowl);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const rx = cr.x + Math.cos(a) * (cr.r + 0.35);
          const rz = cr.z + Math.sin(a) * (cr.r + 0.35);
          const mound = new THREE.Mesh(rimGeo, matSandRim);
          mound.scale.set(1.35, 0.34, 1.1);
          mound.position.set(rx, getArmyTerrainBaseHeight(rx, rz, map) - 0.04, rz);
          mound.rotation.y = a;
          staticWorld.add(mound);
        }
      }
    } else {
      const segs = 96;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        pos.setY(i, getArmyTerrainBaseHeight(x, z, map));
      }
      geo.computeVertexNormals();
      const terrain = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ map: tex.grass, bumpMap: bump.grass || null, bumpScale: 0.045, roughness: 0.96, metalness: 0.0 })
      );
      this.mapGroup.add(terrain);
    }

    // 2. Canal water, quay walls, main roads & bridges (canal maps only)
    if (map.hasCanal) {
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(ARMY_CANAL.halfWidth * 2.15, size),
      new THREE.MeshStandardMaterial({
        map: tex.water,
        bumpMap: bump.water || null,
        bumpScale: 0.04,
        roughness: 0.22,
        metalness: 0.35,
        transparent: true,
        opacity: 0.88,
      })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(ARMY_CANAL.centerX, ARMY_WATER_LEVEL, 0);
    this.mapGroup.add(water);

    for (const side of [-1, 1]) {
      const quayX = ARMY_CANAL.centerX + side * (ARMY_CANAL.halfWidth + 0.35);
      const quay = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.65, size), matConcrete);
      quay.position.set(quayX, -0.68, 0);
      const capstone = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.22, size), matStoneTrim);
      capstone.position.set(quayX, 0.14, 0);
      staticWorld.add(quay, capstone);
      for (let bz = -96; bz <= 96; bz += 24) {
        if (Math.abs(bz) < 12 || Math.abs(Math.abs(bz) - 68) < 8) continue;
        const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.56, 8), matIron);
        bollard.position.set(quayX + side * 0.22, 0.44, bz);
        staticWorld.add(bollard);
      }
    }

    // 3. Cobblestone main road (split at canal bridge approaches so water shows cleanly beneath arches)
    for (const side of [-1, 1]) {
      const roadSeg = new THREE.Mesh(new THREE.PlaneGeometry(105.05, 12.6), matRoad);
      roadSeg.rotation.x = -Math.PI / 2;
      roadSeg.position.set(side * 67.475, 0.06, 0);
      staticWorld.add(roadSeg);
    }

    for (const s of [-1, 1]) {
      for (const rx of [-66, 66]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(102, 0.14, 0.55), matStoneTrim);
        curb.position.set(rx, 0.07, s * 6.55);
        staticWorld.add(curb);
      }
    }
    // Dirt lanes leading to north/south footbridges (split cleanly at ramp entrances)
    for (const lz of [-68, 68]) {
      for (const side of [-1, 1]) {
        const laneSeg = new THREE.Mesh(new THREE.PlaneGeometry(86.05, 6.2), matDirtLane);
        laneSeg.rotation.x = -Math.PI / 2;
        laneSeg.position.set(side * 56.975, 0.05, lz);
        staticWorld.add(laneSeg);
      }
    }
    // Circular cobblestone town plazas around land flags (A and C; skip bridge flags B/D/E)
    for (const f of ARMY_FLAGS) {
      if (getBridgeAt(f.x, f.z, 1.0)) continue;
      const plaza = new THREE.Mesh(new THREE.CylinderGeometry(f.radius + 1.8, f.radius + 2.0, 0.10, 20), matRoad);
      plaza.position.set(f.x, 0.03, f.z);
      staticWorld.add(plaza);
    }

    // 4. Three bridges: sculpted 3-arch stone main bridge + 2 contoured timber footbridges
    for (const b of ARMY_BRIDGES) {
      const isMain = b.id === 'br_main';
      if (isMain) {
        const roadDeck = buildContouredRoadMesh(b, b.width - 0.55, 0.062, 24, matRoad);
        const archBody = buildStoneArchBodyMesh(b, 24, matStone);
        staticWorld.add(roadDeck, archBody);

        // Flush beveled stone threshold aprons where flat road meets contoured bridge ramp
        for (const side of [-1, 1]) {
          const apron = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, b.width - 0.4), matStoneTrim);
          apron.position.set(b.x + side * 14.95, 0.05, b.z);
          staticWorld.add(apron);
        }

        // Buttressed stone piers with angled cutwaters
        for (const px of [-6.8, 6.8]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.8, b.width + 0.6), matStone);
          pier.position.set(b.x + px, b.deckY - 2.15, b.z);
          staticWorld.add(pier);
          for (const s of [-1, 1]) {
            const cutwater = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 3.4, 4), matStoneTrim);
            cutwater.rotation.y = Math.PI / 4;
            cutwater.position.set(b.x + px, b.deckY - 2.25, b.z + s * (b.width * 0.5 + 0.55));
            staticWorld.add(cutwater);
          }
        }

        const flatHalf = b.flatHalfL ?? 8.2;
        const parapetH = (x) => {
          const ax = Math.abs(x);
          if (ax <= flatHalf) return 0.80;
          const u = Math.min(1, (ax - flatHalf) / Math.max(0.01, 12.4 - flatHalf));
          return 0.80 - 0.32 * u;
        };

        for (const s of [-1, 1]) {
          const rz = b.z + s * (b.width * 0.5 - 0.28);
          const rail = buildContouredRibbonMesh(
            b, -12.4, 12.4, 24,
            (x) => getBridgeDeckY(b, b.x + x) - 0.22,
            (x) => getBridgeDeckY(b, b.x + x) + parapetH(x),
            0.58, matStone, 0.25,
          );
          rail.position.z = rz;
          const coping = buildContouredRibbonMesh(
            b, -12.5, 12.5, 24,
            (x) => getBridgeDeckY(b, b.x + x) + parapetH(x) - 0.02,
            (x) => getBridgeDeckY(b, b.x + x) + parapetH(x) + 0.13,
            0.74, matStoneTrim, 0.25,
          );
          coping.position.z = rz;
          staticWorld.add(rail, coping);

          // Low entrance stone bollards seated cleanly on bridge ramp apron (outer 2.6m apron stays open)
          for (const ex of [-12.4, 12.4]) {
            const by = getBridgeDeckY(b, b.x + ex);
            const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.78, 0.86), matStoneTrim);
            bollard.position.set(b.x + ex, by + 0.36, rz);
            const cap = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.14, 0.96), matStone);
            cap.position.set(b.x + ex, by + 0.79, rz);
            staticWorld.add(bollard, cap);
          }

          // Intermediate stone pillars & vintage wrought-iron streetlamps seated on contoured deck
          for (const lx of [-10.2, -5.8, 5.8, 10.2]) {
            const ly = getBridgeDeckY(b, b.x + lx);
            const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.15, 0.92), matStoneTrim);
            pillar.position.set(b.x + lx, ly + 0.56, rz);
            staticWorld.add(pillar);
            if (Math.abs(lx) < 8) {
              const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.10, 2.75, 6), matIron);
              post.position.set(b.x + lx, ly + 2.48, rz);
              const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.28), matLampGlow);
              lantern.position.set(b.x + lx, ly + 3.92, rz);
              const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 4), matIron);
              cap.rotation.y = Math.PI / 4;
              cap.position.set(b.x + lx, ly + 4.22, rz);
              staticWorld.add(post, lantern, cap);
            }
          }
        }
      } else {
        // Contoured flanking timber footbridges (curved plank deck + stringers + underside soffit + contoured rails)
        const roadDeck = buildContouredRoadMesh(b, b.width - 0.28, 0.052, 20, matWood);
        staticWorld.add(roadDeck);

        // Flush threshold timber sill logs at ramp entrances
        for (const side of [-1, 1]) {
          const sill = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, b.width + 0.15), matDarkWood);
          sill.position.set(b.x + side * 13.95, 0.04, b.z);
          staticWorld.add(sill);
        }

        // Contoured underside soffit beam deck
        const soffit = buildContouredRibbonMesh(
          b, -14.0, 14.0, 20,
          (x) => getBridgeDeckY(b, b.x + x) - 0.26,
          (x) => getBridgeDeckY(b, b.x + x) - 0.02,
          b.width - 0.32, matDarkWood, 0.25,
        );
        soffit.position.z = b.z;
        staticWorld.add(soffit);

        // Transverse timber cross-beams under deck
        for (const bx of [-12, -9, -6, -3, 0, 3, 6, 9, 12]) {
          const by = getBridgeDeckY(b, b.x + bx);
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, b.width + 0.18), matDarkWood);
          beam.position.set(b.x + bx, by - 0.20, b.z);
          staticWorld.add(beam);
        }

        // Canal pilings extending from riverbed up to deck underside
        for (const px of [-7.5, 0, 7.5]) {
          const topY = getBridgeDeckY(b, b.x + px) - 0.15;
          const h = Math.max(0.8, topY + 2.4);
          for (const s of [-1, 1]) {
            const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, h, 8), matDarkWood);
            piling.position.set(b.x + px, topY - h * 0.5, b.z + s * (b.width * 0.44));
            staticWorld.add(piling);
          }
        }

        for (const s of [-1, 1]) {
          const stringer = buildContouredRibbonMesh(
            b, -14.0, 14.0, 20,
            (x) => {
              const dy = getBridgeDeckY(b, b.x + x);
              return Math.abs(x) > ARMY_CANAL.halfWidth ? Math.min(-0.18, dy - 0.34) : dy - 0.34;
            },
            (x) => getBridgeDeckY(b, b.x + x) + 0.03,
            0.34, matDarkWood, 0.25,
          );
          stringer.position.z = b.z + s * (b.width * 0.5 - 0.16);
          staticWorld.add(stringer);

          const rz = b.z + s * (b.width * 0.5 - 0.18);
          const topBar = buildContouredRibbonMesh(
            b, -11.4, 11.4, 20,
            (x) => getBridgeDeckY(b, b.x + x) + 0.86,
            (x) => getBridgeDeckY(b, b.x + x) + 1.00,
            0.16, matDarkWood, 0.25,
          );
          topBar.position.z = rz;
          const midBar = buildContouredRibbonMesh(
            b, -11.4, 11.4, 20,
            (x) => getBridgeDeckY(b, b.x + x) + 0.44,
            (x) => getBridgeDeckY(b, b.x + x) + 0.54,
            0.12, matIron, 0.25,
          );
          midBar.position.z = rz;
          staticWorld.add(topBar, midBar);

          for (const rx of [-11.2, -9.0, -6.5, -3.5, 0, 3.5, 6.5, 9.0, 11.2]) {
            const ry = getBridgeDeckY(b, b.x + rx);
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.06, 0.18), matDarkWood);
            post.position.set(b.x + rx, ry + 0.48, rz);
            staticWorld.add(post);
          }
        }
      }
    }

    } // end map.hasCanal

    // 5. Overhead concrete slabs for half-open U-shaped pillboxes on all maps
    for (const rf of map.pillboxRoofs) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(rf.w, rf.h, rf.d), matConcrete);
      slab.position.set(rf.x, rf.y + rf.h * 0.5, rf.z);
      const capRim = new THREE.Mesh(new THREE.BoxGeometry(rf.w + 0.36, 0.14, rf.d + 0.36), matStoneTrim);
      capRim.position.set(rf.x, rf.y + rf.h + 0.05, rf.z);
      staticWorld.add(slab, capRim);

      // Decorative reinforcing sandbags perched on pillbox roof
      const faceSign = map.id === 'normandy_beach' ? -1 : (rf.x < 0 ? 1 : -1);
      for (let i = -2; i <= 2; i++) {
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.30, 0.55), matSandbag);
        bag.position.set(rf.x + faceSign * 2.1, rf.y + rf.h + 0.24, rf.z + i * 1.15);
        bag.rotation.y = Math.PI / 2 + (i % 2 ? 0.06 : -0.06);
        staticWorld.add(bag);
      }
      // Decorative shadow lintel under front opening
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, rf.d - 0.6), matIron);
      lintel.position.set(rf.x + faceSign * 2.86, rf.y - 0.08, rf.z);
      staticWorld.add(lintel);
    }

    // 6. All cover obstacles (static richly detailed & merged; destructible kept individually toggleable)
    for (const c of map.covers) {
      const br = map.hasCanal ? getBridgeAt(c.x, c.z, 0.5, map) : null;
      const baseY = br ? br.deckY - 0.05 : getArmyTerrainBaseHeight(c.x, c.z, map);
      const grp = new THREE.Group();
      grp.position.set(c.x, baseY, c.z);

      if (c.destructible) {
        // Destructible covers stay in individual groups inside this.coverMeshes
        if (c.kind === 'sandbag') {
          // 3 staggered courses of burlap sandbags + corner wooden stakes
          const rows = 3;
          const rowH = c.h / rows;
          const alongX = c.w >= c.d;
          const span = alongX ? c.w : c.d;
          const depth = alongX ? c.d : c.w;
          const bagCount = Math.max(2, Math.round(span / 0.85));
          const bagLen = span / bagCount;
          for (let r = 0; r < rows; r++) {
            const cnt = r % 2 === 1 ? bagCount - 1 : bagCount;
            const start = -((cnt - 1) * bagLen) * 0.5;
            for (let i = 0; i < cnt; i++) {
              const bMesh = new THREE.Mesh(
                new THREE.BoxGeometry(alongX ? bagLen * 0.96 : depth * 0.92, rowH * 0.92, alongX ? depth * 0.92 : bagLen * 0.96),
                matSandbag,
              );
              const off = start + i * bagLen;
              bMesh.position.set(
                alongX ? off : ((r % 2 ? 0.03 : -0.03)),
                rowH * (r + 0.5),
                alongX ? ((r % 2 ? 0.03 : -0.03)) : off,
              );
              grp.add(bMesh);
            }
          }
          for (const s of [-1, 1]) {
            const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, c.h + 0.16, 6), matDarkWood);
            stake.position.set(
              alongX ? s * (c.w * 0.48) : 0,
              (c.h + 0.16) * 0.5,
              alongX ? 0 : s * (c.d * 0.48),
            );
            grp.add(stake);
          }
        } else {
          // Wood-framed military supply crate w/ corner battens, iron straps & stacked top box
          const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h * 0.88, c.d), matCrate);
          body.position.y = c.h * 0.44;
          grp.add(body);
          for (const sx of [-1, 1]) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(0.10, c.h * 0.90, c.d + 0.05), matIron);
            band.position.set(sx * c.w * 0.36, c.h * 0.44, 0);
            grp.add(band);
          }
          const topBox = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.52, c.h * 0.32, c.d * 0.52), matWood);
          topBox.position.set(c.w * 0.12, c.h * 0.96, -c.d * 0.10);
          topBox.rotation.y = 0.28;
          grp.add(topBox);
        }
        grp.traverse((n) => {
          if (n.isMesh) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
        this.scene.add(grp);
        this.coverMeshes.set(c.id, { grp, cover: c });
        continue;
      }

      // Static architectural covers (added to staticWorld for material batching)
      if (c.kind === 'house_stone' || c.kind === 'house_brick') {
        const wallMat = c.kind === 'house_stone' ? matStone : matBrick;
        const shutterMat = c.kind === 'house_stone' ? matShutterBlue : matShutterGreen;
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.32, 0.72, c.d + 0.32), matStoneTrim);
        plinth.position.y = 0.36;
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), wallMat);
        body.position.y = c.h * 0.5;
        const cornice = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.36, 0.28, c.d + 0.36), matStoneTrim);
        cornice.position.y = c.h;
        grp.add(plinth, body, cornice);

        // Corner stone quoin blocks
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const quoin = new THREE.Mesh(new THREE.BoxGeometry(0.45, c.h, 0.45), matStoneTrim);
            quoin.position.set(sx * (c.w * 0.5 - 0.14), c.h * 0.5, sz * (c.d * 0.5 - 0.14));
            grp.add(quoin);
          }
        }

        // Authentic gabled pitched roof (two sloped tile planes + gable end walls + ridge + chimney)
        const rise = 3.4;
        const slopeLen = Math.hypot(c.d * 0.5 + 0.55, rise);
        const slopeAng = Math.atan2(rise, c.d * 0.5 + 0.55);
        for (const s of [-1, 1]) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.9, 0.24, slopeLen), matRoof);
          panel.position.set(0, c.h + rise * 0.5, s * (c.d * 0.25 + 0.22));
          panel.rotation.x = s * slopeAng;
          grp.add(panel);
        }
        const ridge = new THREE.Mesh(new THREE.BoxGeometry(c.w + 1.0, 0.28, 0.34), matSlate);
        ridge.position.y = c.h + rise + 0.08;
        grp.add(ridge);
        for (const sx of [-1, 1]) {
          const gable = makeGableTriangle(c.d, rise, 0.35, wallMat);
          gable.rotation.y = Math.PI / 2;
          gable.position.set(sx * (c.w * 0.5 - 0.175), c.h, 0);
          grp.add(gable);
        }
        // Brick chimney + clay flue pots
        const chim = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.5, 1.15), matBrick);
        chim.position.set(c.w * 0.28, c.h + rise * 0.72 + 1.0, -c.d * 0.18);
        const chimCap = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.20, 1.36), matStoneTrim);
        chimCap.position.set(c.w * 0.28, c.h + rise * 0.72 + 2.32, -c.d * 0.18);
        const flue = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 0.45, 8), matRoof);
        flue.position.set(c.w * 0.28, c.h + rise * 0.72 + 2.62, -c.d * 0.18);
        grp.add(chim, chimCap, flue);

        // Multi-pane European windows with wooden shutters & stone sills + front wooden door
        const winRows = c.h > 6.2 ? [2.4, c.h * 0.72] : [c.h * 0.56];
        for (const s of [-1, 1]) {
          for (const wy of winRows) {
            for (const wx of [-c.w * 0.30, 0, c.w * 0.30]) {
              if (s === 1 && wy < 3.0 && wx === 0) {
                const door = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.45, 0.18), matDarkWood);
                door.position.set(0, 1.25, c.d * 0.5 + 0.05);
                const step = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.55), matStoneTrim);
                step.position.set(0, 0.12, c.d * 0.5 + 0.25);
                grp.add(door, step);
                continue;
              }
              const win = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.82, 0.14), matWindow);
              win.position.set(wx, wy, s * (c.d * 0.5 + 0.04));
              const sill = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.18, 0.30), matStoneTrim);
              sill.position.set(wx, wy - 0.96, s * (c.d * 0.5 + 0.10));
              grp.add(win, sill);
              for (const sh of [-1, 1]) {
                const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.82, 0.10), shutterMat);
                shutter.position.set(wx + sh * 0.95, wy, s * (c.d * 0.5 + 0.08));
                grp.add(shutter);
              }
            }
          }
        }
      } else if (c.kind === 'church') {
        // Normandy stone church landmark: gabled nave, tall belfry, 4 clock faces, slate spire & iron cross
        const nave = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), matStone);
        nave.position.y = c.h * 0.5;
        grp.add(nave);
        const rise = 4.6;
        const slopeLen = Math.hypot(c.w * 0.5 + 0.6, rise);
        const slopeAng = Math.atan2(rise, c.w * 0.5 + 0.6);
        for (const s of [-1, 1]) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.26, c.d + 0.8), matSlate);
          panel.position.set(s * (c.w * 0.25 + 0.2), c.h + rise * 0.5, 0);
          panel.rotation.z = -s * slopeAng;
          grp.add(panel);
        }
        for (const sz of [-1, 1]) {
          const gable = makeGableTriangle(c.w, rise, 0.45, matStone);
          gable.position.set(0, c.h, sz * (c.d * 0.5 - 0.22));
          grp.add(gable);
        }
        // Tall tall church windows along flanks
        for (const s of [-1, 1]) {
          for (const wz of [-5.5, 0, 5.5]) {
            const win = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.4, 1.65), matWindow);
            win.position.set(s * (c.w * 0.5 + 0.04), c.h * 0.54, wz);
            grp.add(win);
          }
        }
        // Front double church doors facing south
        const door = new THREE.Mesh(new THREE.BoxGeometry(2.8, 4.1, 0.22), matDarkWood);
        door.position.set(0, 2.05, c.d * 0.5 + 0.05);
        grp.add(door);

        // Bell tower + clock faces + belfry louvers + spire + wrought-iron cross
        const tz = -c.d * 0.24;
        const tower = new THREE.Mesh(new THREE.BoxGeometry(6.9, 13.0, 6.9), matStone);
        tower.position.set(0, c.h + 6.2, tz);
        const towerBand = new THREE.Mesh(new THREE.BoxGeometry(7.35, 0.45, 7.35), matStoneTrim);
        towerBand.position.set(0, c.h + 7.2, tz);
        const towerCornice = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.45, 7.5), matStoneTrim);
        towerCornice.position.set(0, c.h + 12.6, tz);
        grp.add(tower, towerBand, towerCornice);

        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2;
          const belfry = new THREE.Mesh(new THREE.BoxGeometry(2.3, 3.0, 0.22), matIron);
          belfry.position.set(Math.sin(ang) * 3.45, c.h + 9.9, tz + Math.cos(ang) * 3.45);
          belfry.rotation.y = ang;
          const clock = new THREE.Mesh(new THREE.CircleGeometry(1.15, 16), matClock);
          clock.position.set(Math.sin(ang) * 3.56, c.h + 5.2, tz + Math.cos(ang) * 3.56);
          clock.rotation.y = ang;
          grp.add(belfry, clock);
        }

        const spire = new THREE.Mesh(new THREE.ConeGeometry(4.7, 9.6, 4), matSlate);
        spire.rotation.y = Math.PI * 0.25;
        spire.position.set(0, c.h + 17.5, tz);
        const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.18), matIron);
        crossV.position.set(0, c.h + 23.0, tz);
        const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, 0.18), matIron);
        crossH.position.set(0, c.h + 23.35, tz);
        grp.add(spire, crossV, crossH);
      } else if (c.kind === 'ruin') {
        // Bomb-damaged Normandy masonry ruin w/ jagged corner piers, rubble mound & charred timber beams
        const base = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h * 0.72, c.d), matStone);
        base.position.y = c.h * 0.36;
        const pierA = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.34, c.h * 1.15, c.d * 0.26), matStone);
        pierA.position.set(-c.w * 0.32, c.h * 0.58, -c.d * 0.36);
        const pierB = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.28, c.h * 0.96, c.d * 0.34), matStone);
        pierB.position.set(c.w * 0.34, c.h * 0.48, c.d * 0.30);
        const rubble = new THREE.Mesh(new THREE.DodecahedronGeometry(1.5, 0), matRubble);
        rubble.scale.set(1.4, 0.55, 1.2);
        rubble.position.set(0.6, 0.42, 0.4);
        const beam = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.82, 0.24, 0.28), matDarkWood);
        beam.position.set(-0.2, c.h * 0.74, -0.3);
        beam.rotation.z = -0.22;
        beam.rotation.y = 0.35;
        grp.add(base, pierA, pierB, rubble, beam);
      } else if (c.kind === 'wall_low') {
        // Waist-high Normandy stone wall w/ coping stones & end posts
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h - 0.14, c.d), matStone);
        body.position.y = (c.h - 0.14) * 0.5;
        const cope = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.18, 0.16, c.d + 0.18), matStoneTrim);
        cope.position.y = c.h - 0.08;
        grp.add(body, cope);
        const alongX = c.w >= c.d;
        for (const s of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(alongX ? 0.85 : c.w + 0.26, c.h + 0.18, alongX ? c.d + 0.26 : 0.85), matStoneTrim);
          post.position.set(alongX ? s * c.w * 0.5 : 0, (c.h + 0.18) * 0.5, alongX ? 0 : s * c.d * 0.5);
          grp.add(post);
        }
      } else if (c.kind === 'wreck') {
        // Detailed burnt-out WW2 tank wreck: sloped hull, track sponsons, road wheels, turret, mantlet, gun & cupola
        const hull = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.84, c.h * 0.52, c.d * 0.68), matWreck);
        hull.position.y = c.h * 0.38;
        const glacis = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.26, c.h * 0.34, c.d * 0.68), matWreck);
        glacis.position.set(c.w * 0.36, c.h * 0.38, 0);
        glacis.rotation.z = -0.58;
        grp.add(hull, glacis);
        for (const sz of [-1, 1]) {
          const track = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.94, c.h * 0.34, 0.50), matWreckDark);
          track.position.set(0, c.h * 0.20, sz * (c.d * 0.42));
          grp.add(track);
          for (let wi = -2; wi <= 2; wi++) {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.54, 10), matWreck);
            wheel.rotation.x = Math.PI / 2;
            wheel.position.set(wi * 0.92, 0.28, sz * (c.d * 0.42));
            grp.add(wheel);
          }
        }
        const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.12, 0.78, 8), matWreck);
        turret.position.set(-0.15, c.h * 0.78, 0);
        turret.rotation.y = 0.48;
        const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.48, 0.92), matWreckDark);
        mantlet.position.set(0.75, c.h * 0.78, 0.46);
        mantlet.rotation.y = -0.48;
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 2.95, 8), matWreckDark);
        barrel.rotation.z = Math.PI / 2 - 0.14;
        barrel.position.set(1.92, c.h * 0.92, 1.08);
        barrel.rotation.y = -0.48;
        const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.32, 8), matIron);
        muzzle.rotation.z = Math.PI / 2 - 0.14;
        muzzle.position.set(3.22, c.h * 1.10, 1.76);
        muzzle.rotation.y = -0.48;
        const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.24, 8), matWreckDark);
        cupola.position.set(-0.35, c.h * 1.08, -0.15);
        grp.add(turret, mantlet, barrel, muzzle, cupola);
      } else if (c.kind === 'barricade') {
        // Concrete roadblock piers + crossed steel Czech hedgehog beams + timber crossbar (batched into staticWorld)
        const alongX = c.w >= c.d;
        const span = alongX ? c.w : c.d;
        for (const s of [-1, 1]) {
          const off = s * (span * 0.32);
          const pier = new THREE.Mesh(new THREE.BoxGeometry(0.92, c.h - 0.14, 0.92), matConcrete);
          pier.position.set(alongX ? off : 0, (c.h - 0.14) * 0.5, alongX ? 0 : off);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.16, 1.06), matStoneTrim);
          cap.position.set(alongX ? off : 0, c.h - 0.08, alongX ? 0 : off);
          grp.add(pier, cap);
        }
        const beam = new THREE.Mesh(
          new THREE.BoxGeometry(alongX ? span * 0.96 : 0.24, 0.24, alongX ? 0.24 : span * 0.96),
          matDarkWood,
        );
        beam.position.set(0, c.h * 0.62, 0);
        grp.add(beam);
        for (const rot of [0.68, -0.68]) {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.14, c.h * 1.18, 0.14), matIron);
          strut.position.set(0, c.h * 0.50, 0);
          strut.rotation.x = alongX ? rot : 0;
          strut.rotation.z = alongX ? 0 : rot;
          grp.add(strut);
        }
        const cross = new THREE.Mesh(new THREE.BoxGeometry(0.14, c.h * 1.12, 0.14), matIron);
        cross.position.set(0, c.h * 0.48, 0);
        cross.rotation.z = 0.72;
        cross.rotation.y = 0.78;
        grp.add(cross);
      } else if (c.kind === 'hedge') {
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), matHedge);
        body.position.y = c.h * 0.5;
        const crown = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.96, c.h * 0.32, c.d * 0.76), matHedge);
        crown.position.y = c.h * 1.02;
        grp.add(body, crown);
      } else if (c.kind === 'boxcar') {
        // WW2 European wooden freight railcar w/ sliding iron door, pitched slate roof & twin wheel bogies
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w - 0.2, c.h - 0.75, c.d - 0.22), matBrick);
        body.position.y = (c.h - 0.75) * 0.5 + 0.65;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.15, 0.26, c.d + 0.06), matSlate);
        roof.position.y = c.h - 0.04;
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.2, 0.28, c.d - 0.28), matIron);
        chassis.position.y = 0.52;
        grp.add(body, roof, chassis);
        for (const sz of [-1, 1]) {
          const door = new THREE.Mesh(new THREE.BoxGeometry(2.6, c.h - 1.15, 0.12), matDarkWood);
          door.position.set(0, (c.h - 1.15) * 0.5 + 0.78, sz * (c.d * 0.5 - 0.08));
          grp.add(door);
          for (const bx of [-c.w * 0.36, -c.w * 0.22, c.w * 0.22, c.w * 0.36]) {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.20, 10), matWreckDark);
            wheel.rotation.x = Math.PI / 2;
            wheel.position.set(bx, 0.32, sz * (c.d * 0.32));
            grp.add(wheel);
          }
        }
        for (const sx of [-c.w * 0.48, -1.35, 1.35, c.w * 0.48]) {
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.16, c.h - 0.75, c.d - 0.12), matIron);
          rib.position.set(sx, (c.h - 0.75) * 0.5 + 0.65, 0);
          grp.add(rib);
        }
      } else if (c.kind === 'station_wall') {
        // Bombed-out Arnhem railway station brick/stone facade pier w/ pilasters, tall windows & rubble skirt
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), matBrick);
        body.position.y = c.h * 0.5;
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.36, 0.9, c.d + 0.36), matStoneTrim);
        plinth.position.y = 0.45;
        const cornice = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.42, 0.34, c.d + 0.42), matStoneTrim);
        cornice.position.y = c.h - 0.16;
        const rubble = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), matRubble);
        rubble.scale.set(1.5, 0.5, 1.1);
        rubble.position.set(0.4, 0.32, c.d * 0.5 + 0.3);
        grp.add(body, plinth, cornice, rubble);
        const alongX = c.w >= c.d;
        const span = alongX ? c.w : c.d;
        const cnt = Math.max(1, Math.floor(span / 4.2));
        for (let i = 0; i < cnt; i++) {
          const off = -span * 0.5 + ((i + 0.5) / cnt) * span;
          const win = new THREE.Mesh(
            new THREE.BoxGeometry(alongX ? 1.8 : c.w + 0.12, Math.min(3.4, c.h * 0.52), alongX ? c.d + 0.12 : 1.8),
            matWindow,
          );
          win.position.set(alongX ? off : 0, Math.min(3.1, c.h * 0.52), alongX ? 0 : off);
          grp.add(win);
        }
      } else if (c.kind === 'seawall') {
        // Atlantic Wall reinforced concrete seawall w/ lower sloped coastal lip, coping & vertical buttresses
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h + 1.2, c.d), matConcrete);
        body.position.y = (c.h - 1.2) * 0.5;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.34, 0.28, c.d + 0.16), matStoneTrim);
        cap.position.y = c.h - 0.06;
        const lip = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, c.d), matStoneTrim);
        lip.position.set(-c.w * 0.5 - 0.18, 0.28, 0);
        lip.rotation.z = 0.42;
        grp.add(body, cap, lip);
        if (c.d >= 10) {
          const bCnt = Math.max(2, Math.floor(c.d / 9));
          for (let i = 0; i < bCnt; i++) {
            const bz = -c.d * 0.42 + (i / Math.max(1, bCnt - 1)) * (c.d * 0.84);
            const rib = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.28, c.h, 0.65), matConcrete);
            rib.position.set(0, c.h * 0.5, bz);
            grp.add(rib);
          }
        }
      } else if (c.kind === 'hedgehog') {
        // Crossed 3-beam steel Czech hedgehog anti-tank obstacle on a low sandy shingle mound
        const mound = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.48, 0.22, 8), matSandbag);
        mound.position.y = 0.08;
        grp.add(mound);
        const beamSpecs = [
          [0.72, 0.65, 0],
          [-0.72, 0.65, 0.4],
          [0, 0.65, -0.78],
        ];
        for (const [rx, ry, rz] of beamSpecs) {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.35, 0.22), matIron);
          beam.position.y = 0.82;
          beam.rotation.set(rx, ry, rz);
          grp.add(beam);
        }
      } else if (c.kind === 'maze_wall') {
        // Heavy WW2 reinforced concrete fortress corridor wall w/ lower plinth, chamfered coping & pilasters
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), matConcrete);
        body.position.y = c.h * 0.5;
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.18, 0.42, c.d + 0.18), matStoneTrim);
        plinth.position.y = 0.21;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.22, 0.24, c.d + 0.22), matStoneTrim);
        cap.position.y = c.h - 0.06;
        grp.add(body, plinth, cap);
        const alongX = c.w >= c.d;
        const span = alongX ? c.w : c.d;
        if (span >= 14) {
          const cnt = Math.max(2, Math.floor(span / 10));
          for (let i = 1; i < cnt; i++) {
            const off = -span * 0.5 + (i / cnt) * span;
            const rib = new THREE.Mesh(
              new THREE.BoxGeometry(alongX ? 0.52 : c.w + 0.24, c.h - 0.2, alongX ? c.d + 0.24 : 0.52),
              matConcrete,
            );
            rib.position.set(alongX ? off : 0, c.h * 0.5, alongX ? 0 : off);
            grp.add(rib);
          }
        }
      } else if (c.kind === 'sandbox_frame') {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), matWood);
        beam.position.y = c.h * 0.5;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.32, 0.32, c.d + 0.32), matDarkWood);
        cap.position.y = c.h - 0.08;
        grp.add(beam, cap);
      } else if (c.kind === 'toy_block') {
        const tintMat = new THREE.MeshStandardMaterial({ color: c.color ?? 0xd0a76a, roughness: 0.78 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), tintMat);
        body.position.y = c.h * 0.5;
        const trim = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.16, 0.24, c.d + 0.16), matWood);
        trim.position.y = c.h - 0.14;
        const baseBand = new THREE.Mesh(new THREE.BoxGeometry(c.w + 0.14, 0.30, c.d + 0.14), matWood);
        baseBand.position.y = 0.15;
        grp.add(body, trim, baseBand);
      } else if (c.kind === 'toy_bucket') {
        const tintMat = new THREE.MeshStandardMaterial({ color: c.color ?? 0xb94d3b, roughness: 0.56, metalness: 0.08 });
        const rBot = c.w * 0.48;
        const rTop = c.w * 0.38;
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, c.h - 0.35, 16), tintMat);
        cone.position.y = (c.h - 0.35) * 0.5 + 0.22;
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(rBot + 0.20, rBot + 0.20, 0.28, 16), tintMat);
        rim.position.y = 0.14;
        const handle = new THREE.Mesh(new THREE.TorusGeometry(rBot * 0.85, 0.08, 6, 16, Math.PI), matIron);
        handle.rotation.x = Math.PI * 0.5;
        handle.position.y = 0.25;
        grp.add(cone, rim, handle);
        // Subtle sand-castle battlements on overturned bucket base
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const m = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.38, 0.52), tintMat);
          m.position.set(Math.cos(a) * (rTop * 0.78), c.h - 0.04, Math.sin(a) * (rTop * 0.78));
          m.rotation.y = -a;
          grp.add(m);
        }
      } else if (c.kind === 'toy_domino') {
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), matWood);
        body.position.y = c.h * 0.5;
        const alongX = c.w >= c.d;
        const div = new THREE.Mesh(
          new THREE.BoxGeometry(alongX ? c.w + 0.06 : 0.10, 0.08, alongX ? 0.10 : c.d + 0.06),
          matDarkWood,
        );
        div.position.y = c.h * 0.52;
        grp.add(body, div);
      } else if (c.kind === 'lcvp') {
        // Beached Higgins LCVP landing craft facing east (+X): olive-drab hull, open well, dropped bow ramp & stern wheelhouse
        const matHull = new THREE.MeshStandardMaterial({ color: 0x4d5442, roughness: 0.88, metalness: 0.16 });
        const keel = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.90, 0.42, c.d * 0.90), matHull);
        keel.position.y = 0.21;
        grp.add(keel);
        for (const sz of [-1, 1]) {
          const side = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.90, c.h * 0.72, 0.28), matHull);
          side.position.set(0, c.h * 0.42, sz * (c.d * 0.45));
          const rail = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.90, 0.12, 0.34), matDarkWood);
          rail.position.set(0, c.h * 0.80, sz * (c.d * 0.45));
          grp.add(side, rail);
        }
        const stern = new THREE.Mesh(new THREE.BoxGeometry(2.1, c.h * 0.96, c.d * 0.86), matHull);
        stern.position.set(-c.w * 0.34, c.h * 0.50, 0);
        const house = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.58, 1.3), matIron);
        house.position.set(-c.w * 0.38, c.h * 1.05, 0);
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, c.d * 0.82), matIron);
        ramp.position.set(c.w * 0.56, 0.34, 0);
        ramp.rotation.z = -0.34;
        grp.add(stern, house, ramp);
      } else {
        // Pillbox walls
        const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), matConcrete);
        body.position.y = c.h * 0.5;
        grp.add(body);
      }

      staticWorld.add(grp);
    }

    // Enable receiveShadow on all ground/terrain planes added to mapGroup so far
    this.mapGroup.traverse((n) => {
      if (n.isMesh) n.receiveShadow = true;
    });

    // Batch all static architecture into ~15 merged draw calls!
    const batchedStatic = mergeStaticByMaterial(staticWorld);
    batchedStatic.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = true;
        n.receiveShadow = true;
      }
    });
    this.mapGroup.add(batchedStatic);

    // 7. Instanced trees with 2-tier clustered foliage (3 draw calls total)
    const trunkGeo = new THREE.CylinderGeometry(0.30, 0.46, 5.4, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3b2c, roughness: 0.95 });
    const leafGeoA = new THREE.DodecahedronGeometry(3.1, 1);
    const leafGeoB = new THREE.DodecahedronGeometry(2.2, 1);
    const leafMatA = new THREE.MeshStandardMaterial({ color: 0x3b4d2b, roughness: 0.95 });
    const leafMatB = new THREE.MeshStandardMaterial({ color: 0x4b5f35, roughness: 0.94 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, map.trees.length);
    const leavesA = new THREE.InstancedMesh(leafGeoA, leafMatA, map.trees.length);
    const leavesB = new THREE.InstancedMesh(leafGeoB, leafMatB, map.trees.length);
    trunks.castShadow = true;
    trunks.receiveShadow = true;
    leavesA.castShadow = true;
    leavesA.receiveShadow = true;
    leavesB.castShadow = true;
    leavesB.receiveShadow = true;
    const dummy = new THREE.Object3D();
    map.trees.forEach((tr, i) => {
      const y = getArmyTerrainBaseHeight(tr.x, tr.z, map);
      dummy.position.set(tr.x, y + 2.6 * tr.scale, tr.z);
      dummy.scale.set(tr.scale, tr.scale, tr.scale);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, y + 6.1 * tr.scale, tr.z);
      dummy.scale.set(tr.scale * 1.05, tr.scale * 1.18, tr.scale * 1.05);
      dummy.updateMatrix();
      leavesA.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x + Math.cos(i * 2.1) * 1.4 * tr.scale, y + 7.5 * tr.scale, tr.z + Math.sin(i * 2.1) * 1.4 * tr.scale);
      dummy.scale.set(tr.scale * 0.92, tr.scale * 0.96, tr.scale * 0.92);
      dummy.updateMatrix();
      leavesB.setMatrixAt(i, dummy.matrix);
    });
    this.mapGroup.add(trunks, leavesA, leavesB);

    // 8. Conquest Flagpoles + flat ground capture rings (no tall light beams!)
    for (const f of map.flags) {
      const br = map.hasCanal ? getBridgeAt(f.x, f.z, 0.5, map) : null;
      const y = br ? br.deckY : getArmyTerrainBaseHeight(f.x, f.z, map);
      const grp = new THREE.Group();
      grp.position.set(f.x, y, f.z);

      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.11, 9.2, 6),
        new THREE.MeshStandardMaterial({ color: 0x3a3e42, metalness: 0.65, roughness: 0.45 })
      );
      pole.position.y = 4.6;
      const finial = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0xc2aa6e, metalness: 0.72, roughness: 0.35 }),
      );
      finial.position.y = 9.3;
      grp.add(pole, finial);

      const clothMat = new THREE.MeshStandardMaterial({ color: 0xdce4ea, roughness: 0.85, side: THREE.DoubleSide });
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.8), clothMat);
      cloth.position.set(1.65, 8.1, 0);
      grp.add(cloth);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xdce4ea,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(f.radius - 0.35, f.radius, 40), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;
      grp.add(ring);

      this.mapGroup.add(grp);
      this.flagVisuals.set(f.id, { grp, cloth, clothMat, ringMat, baseY: y });
    }
  }

  _makeRadialTex(size, stops) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const r = size * 0.5;
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    for (const [offset, col] of stops) g.addColorStop(offset, col);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildSkyEnvMap() {
    if (!this.renderer || typeof document === 'undefined' || !THREE.PMREMGenerator) return null;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const skyGeo = new THREE.SphereGeometry(20, 24, 16);
      const skyTex = this._makeSkyDomeTexture();
      const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(skyGeo, skyMat));
      const rt = pmrem.fromScene(envScene, 0.04);
      skyGeo.dispose();
      skyMat.dispose();
      skyTex.dispose();
      pmrem.dispose();
      return rt.texture;
    } catch {
      return null;
    }
  }

  _createFpMuzzleFlash() {
    const grp = new THREE.Group();
    const tex = this._makeRadialTex(96, [
      [0.0, 'rgba(255,255,235,1.0)'],
      [0.24, 'rgba(255,214,112,0.92)'],
      [0.58, 'rgba(255,124,32,0.42)'],
      [1.0, 'rgba(255,80,16,0.0)'],
    ]);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), mat);
    const p2 = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), mat);
    p2.rotation.y = Math.PI * 0.5;
    p2.position.z = -0.05;
    const p3 = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), mat);
    p3.rotation.x = Math.PI * 0.5;
    p3.position.z = -0.04;
    grp.add(p1, p2, p3);
    grp.visible = false;
    return grp;
  }

  _spawnShellCasing(fp) {
    if (!fp?.group || !Array.isArray(fp.ejectOffset)) return;
    if (this._shellCasings.length >= 28) {
      const old = this._shellCasings.shift();
      this.fxGroup.remove(old.mesh);
    }
    this._ejectTmp.set(fp.ejectOffset[0], fp.ejectOffset[1], fp.ejectOffset[2]);
    fp.group.localToWorld(this._ejectTmp);
    const mesh = new THREE.Mesh(this._shellGeo, this._shellMat);
    mesh.position.copy(this._ejectTmp);
    const rightDir = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const upDir = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const backDir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion);
    const vel = new THREE.Vector3()
      .addScaledVector(rightDir, 1.9 + Math.random() * 1.1)
      .addScaledVector(upDir, 1.6 + Math.random() * 0.7)
      .addScaledVector(backDir, -0.2 + (Math.random() - 0.5) * 0.6);
    this.fxGroup.add(mesh);
    this._shellCasings.push({
      mesh,
      vel,
      spinX: 16 + Math.random() * 14,
      spinZ: 12 + Math.random() * 16,
      life: 0.85,
    });
  }

  triggerFpShotFx({ airsoft = false, boltAction = false } = {}) {
    this.fpBoltKick = boltAction ? 0.0 : 0.044;
    if (airsoft) return;
    this._fpMuzzleFlashLife = 0.048;
    if (this._fpMuzzleFlash) {
      this._fpMuzzleFlash.visible = true;
      this._fpMuzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      const sc = 0.82 + Math.random() * 0.42;
      this._fpMuzzleFlash.scale.setScalar(sc);
    }
    if (this._fpMuzzleLight) {
      this._fpMuzzleLight.intensity = 3.2;
    }
    if (!boltAction && this.fpWeapon?.group?.visible) {
      this._spawnShellCasing(this.fpWeapon);
    }
  }

  _makeSkyDomeTexture() {
    const w = 1024;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    // Richer Normandy overcast sky with sunbreak warmth along the horizon
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#465c72');
    grad.addColorStop(0.22, '#698094');
    grad.addColorStop(0.40, '#96a6b0');
    grad.addColorStop(0.49, '#c4c2b8');
    grad.addColorStop(0.54, '#a6aaa4');
    grad.addColorStop(1.0, '#5a645d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Multi-layered sunlit cumulus & stratus clouds
    let s = 19440606;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 68; i++) {
      const cx = rnd() * w;
      const cy = 26 + rnd() * (h * 0.42);
      const rx = 44 + rnd() * 110;
      const ry = 10 + rnd() * 26;
      const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
      const kind = i % 3;
      if (kind === 0) {
        cg.addColorStop(0, 'rgba(245,242,232,0.34)');
        cg.addColorStop(0.55, 'rgba(220,224,222,0.16)');
      } else if (kind === 1) {
        cg.addColorStop(0, 'rgba(76,88,102,0.28)');
        cg.addColorStop(0.55, 'rgba(104,118,130,0.12)');
      } else {
        cg.addColorStop(0, 'rgba(232,226,214,0.26)');
        cg.addColorStop(0.6, 'rgba(182,190,192,0.10)');
      }
      cg.addColorStop(1, 'rgba(165,176,180,0.0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.translate(-cx, -cy);
      ctx.fillStyle = cg;
      ctx.fillRect(cx - rx, cy - rx, rx * 2, rx * 2);
      ctx.restore();
    }

    // Warm afternoon sunbreak matching directional light azimuth
    const sunAz = Math.atan2(this._sunDir.x, this._sunDir.z);
    const sx = (((sunAz / (Math.PI * 2)) + 0.75) % 1 + 1) % 1 * w;
    const sy = h * 0.34;
    const sg = ctx.createRadialGradient(sx, sy, 4, sx, sy, 195);
    sg.addColorStop(0, 'rgba(255,248,224,0.88)');
    sg.addColorStop(0.18, 'rgba(255,232,188,0.46)');
    sg.addColorStop(0.52, 'rgba(238,216,180,0.18)');
    sg.addColorStop(1, 'rgba(238,216,180,0.0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, w, h);

    // Distant Normandy horizon treeline, farmhouses & church spire silhouette
    const horizonY = h * 0.505;
    ctx.fillStyle = 'rgba(72,82,74,0.72)';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.58);
    for (let x = 0; x <= w; x += 4) {
      const wave = Math.sin(x * 0.025) * 4.5 + Math.sin(x * 0.071) * 3.0 + Math.sin(x * 0.19) * 1.8;
      ctx.lineTo(x, horizonY - 4 + wave);
    }
    ctx.lineTo(w, h * 0.58);
    ctx.closePath();
    ctx.fill();

    // Subtle village church spire & gabled rooftops along distant ridge
    ctx.fillStyle = 'rgba(64,72,68,0.82)';
    for (const bx of [140, 412, 680, 912]) {
      ctx.fillRect(bx, horizonY - 12, 18, 12);
      ctx.beginPath();
      ctx.moveTo(bx - 2, horizonY - 12);
      ctx.lineTo(bx + 9, horizonY - 20);
      ctx.lineTo(bx + 20, horizonY - 12);
      ctx.closePath();
      ctx.fill();
    }
    // Normandy steeple silhouette
    const spX = 434;
    ctx.fillRect(spX - 4, horizonY - 24, 8, 24);
    ctx.beginPath();
    ctx.moveTo(spX - 5, horizonY - 24);
    ctx.lineTo(spX, horizonY - 46);
    ctx.lineTo(spX + 5, horizonY - 24);
    ctx.closePath();
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildAtmosphere(mapId = ARMY_MAP_ID) {
    const map = getArmyMap(mapId);
    // 1. Procedural cloudy sky dome (1 draw call)
    const skyGeo = new THREE.SphereGeometry(410, 20, 12);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this._makeSkyDomeTexture(),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.mapGroup.add(sky);

    // 2. Low-lying canal & meadow mist planes (12 lightweight drifting planes)
    const mistTex = this._makeRadialTex(96, [
      [0.0, 'rgba(218,226,228,0.55)'],
      [0.5, 'rgba(195,206,208,0.28)'],
      [1.0, 'rgba(180,192,196,0.0)'],
    ]);
    const mistGeo = new THREE.PlaneGeometry(42, 34);
    mistGeo.rotateX(-Math.PI / 2);
    const mistSpots = [
      [0, 0.7, -86], [0, 0.9, -42], [0, 0.65, -18], [0, 0.75, 22], [0, 0.85, 52], [0, 0.7, 92],
      [-48, 1.3, -64], [48, 1.2, -58], [-52, 1.3, 62], [52, 1.4, 58], [-92, 1.6, 8], [92, 1.6, -12],
    ];
    for (let i = 0; i < mistSpots.length; i++) {
      const [mx, my, mz] = mistSpots[i];
      const mMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        transparent: true,
        opacity: i < 6 ? 0.28 : 0.20,
        depthWrite: false,
        fog: true,
      });
      const mesh = new THREE.Mesh(mistGeo, mMat);
      mesh.position.set(mx, my, mz);
      const sc = i < 6 ? 1.0 : 1.35;
      mesh.scale.set(sc, 1, sc);
      this.mapGroup.add(mesh);
      this._mistPlanes.push({ mesh, baseZ: mz, speed: (i % 2 ? 1 : -1) * (0.45 + (i % 3) * 0.18), idx: i });
    }

    // 3. Rising smoke plumes above burnt-out tank wrecks (pooled sprites)
    const smokeTex = this._makeRadialTex(64, [
      [0.0, 'rgba(42,44,42,0.58)'],
      [0.45, 'rgba(66,68,66,0.34)'],
      [1.0, 'rgba(92,96,94,0.0)'],
    ]);
    const wrecks = map.smokeWrecks || [];
    wrecks.forEach((w, wIdx) => {
      for (let i = 0; i < 8; i++) {
        const sMat = new THREE.SpriteMaterial({
          map: smokeTex,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(sMat);
        const phase = i / 8;
        this.mapGroup.add(sp);
        this._smokePuffs.push({
          sprite: sp,
          mat: sMat,
          ox: w.x + (i % 2 ? 0.4 : -0.4),
          oz: w.z,
          phase,
          idx: wIdx * 8 + i,
        });
      }
    });

    if (this._dustPoints) return;

    // 4. Drifting sunlit dust/ash motes (1 draw call via THREE.Points)
    const dustCount = 84;
    const dustPos = new Float32Array(dustCount * 3);
    let ds = 441944;
    const drnd = () => {
      ds = (ds * 1664525 + 1013904223) >>> 0;
      return ds / 4294967296;
    };
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (drnd() * 2 - 1) * 105;
      dustPos[i * 3 + 1] = 0.8 + drnd() * 14;
      dustPos[i * 3 + 2] = (drnd() * 2 - 1) * 95;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xe8e2d2,
      size: 0.42,
      map: this._makeRadialTex(32, [
        [0.0, 'rgba(255,250,235,0.85)'],
        [1.0, 'rgba(255,250,235,0.0)'],
      ]),
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this._dustPoints = new THREE.Points(dustGeo, dustMat);
    this.scene.add(this._dustPoints);

    // 5. Instanced soldier contact shadows (1 draw call total for up to 36 soldiers!)
    const shadowGeo = new THREE.PlaneGeometry(1.12, 1.12);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this._makeRadialTex(64, [
        [0.0, 'rgba(14,18,14,0.52)'],
        [0.55, 'rgba(14,18,14,0.22)'],
        [1.0, 'rgba(14,18,14,0.0)'],
      ]),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this._contactShadows = new THREE.InstancedMesh(shadowGeo, shadowMat, 36);
    this._contactShadows.count = 0;
    this._contactShadows.frustumCulled = false;
    this.scene.add(this._contactShadows);
  }

  setAtmosphereQuality(level = 'high') {
    this.atmoQuality = level === 'low' ? 'low' : 'high';
    const isHigh = this.atmoQuality === 'high';
    this.renderer.shadowMap.enabled = isHigh;
    if (this.sun) this.sun.castShadow = isHigh;
    this.scene.environment = isHigh ? this._envMap : null;
    if (this._dustPoints) this._dustPoints.visible = isHigh;
    this._mistPlanes.forEach((m, i) => {
      m.mesh.visible = isHigh || i < 8;
    });
    this._smokePuffs.forEach((p, i) => {
      p.sprite.visible = isHigh || (i % 8) < 5;
    });
  }

  _getParticleMat(hex) {
    let m = this._particleMats.get(hex);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: hex });
      this._particleMats.set(hex, m);
    }
    return m;
  }

  addTracer(p0, p1, team, hitKind = 'air') {
    const start = new THREE.Vector3(p0[0], p0[1], p0[2]);
    const end = new THREE.Vector3(p1[0], p1[1], p1[2]);
    const mat = team === 'red' ? this._tracerMats.red : this._tracerMats.blue;
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const line = new THREE.Line(geo, mat);
    this.fxGroup.add(line);
    this.tracers.push({ line, geo, life: 0.085, maxLife: 0.085 });

    // Pooled warm muzzle flash glow (capped at 10 active sprites)
    if (this.muzzleFlashes.length < 10) {
      const sp = new THREE.Sprite(this._flashMat);
      sp.position.copy(start);
      sp.scale.setScalar(0.55 + Math.random() * 0.25);
      this.fxGroup.add(sp);
      this.muzzleFlashes.push({ sprite: sp, life: 0.055, maxLife: 0.055 });
    }

    if (hitKind === 'cover' || hitKind === 'body' || hitKind === 'head') {
      // Non-gory diorama dust/spark tones (no red blood effects)
      const pCol = hitKind === 'head' ? 0xffcf5e : (hitKind === 'body' ? 0xdcc89b : 0xb8aa92);
      const count = hitKind === 'head' ? 6 : 3;
      const pMat = this._getParticleMat(pCol);
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(this._hitBoxGeo, pMat);
        mesh.position.copy(end);
        this.fxGroup.add(mesh);
        this.particles.push({
          mesh,
          vel: new THREE.Vector3((Math.random() - 0.5) * 4.5, 1.5 + Math.random() * 3.0, (Math.random() - 0.5) * 4.5),
          life: 0.35 + Math.random() * 0.25,
          maxLife: 0.6,
        });
      }
    }
  }

  addCoverBreakBurst(pos) {
    const center = new THREE.Vector3(pos[0], pos[1], pos[2]);
    const matA = this._getParticleMat(0x5c4c34);
    const matB = this._getParticleMat(0x8f7e60);
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(this._breakBoxGeo, i % 2 ? matB : matA);
      mesh.position.copy(center);
      this.fxGroup.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 8, 2.5 + Math.random() * 5, (Math.random() - 0.5) * 8),
        life: 0.7 + Math.random() * 0.4,
        maxLife: 1.1,
      });
    }
  }

  addDigDust(pos) {
    const center = new THREE.Vector3(pos[0], (pos[1] ?? 0) + 0.15, pos[2]);
    const matA = this._getParticleMat(0x5a4630);
    const matB = this._getParticleMat(0x7c6548);
    for (let i = 0; i < 7; i++) {
      const mesh = new THREE.Mesh(this._hitBoxGeo, i % 2 ? matB : matA);
      mesh.position.copy(center);
      this.fxGroup.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.8;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 2.2 + Math.random() * 2.8, Math.sin(ang) * spd),
        life: 0.4 + Math.random() * 0.25,
        maxLife: 0.65,
      });
    }
  }

  _buildTrenchMesh(tr) {
    const grp = new THREE.Group();
    grp.position.set(tr.x, tr.y ?? this._sampleSurfaceY(tr.x, tr.z), tr.z);
    grp.rotation.y = tr.yaw || 0;

    // Local -Z faces forward toward the enemy (matching soldier yaw convention)
    const pit = new THREE.Mesh(this._trenchGeos.pit, this._matTrenchPit);
    pit.position.set(0, 0.02, 0);
    grp.add(pit);

    for (const dz of [-0.45, 0, 0.45]) {
      const board = new THREE.Mesh(this._trenchGeos.duckboard, this._matTrenchTimber);
      board.position.set(0, 0.055, dz);
      grp.add(board);
    }

    const bermMain = new THREE.Mesh(this._trenchGeos.bermMain, this._matTrenchBerm);
    bermMain.position.set(0, 0.34, -1.18);
    const bermTop = new THREE.Mesh(this._trenchGeos.bermTop, this._matTrenchBerm);
    bermTop.position.set(0, 0.78, -1.18);
    const plank = new THREE.Mesh(this._trenchGeos.plank, this._matTrenchTimber);
    plank.position.set(0, 0.32, -0.82);
    grp.add(bermMain, bermTop, plank);

    for (const sx of [-1.2, -0.4, 0.4, 1.2]) {
      const stake = new THREE.Mesh(this._trenchGeos.stake, this._matTrenchTimber);
      stake.position.set(sx, 0.36, -0.78);
      grp.add(stake);
    }

    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(this._trenchGeos.sideBerm, this._matTrenchBerm);
      cheek.position.set(side * 1.62, 0.22, -0.58);
      grp.add(cheek);
    }

    return grp;
  }

  _syncSandbagInstances(activeSandbags) {
    const list = activeSandbags.slice(0, this._sandbagMaxCount);
    const sig = list.map((sb) => `${sb.id}:${sb.hp ?? sb.maxHp ?? 200}`).join('|');
    if (sig === this._lastSandbagSig) return;
    this._lastSandbagSig = sig;

    const rows = [
      { y: 0.18, xs: [-0.98, 0, 0.98], zOff: 0.02 },
      { y: 0.55, xs: [-0.94, 0, 0.94], zOff: -0.02 },
      { y: 0.92, xs: [-0.50, 0.50], zOff: 0.0 },
    ];
    const dummy = this._sandbagDummy;
    let outIdx = 0;
    for (const sb of list) {
      const yaw = sb.yaw || 0;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const hpFrac = sb.maxHp > 0 ? Math.max(0.25, Math.min(1, (sb.hp ?? sb.maxHp) / sb.maxHp)) : 1;
      const baseY = (sb.y ?? this._sampleSurfaceY(sb.x, sb.z)) - (1 - hpFrac) * 0.14;
      let bi = 0;
      for (const row of rows) {
        for (const lx of row.xs) {
          const lz = row.zOff + ((bi % 2) ? 0.03 : -0.03);
          const wx = sb.x + lx * cy + lz * sy;
          const wz = sb.z - lx * sy + lz * cy;
          dummy.position.set(wx, baseY + row.y, wz);
          dummy.rotation.set(0, yaw + ((bi * 19 + (sb.id || 0) * 7) % 11 - 5) * 0.018, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          this._sandbagInstanced.setMatrixAt(outIdx++, dummy.matrix);
          bi++;
        }
      }
    }
    this._sandbagInstanced.count = outIdx;
    this._sandbagInstanced.instanceMatrix.needsUpdate = true;
  }

  _sampleSurfaceY(x, z) {
    const mapId = this.currentMapId || ARMY_MAP_ID;
    const minY = getArmyMap(mapId).hasCanal ? ARMY_WATER_LEVEL + 0.04 : -2.0;
    return Math.max(minY, getArmyGroundHeight(x, z, null, mapId));
  }

  _createRibbonGeometry(segs = 36) {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const indices = new Uint16Array(segs * 6);
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      const o = i * 6;
      indices[o] = a;
      indices[o + 1] = b;
      indices[o + 2] = c;
      indices[o + 3] = b;
      indices[o + 4] = d;
      indices[o + 5] = c;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
  }

  _updateConformedRing(geo, cx, cz, rIn, rOut, yOffset) {
    const posAttr = geo.attributes.position;
    const arr = posAttr.array;
    const uc = this._ringUnitCircle;
    for (let i = 0; i < uc.length; i++) {
      const { c, s } = uc[i];
      const ix = c * rIn;
      const iz = s * rIn;
      const ox = c * rOut;
      const oz = s * rOut;
      const yIn = this._sampleSurfaceY(cx + ix, cz + iz) + yOffset;
      const yOut = this._sampleSurfaceY(cx + ox, cz + oz) + yOffset;
      const k = i * 6;
      arr[k] = ix;
      arr[k + 1] = yIn;
      arr[k + 2] = iz;
      arr[k + 3] = ox;
      arr[k + 4] = yOut;
      arr[k + 5] = oz;
    }
    posAttr.needsUpdate = true;
  }

  _updateConformedBand(geo, cx, cz, radius, yBot, yTop) {
    const posAttr = geo.attributes.position;
    const arr = posAttr.array;
    const uc = this._ringUnitCircle;
    for (let i = 0; i < uc.length; i++) {
      const { c, s } = uc[i];
      const lx = c * radius;
      const lz = s * radius;
      const sy = this._sampleSurfaceY(cx + lx, cz + lz);
      const k = i * 6;
      arr[k] = lx;
      arr[k + 1] = sy + yBot;
      arr[k + 2] = lz;
      arr[k + 3] = lx;
      arr[k + 4] = sy + yTop;
      arr[k + 5] = lz;
    }
    posAttr.needsUpdate = true;
  }

  _pushExplosionCloud(cloud) {
    while (this.explosionClouds.length >= 40) {
      const old = this.explosionClouds.shift();
      this.fxGroup.remove(old.sprite);
      old.mat.dispose();
    }
    this.fxGroup.add(cloud.sprite);
    this.explosionClouds.push(cloud);
  }

  addMortarExplosion(pos, radius = 6.5) {
    const r = Math.max(2.5, Number(radius) || 6.5);
    const baseY = Math.max(pos[1] ?? 0, this._sampleSurfaceY(pos[0], pos[2]));
    const center = new THREE.Vector3(pos[0], baseY + 0.35, pos[2]);
    const matDirt = this._getParticleMat(0x5a4c38);
    const matStone = this._getParticleMat(0x8a8274);
    const matEmber = this._getParticleMat(0xffa947);
    const debrisCount = this.atmoQuality === 'high' ? 18 : 12;
    for (let i = 0; i < debrisCount; i++) {
      const mat = i % 5 === 0 ? matEmber : (i % 2 === 0 ? matDirt : matStone);
      const mesh = new THREE.Mesh(this._breakBoxGeo, mat);
      mesh.position.copy(center);
      this.fxGroup.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 3.0 + Math.random() * 8.5;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 4.5 + Math.random() * 8.5, Math.sin(ang) * spd),
        life: 0.65 + Math.random() * 0.55,
        maxLife: 1.2,
      });
    }

    // Expanding ground shockwave ring matching the blast radius
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffe4a8,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this._shockwaveRingGeo, ringMat);
    ringMesh.position.set(pos[0], baseY + 0.30, pos[2]);
    ringMesh.scale.setScalar(1.0);
    this.fxGroup.add(ringMesh);
    this.blastRings.push({
      mesh: ringMesh,
      mat: ringMat,
      startScale: 1.0,
      endScale: r * 1.08,
      opacity0: 0.78,
      life: 0.38,
      maxLife: 0.38,
    });

    // Full-size fireball flash (separate from muzzleFlashes so it is never squashed to 0.77m)
    const fireMat = new THREE.SpriteMaterial({
      map: this._blastFireTex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const fireSp = new THREE.Sprite(fireMat);
    fireSp.position.set(pos[0], baseY + 1.5, pos[2]);
    fireSp.scale.setScalar(3.2);
    this._pushExplosionCloud({
      sprite: fireSp,
      mat: fireMat,
      vel: new THREE.Vector3(0, 2.2, 0),
      drag: 1.0,
      startScale: 3.2,
      endScale: r * 1.15,
      opacity0: 0.96,
      fadePow: 1.35,
      life: 0.26,
      maxLife: 0.26,
    });

    // Billowing central rising smoke column
    const colCount = this.atmoQuality === 'high' ? 4 : 2;
    for (let i = 0; i < colCount; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: this._blastSmokeTex,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(sMat);
      sp.position.set(
        pos[0] + (Math.random() - 0.5) * 1.8,
        baseY + 1.1 + Math.random() * 1.0,
        pos[2] + (Math.random() - 0.5) * 1.8,
      );
      sp.scale.setScalar(2.8);
      const maxLife = 2.5 + Math.random() * 0.8;
      this._pushExplosionCloud({
        sprite: sp,
        mat: sMat,
        vel: new THREE.Vector3((Math.random() - 0.5) * 1.1 + 0.7, 2.4 + Math.random() * 1.4, (Math.random() - 0.5) * 1.1),
        drag: 0.9,
        startScale: 2.8,
        endScale: 7.8 + Math.random() * 1.4,
        opacity0: 0.68,
        fadePow: 1.1,
        life: maxLife,
        maxLife,
      });
    }

    // Radial ground-skimming smoke ring filling the full hazard radius
    const radialCount = this.atmoQuality === 'high' ? 6 : 4;
    for (let i = 0; i < radialCount; i++) {
      const ang = (i / radialCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const startDist = 1.2 + Math.random() * 0.8;
      const spd = 4.8 + Math.random() * 2.6;
      const sMat = new THREE.SpriteMaterial({
        map: this._blastSmokeTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(sMat);
      sp.position.set(
        pos[0] + Math.cos(ang) * startDist,
        baseY + 0.9 + Math.random() * 0.6,
        pos[2] + Math.sin(ang) * startDist,
      );
      sp.scale.setScalar(2.4);
      const maxLife = 2.2 + Math.random() * 0.7;
      this._pushExplosionCloud({
        sprite: sp,
        mat: sMat,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 0.7 + Math.random() * 0.6, Math.sin(ang) * spd),
        drag: 2.2,
        startScale: 2.4,
        endScale: 5.8 + Math.random() * 1.0,
        opacity0: 0.62,
        fadePow: 1.15,
        life: maxLife,
        maxLife,
      });
    }
  }

  addSmokeThrow(from, to) {
    if (!from || !to) return;
    const mesh = new THREE.Mesh(this._canisterGeo, this._canisterMat);
    mesh.position.set(from[0], from[1], from[2]);
    this.fxGroup.add(mesh);
    this._smokeCanisters.push({
      mesh,
      from: [from[0], from[1], from[2]],
      to: [to[0], to[1], to[2]],
      life: 0,
      maxLife: 0.75,
    });
  }

  kickRecoil(pitch, kickZ = 0.08, opts = {}) {
    const {
      yaw = 0.008,
      boltAction = false,
      airsoft = false,
      crouching = false,
      bipodMult = 1.0,
      ads = false,
    } = opts || {};
    const stanceScale = crouching ? Math.max(0.45, Math.min(0.75, bipodMult || 0.72)) : 1.0;
    const modeScale = airsoft ? 0.22 : 1.0;
    const s = stanceScale * modeScale;

    // Gentle camera pitch (keeps background horizon stable to avoid motion sickness)
    const camPitchScale = ads ? 0.42 : 0.58;
    this.recoilPitch = Math.min(0.055, this.recoilPitch + pitch * camPitchScale * s);
    this.recoilKickZ = Math.min(0.16, this.recoilKickZ + kickZ * s);

    // Subtle FOV punch (skipped in airsoft)
    if (!airsoft) {
      this._recoilFovKick = Math.min(2.2, this._recoilFovKick + (boltAction ? 1.5 : 0.55 + pitch * 22) * stanceScale);
    }

    // Crisp spring-damped weapon kickback & muzzle flip (visible sight disruption in ADS!)
    this._fpRecZVel += (boltAction ? 1.35 : (0.72 + kickZ * 4.5)) * s;
    this._fpRecPitchVel += (boltAction ? 2.6 : (1.1 + pitch * 48)) * s;
    const randSign = Math.random() < 0.5 ? -1 : 1;
    this._fpRecYaw = Math.max(-0.045, Math.min(0.045, this._fpRecYaw + randSign * yaw * 1.4 * s));
    this._fpRecRoll = Math.max(-0.075, Math.min(0.075, this._fpRecRoll + randSign * (0.022 + yaw * 1.6) * s));

    // Heavy 2D scope reticle kick & smooth settle without shaking the zoomed world
    if (boltAction) {
      this._scopeKickY = Math.min(24, this._scopeKickY + (airsoft ? 4 : 19) * stanceScale);
    }
  }

  addHitFlinch(amount = 0.04) {
    this.hitFlinch = Math.min(0.08, this.hitFlinch + amount);
  }

  _ensureFpWeapon(team, classId) {
    const key = `${team}:${classId}`;
    if (this.fpWeapon && this.fpKey === key) return this.fpWeapon;
    if (this.fpWeapon) {
      if (this._fpMuzzleFlash && this._fpMuzzleFlash.parent === this.fpWeapon.group) {
        this.fpWeapon.group.remove(this._fpMuzzleFlash);
      }
      this.camera.remove(this.fpWeapon.group);
    }
    this.fpWeapon = createFirstPersonWeapon(team, classId);
    this.fpKey = key;
    if (this._fpMuzzleFlash) {
      this._fpMuzzleFlash.position.set(0, 0.022, this.fpWeapon.muzzleOffsetZ);
      this._fpMuzzleFlash.visible = false;
      this.fpWeapon.group.add(this._fpMuzzleFlash);
    }
    this.camera.add(this.fpWeapon.group);
    return this.fpWeapon;
  }

  projectToScreen(pos3) {
    this._tmpVec.set(pos3[0], pos3[1], pos3[2]);
    this._tmpVec.project(this.camera);
    const inFront = this._tmpVec.z >= -1 && this._tmpVec.z <= 1;
    return {
      x: (this._tmpVec.x * 0.5 + 0.5) * this.width,
      y: (-this._tmpVec.y * 0.5 + 0.5) * this.height,
      inFront,
    };
  }

  _syncBbs(snapshot) {
    const bbs = Array.isArray(snapshot?.bbs) ? snapshot.bbs : [];
    const n = Math.min(bbs.length, this._maxBbMeshes);
    for (let i = 0; i < n; i++) {
      const b = bbs[i];
      const m = this._bbMeshes[i];
      m.position.set(b.x, b.y, b.z);
      m.visible = true;
    }
    for (let i = n; i < this._maxBbMeshes; i++) {
      this._bbMeshes[i].visible = false;
    }
  }

  render(snapshot, viewOpts, dt) {
    // Decay FX & subtle canal current (gentle camera settle + spring-damped weapon kick)
    this.recoilPitch *= Math.exp(-11 * dt);
    this.recoilKickZ *= Math.exp(-18 * dt);
    const rdt = Math.min(0.04, Math.max(0, dt));
    if (rdt > 0) {
      // Critically damped springs for shoulder kickback (Z) & muzzle flip (pitch)
      this._fpRecZVel += (-220 * this._fpRecZ - 24 * this._fpRecZVel) * rdt;
      this._fpRecZ = Math.max(-0.01, Math.min(0.12, this._fpRecZ + this._fpRecZVel * rdt));
      this._fpRecPitchVel += (-185 * this._fpRecPitch - 20 * this._fpRecPitchVel) * rdt;
      this._fpRecPitch = Math.max(-0.03, Math.min(0.24, this._fpRecPitch + this._fpRecPitchVel * rdt));
    }
    this._fpRecYaw *= Math.exp(-16 * dt);
    this._fpRecRoll *= Math.exp(-15 * dt);
    this._recoilFovKick *= Math.exp(-18 * dt);
    this._scopeKickY *= Math.exp(-9.5 * dt);
    if (this._scopeKickY < 0.05) this._scopeKickY = 0;
    this.fpBoltKick *= Math.exp(-26 * dt);
    this.hitFlinch *= Math.exp(-12 * dt);
    if (this._fpMuzzleFlashLife > 0) {
      this._fpMuzzleFlashLife = Math.max(0, this._fpMuzzleFlashLife - dt);
      if (this._fpMuzzleFlash && this._fpMuzzleFlashLife <= 0) {
        this._fpMuzzleFlash.visible = false;
      }
    }
    if (this._fpMuzzleLight && this._fpMuzzleLight.intensity > 0.01) {
      this._fpMuzzleLight.intensity *= Math.exp(-32 * dt);
      if (this._fpMuzzleLight.intensity < 0.02) this._fpMuzzleLight.intensity = 0;
    }
    for (let i = this._shellCasings.length - 1; i >= 0; i--) {
      const sc = this._shellCasings[i];
      sc.life -= dt;
      if (sc.life <= 0) {
        this.fxGroup.remove(sc.mesh);
        this._shellCasings.splice(i, 1);
      } else {
        sc.vel.y -= 9.81 * dt;
        sc.mesh.position.addScaledVector(sc.vel, dt);
        sc.mesh.rotation.x += sc.spinX * dt;
        sc.mesh.rotation.z += sc.spinZ * dt;
      }
    }
    if (this.tex?.water) {
      this.tex.water.offset.y = (this.tex.water.offset.y + dt * 0.035) % 1;
      if (this.tex.bump?.water) {
        this.tex.bump.water.offset.y = this.tex.water.offset.y;
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.fxGroup.remove(tr.line);
        tr.geo.dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.fxGroup.remove(pt.mesh);
        this.particles.splice(i, 1);
      } else {
        pt.vel.y -= 11 * dt;
        pt.mesh.position.addScaledVector(pt.vel, dt);
        const s = Math.max(0.05, pt.life / pt.maxLife);
        pt.mesh.scale.setScalar(s);
      }
    }
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      const mf = this.muzzleFlashes[i];
      mf.life -= dt;
      if (mf.life <= 0) {
        this.fxGroup.remove(mf.sprite);
        this.muzzleFlashes.splice(i, 1);
      } else {
        const s = 0.25 + (mf.life / mf.maxLife) * 0.52;
        mf.sprite.scale.setScalar(s);
      }
    }
    for (let i = this.explosionClouds.length - 1; i >= 0; i--) {
      const c = this.explosionClouds[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.fxGroup.remove(c.sprite);
        c.mat.dispose();
        this.explosionClouds.splice(i, 1);
      } else {
        const frac = c.life / c.maxLife;
        const u = 1 - frac;
        const ease = 1 - (1 - u) * (1 - u);
        c.vel.multiplyScalar(Math.exp(-c.drag * dt));
        c.sprite.position.addScaledVector(c.vel, dt);
        c.sprite.scale.setScalar(c.startScale + (c.endScale - c.startScale) * ease);
        c.mat.opacity = c.opacity0 * Math.pow(Math.max(0, frac), c.fadePow);
      }
    }
    for (let i = this._smokeCanisters.length - 1; i >= 0; i--) {
      const sc = this._smokeCanisters[i];
      sc.life += dt;
      if (sc.life >= sc.maxLife) {
        this.fxGroup.remove(sc.mesh);
        this._smokeCanisters.splice(i, 1);
      } else {
        const u = sc.life / sc.maxLife;
        const arc = Math.sin(u * Math.PI) * 2.4;
        sc.mesh.position.set(
          sc.from[0] + (sc.to[0] - sc.from[0]) * u,
          sc.from[1] + (sc.to[1] - sc.from[1]) * u + arc,
          sc.from[2] + (sc.to[2] - sc.from[2]) * u,
        );
        sc.mesh.rotation.x += 10 * dt;
        sc.mesh.rotation.z += 7 * dt;
      }
    }
    for (let i = this.blastRings.length - 1; i >= 0; i--) {
      const br = this.blastRings[i];
      br.life -= dt;
      if (br.life <= 0) {
        this.fxGroup.remove(br.mesh);
        br.mat.dispose();
        this.blastRings.splice(i, 1);
      } else {
        const u = 1 - (br.life / br.maxLife);
        const ease = 1 - (1 - u) * (1 - u);
        br.mesh.scale.setScalar(br.startScale + (br.endScale - br.startScale) * ease);
        br.mat.opacity = br.opacity0 * (1 - u);
      }
    }

    // Drift mist planes, tank-wreck smoke plumes & dust motes gently
    const tAtmo = snapshot?.t ?? (performance.now() * 0.001);
    for (const m of this._mistPlanes) {
      if (!m.mesh.visible) continue;
      m.mesh.position.z = m.baseZ + Math.sin(tAtmo * 0.14 + m.idx * 1.1) * 4.5;
    }
    for (const p of this._smokePuffs) {
      if (!p.sprite.visible) continue;
      const u = (p.phase + tAtmo * 0.16) % 1;
      const py = 2.0 + u * 11.5;
      const swayX = u * 4.2 + Math.sin(tAtmo * 0.8 + p.idx) * 0.55;
      const swayZ = -u * 2.1 + Math.cos(tAtmo * 0.6 + p.idx) * 0.45;
      p.sprite.position.set(p.ox + swayX, py, p.oz + swayZ);
      const sc = 1.6 + u * 5.8;
      p.sprite.scale.set(sc, sc, 1);
      p.mat.opacity = Math.sin(u * Math.PI) * 0.36;
    }
    if (this._dustPoints?.visible) {
      this._dustPoints.position.x = Math.sin(tAtmo * 0.11) * 6.0;
      this._dustPoints.position.y = Math.cos(tAtmo * 0.18) * 0.8;
    }

    if (!snapshot) {
      this.renderer.render(this.scene, this.camera);
      return { projectedFlags: [], projectedSoldiers: [] };
    }

    // Sync active map geometry automatically whenever snapshot.mapId changes
    const snapMapId = normalizeArmyMapId(snapshot.mapId || this.currentMapId || ARMY_MAP_ID);
    if (snapMapId !== this.currentMapId) {
      this.loadMap(snapMapId);
    }
    this._syncBbs(snapshot);

    // Sync destructible cover visibility
    for (const [id, entry] of this.coverMeshes.entries()) {
      entry.grp.visible = isArmyCoverAlive(entry.cover, snapshot.coverStates, snapMapId);
    }

    // Sync dug-in field trenches
    const activeTrenches = Array.isArray(snapshot.trenches) ? snapshot.trenches : [];
    const seenTrenches = new Set();
    for (const tr of activeTrenches) {
      seenTrenches.add(tr.id);
      let grp = this.trenchMeshes.get(tr.id);
      if (!grp) {
        grp = this._buildTrenchMesh(tr);
        grp.traverse((n) => {
          if (n.isMesh) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
        this.scene.add(grp);
        this.trenchMeshes.set(tr.id, grp);
      }
      const hpFrac = tr.maxHp > 0 ? Math.max(0.2, Math.min(1, (tr.hp ?? tr.maxHp) / tr.maxHp)) : 1;
      grp.position.y = (tr.y ?? 0) - (1 - hpFrac) * 0.14;
    }
    for (const [id, grp] of this.trenchMeshes.entries()) {
      if (!seenTrenches.has(id)) {
        this.scene.remove(grp);
        this.trenchMeshes.delete(id);
      }
    }

    // Sync deployable sandbag barricades via single InstancedMesh draw call (max 48 barricades = 384 bags)
    const activeSandbags = Array.isArray(snapshot.sandbags) ? snapshot.sandbags : [];
    this._syncSandbagInstances(activeSandbags);

    // Sync lightweight pooled tactical smoke clouds (max 6)
    const activeSmokes = Array.isArray(snapshot.smokeClouds) ? snapshot.smokeClouds : [];
    const nowSec = snapshot.t || 0;
    for (let i = 0; i < this._smokeCloudPool.length; i++) {
      const slot = this._smokeCloudPool[i];
      const c = activeSmokes[i];
      if (!c) {
        slot.grp.visible = false;
        continue;
      }
      slot.grp.visible = true;
      slot.grp.position.set(c.x, c.y, c.z);
      const scaleR = (c.radius || 7.0) * (0.38 + 0.62 * (c.density ?? 0));
      slot.grp.scale.setScalar(scaleR);
      slot.grp.rotation.y = (nowSec * 0.14 + c.id) * (i % 2 ? 1 : -1);
      slot.mat.opacity = 0.76 * Math.max(0, Math.min(1, c.density ?? 0));
    }

    // Sync conquest flags
    for (const f of snapshot.flags || []) {
      const v = this.flagVisuals.get(f.id);
      if (!v) continue;
      const col = f.owner === 'blue' ? 0x5eb0ff : (f.owner === 'red' ? 0xff6b5c : 0xe4edf5);
      v.clothMat.color.setHex(col);
      v.ringMat.color.setHex(f.contested ? 0xffd24d : col);
      v.cloth.position.y = 3.2 + Math.abs(f.progress) * 4.9;
      v.cloth.rotation.y = Math.sin(nowSec * 3.2 + f.x) * 0.16;
    }

    const selfId = viewOpts?.selfId ?? 1;
    const self = snapshot.soldiers.find((s) => s.id === selfId) || snapshot.soldiers[0];
    const spectateMode = Boolean(viewOpts?.spectateMode);
    const spectateCam = viewOpts?.spectateCam || 'tps';
    const isOverview = spectateMode && spectateCam === 'overview';
    const binoActive = Boolean(!spectateMode && self?.alive && self?.classId === 'officer' && viewOpts?.binocularsActive);
    const tpMode = isOverview ? true : (binoActive ? false : (spectateMode ? spectateCam === 'tps' : Boolean(viewOpts?.tps && !viewOpts?.adsActive)));

    // Sync pooled incoming mortar ankle-height terrain-conforming warning rings (NO warning smoke!)
    const activeMortars = Array.isArray(snapshot.mortars) ? snapshot.mortars : [];
    for (let i = 0; i < this._mortarRings.length; i++) {
      const pool = this._mortarRings[i];
      const m = activeMortars[i];
      if (!m) {
        pool.grp.visible = false;
        continue;
      }
      pool.grp.visible = true;
      pool.grp.position.set(m.x, 0, m.z);
      const r = m.radius || 6.5;
      if (pool.lastX !== m.x || pool.lastZ !== m.z || pool.lastR !== r) {
        this._updateConformedRing(pool.outerGeo, m.x, m.z, r - 0.52, r + 0.04, 0.28);
        this._updateConformedBand(pool.bandGeo, m.x, m.z, r, 0.12, 0.44);
        pool.lastX = m.x;
        pool.lastZ = m.z;
        pool.lastR = r;
      }
      const frac = Math.max(0, Math.min(1, m.timer / Math.max(0.1, m.warnSec || 1.25)));
      const curR = Math.max(0.75, r * frac);
      this._updateConformedRing(pool.innerGeo, m.x, m.z, Math.max(0.2, curR - 0.48), curR, 0.31);
      const pulse = Math.abs(Math.sin(nowSec * 14));
      const ringCol = frac < 0.35 ? 0xfff6c8 : 0xffe047;
      pool.outerMat.opacity = 0.64 + 0.32 * pulse;
      pool.bandMat.opacity = 0.26 + 0.18 * pulse;
      pool.outerMat.color.setHex(ringCol);
      pool.bandMat.color.setHex(ringCol);
      pool.innerMat.opacity = 0.94;
    }

    // Sync Officer binoculars ankle-height terrain-conforming target placement ring
    const binoTarget = viewOpts?.binoTarget;
    if (binoActive && binoTarget?.valid) {
      this._binoAimRing.visible = true;
      this._binoAimRing.position.set(binoTarget.x, 0, binoTarget.z);
      if (
        Number.isNaN(this._binoLastPos.x)
        || Math.hypot(binoTarget.x - this._binoLastPos.x, binoTarget.z - this._binoLastPos.z) > 0.08
      ) {
        this._updateConformedRing(this._binoAimOuterGeo, binoTarget.x, binoTarget.z, 6.0, 6.55, 0.28);
        this._updateConformedBand(this._binoAimBandGeo, binoTarget.x, binoTarget.z, 6.5, 0.12, 0.42);
        this._binoLastPos.x = binoTarget.x;
        this._binoLastPos.z = binoTarget.z;
      }
      const ready = (self?.mortarCooldown || 0) <= 0;
      const aimCol = ready ? 0x76ff9e : 0xffbe55;
      this._binoAimRingMat.color.setHex(aimCol);
      this._binoAimBandMat.color.setHex(aimCol);
      this._binoAimRingMat.opacity = ready ? (0.58 + 0.24 * Math.sin(nowSec * 6)) : 0.45;
      this._binoAimBandMat.opacity = ready ? (0.24 + 0.12 * Math.sin(nowSec * 6)) : 0.20;
    } else {
      this._binoAimRing.visible = false;
    }

    // Sync soldiers + update single-draw-call instanced contact shadows
    const seen = new Set();
    let shadowCount = 0;
    const dummy = this._shadowDummy;
    for (const s of snapshot.soldiers) {
      seen.add(s.id);
      let entry = this.soldierMeshes.get(s.id);
      if (!entry || entry.classId !== s.classId || entry.team !== s.team) {
        if (entry) this.scene.remove(entry.root);
        entry = createSoldierMesh(s.team, s.classId);
        entry.root.traverse((n) => {
          if (n.isMesh) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
        this.scene.add(entry.root);
        this.soldierMeshes.set(s.id, entry);
      }
      const hideSelf = !isOverview && s.id === selfId && s.alive && !tpMode;
      entry.root.visible = !hideSelf;
      entry.root.position.set(s.pos[0], s.pos[1], s.pos[2]);
      entry.root.rotation.y = s.yaw;

      if (this._contactShadows && !hideSelf && shadowCount < 36) {
        dummy.position.set(s.pos[0], s.pos[1] + 0.04, s.pos[2]);
        const shScale = !s.alive ? 1.35 : (s.crouching ? 1.12 : 1.0);
        dummy.scale.set(shScale, 1, shScale);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        this._contactShadows.setMatrixAt(shadowCount++, dummy.matrix);
      }

      animateSoldierRig(entry, s, dt);
    }
    for (const [id, entry] of this.soldierMeshes.entries()) {
      if (!seen.has(id)) {
        this.scene.remove(entry.root);
        this.soldierMeshes.delete(id);
      }
    }
    if (this._contactShadows) {
      this._contactShadows.count = shadowCount;
      this._contactShadows.instanceMatrix.needsUpdate = true;
    }

    // Texel-snapped directional sun shadow frustum tracking around active focus
    if (this.sun?.castShadow && this.sunTarget) {
      const focusX = isOverview ? (viewOpts?.overview?.targetX ?? 0) : (self?.pos?.[0] ?? 0);
      const focusZ = isOverview ? (viewOpts?.overview?.targetZ ?? 0) : (self?.pos?.[2] ?? 0);
      const texelStep = 112 / 2048;
      const sx = Math.round(focusX / texelStep) * texelStep;
      const sz = Math.round(focusZ / texelStep) * texelStep;
      this.sunTarget.position.set(sx, 0, sz);
      this.sun.position.set(
        sx + this._sunDir.x * 175,
        this._sunDir.y * 175,
        sz + this._sunDir.z * 175,
      );
      this.sunTarget.updateMatrixWorld();
    }

    // Camera & First-person weapon
    let useScope = false;
    if (isOverview) {
      const ov = viewOpts?.overview || {};
      const yaw = ov.yaw ?? 0.45;
      const pitch = ov.pitch ?? 0.58;
      const dist = ov.dist ?? 72;
      const tx = ov.targetX ?? 0;
      const tz = ov.targetZ ?? 0;
      const cp = Math.cos(pitch);
      this.currentFov += (56 - this.currentFov) * (1 - Math.exp(-10 * dt));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(
        tx + Math.sin(yaw) * cp * dist,
        2.5 + Math.sin(pitch) * dist,
        tz + Math.cos(yaw) * cp * dist,
      );
      this.camera.lookAt(tx, 2.5, tz);
      if (this.fpWeapon) this.fpWeapon.group.visible = false;
    } else if (self) {
      const wp = getArmyWeaponSpec(self.team, self.classId);
      const aimYaw = spectateMode ? self.yaw : (viewOpts?.aimYaw ?? self.yaw);
      const aimPitch = (spectateMode ? self.pitch : (viewOpts?.aimPitch ?? self.pitch)) + (spectateMode ? 0 : this.recoilPitch + this.hitFlinch * Math.sin(nowSec * 40));
      const dir = getAimDir(aimYaw, Math.max(-1.25, Math.min(1.25, aimPitch)));
      const targetEyeH = getEyeHeight(self.crouching) + (self.crouching ? (self.peekUp || 0) * ARMY_PEEK_MAX_RISE : 0);
      const poseOff = getSoldierPoseOffset(self);
      if (this._camEyeY === null || this._camSelfId !== self.id || (!this._camWasAlive && self.alive)) {
        this._camEyeY = targetEyeH;
      } else {
        this._camEyeY += (targetEyeH - this._camEyeY) * (1 - Math.exp(-15 * dt));
      }
      const justDied = !self.alive && (this._camWasAlive || !this._deathCamActive || this._camSelfId !== self.id);
      if (self.alive) {
        this._deathCamActive = false;
        this._deathCamTime = 0;
      } else if (justDied) {
        this._deathCamActive = true;
        this._deathCamTime = 0;
        this._deathCamStartYaw = aimYaw;
        this._deathCamStartPos.copy(this.camera.position);
        this._deathCamPos.copy(this.camera.position);
        this._deathCamLook.set(self.pos[0], self.pos[1] + 0.9, self.pos[2]);
      }
      this._camSelfId = self.id;
      this._camWasAlive = Boolean(self.alive);
      const eyeY = self.pos[1] + this._camEyeY;
      const weaponBusy = (self.boltTimer || 0) > 0 || (self.reloadTimer || 0) > 0;
      const adsActive = Boolean(self.alive && !binoActive && !weaponBusy && (spectateMode ? (spectateCam === 'fps' && self.ads) : viewOpts?.adsActive));
      useScope = adsActive && Boolean(wp.scope);

      const targetFov = !self.alive ? 64 : (binoActive ? 24 : (adsActive ? wp.adsFov : (self.sprinting ? 78 : 70)));
      const fovRate = !self.alive ? 4 : 15;
      this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-fovRate * dt));
      this.camera.fov = this.currentFov + this._recoilFovKick * (useScope ? 0.5 : 1.0);
      this.camera.updateProjectionMatrix();

      if (!self.alive) {
        // 2-phase lingering aftermath cam: low close watch during collapse, brief killer glance, then gentle pull-up
        this._deathCamTime += dt;
        const t = this._deathCamTime;
        const smooth = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
        const settle = smooth(t / 1.5);
        const pull = smooth((t - 1.8) / 3.4);
        const ang = this._deathCamStartYaw + 0.35 * settle + Math.max(0, t - 1.8) * 0.12;
        const dist = 2.5 + 1.4 * settle + 8.6 * pull;
        const height = 1.25 - 0.10 * settle + 6.35 * pull;
        const idealX = self.pos[0] + Math.sin(ang) * dist;
        const idealZ = self.pos[2] + Math.cos(ang) * dist;
        const groundH = getArmyTerrainBaseHeight(idealX, idealZ, snapMapId);
        const desired = { x: idealX, y: Math.max(groundH + 0.45, self.pos[1] + height), z: idealZ };
        const anchor = { x: self.pos[0], y: self.pos[1] + 0.9, z: self.pos[2] };
        const camBlock = raycastArmyCover(anchor, desired, snapshot.coverStates, snapshot.trenches, snapshot.sandbags, snapMapId);
        let goalX = desired.x;
        let goalY = desired.y;
        let goalZ = desired.z;
        if (camBlock) {
          const pullFactor = Math.max(0.28, camBlock.t * 0.86);
          goalX = anchor.x + (desired.x - anchor.x) * pullFactor;
          goalY = anchor.y + (desired.y - anchor.y) * pullFactor;
          goalZ = anchor.z + (desired.z - anchor.z) * pullFactor;
        }
        let lookX = self.pos[0];
        let lookY = self.pos[1] + 0.55 + 0.45 * pull;
        let lookZ = self.pos[2];
        const killerPos = viewOpts?.deathInfo?.killerPos;
        if (Array.isArray(killerPos) && killerPos.length === 3) {
          const kx = killerPos[0] - self.pos[0];
          const kz = killerPos[2] - self.pos[2];
          const kDist = Math.hypot(kx, kz);
          if (kDist > 0.5) {
            const glance = smooth((t - 0.45) / 0.55) * (1 - smooth((t - 1.85) / 1.15)) * 0.42;
            const shift = glance * Math.min(14, kDist);
            lookX += (kx / kDist) * shift;
            lookZ += (kz / kDist) * shift;
            lookY = Math.max(self.pos[1] + 0.7, lookY + ((killerPos[1] + 1.0) - lookY) * glance * 0.35);
          }
        }
        const damp = 1 - Math.exp(-3.2 * dt);
        this._deathCamPos.x += (goalX - this._deathCamPos.x) * damp;
        this._deathCamPos.y += (goalY - this._deathCamPos.y) * damp;
        this._deathCamPos.z += (goalZ - this._deathCamPos.z) * damp;
        this._deathCamLook.x += (lookX - this._deathCamLook.x) * damp;
        this._deathCamLook.y += (lookY - this._deathCamLook.y) * damp;
        this._deathCamLook.z += (lookZ - this._deathCamLook.z) * damp;
        this.camera.position.copy(this._deathCamPos);
        this.camera.lookAt(this._deathCamLook);
      } else if (tpMode) {
        // Over-the-shoulder TPS camera clamped against cover/walls so it never clips through objects
        const rgtX = Math.cos(aimYaw);
        const rgtZ = -Math.sin(aimYaw);
        const idealX = self.pos[0] - dir.x * 3.8 + rgtX * 0.72;
        const idealY = Math.max(getArmyTerrainBaseHeight(idealX, self.pos[2] - dir.z * 3.8, snapMapId) + 0.8, eyeY + 0.52 - dir.y * 1.4);
        const idealZ = self.pos[2] - dir.z * 3.8 + rgtZ * 0.72;
        const anchor = { x: self.pos[0] + poseOff.dx, y: eyeY + 0.08, z: self.pos[2] + poseOff.dz };
        const desired = { x: idealX + poseOff.dx, y: idealY, z: idealZ + poseOff.dz };
        const camBlock = raycastArmyCover(anchor, desired, snapshot.coverStates, snapshot.trenches, snapshot.sandbags, snapMapId);
        if (camBlock) {
          const pull = Math.max(0.18, camBlock.t * 0.86);
          this.camera.position.set(
            anchor.x + (desired.x - anchor.x) * pull,
            anchor.y + (desired.y - anchor.y) * pull,
            anchor.z + (desired.z - anchor.z) * pull,
          );
        } else {
          this.camera.position.set(desired.x, desired.y, desired.z);
        }
        this.camera.lookAt(anchor.x + dir.x * 65, eyeY + dir.y * 65, anchor.z + dir.z * 65);
      } else {
        const adsP = getSoldierAdsOrigin(self);
        this.camera.position.set(adsP.x, eyeY, adsP.z);
        this.camera.lookAt(adsP.x + dir.x * 80, eyeY + dir.y * 80, adsP.z + dir.z * 80);
        if (Math.abs(poseOff.lean) > 0.001) {
          this.camera.rotateZ(-poseOff.lean * 0.078);
        }
      }

      const fp = this._ensureFpWeapon(self.team, self.classId);
      fp.group.visible = self.alive && !tpMode && !useScope && !binoActive;
      if (fp.group.visible) {
        const spd = Math.hypot(self.vel[0], self.vel[2]);
        const bobX = spd > 0.35 && !adsActive ? Math.sin(self.walkPhase) * 0.012 : 0;
        const bobY = spd > 0.35 && !adsActive ? Math.abs(Math.cos(self.walkPhase)) * 0.014 : 0;
        const reloadDip = self.reloadTimer > 0 ? -0.18 * Math.sin(Math.min(1, self.reloadTimer / wp.reloadSec) * Math.PI) : 0;
        const boltPhase = (self.boltTimer || 0) > 0 ? Math.sin(Math.min(1, self.boltTimer / (wp.boltCycleSec || 2.0)) * Math.PI) : 0;
        const tx = (adsActive ? 0.0 : 0.21) - boltPhase * 0.035;
        const ty = (adsActive ? -0.048 : -0.19) + reloadDip - boltPhase * 0.055;
        const tz = (adsActive ? -0.19 : -0.34) + boltPhase * 0.05;
        const lerpF = Math.min(1, 18 * dt);
        this._fpBaseX += (tx + bobX - this._fpBaseX) * lerpF;
        this._fpBaseY += (ty - bobY - this._fpBaseY) * lerpF;
        this._fpBaseZ += (tz - this._fpBaseZ) * Math.min(1, 20 * dt);
        const recZClamped = Math.min(adsActive ? 0.075 : 0.12, this._fpRecZ);
        fp.group.position.set(
          this._fpBaseX,
          this._fpBaseY + this._fpRecPitch * (adsActive ? 0.055 : 0.09),
          this._fpBaseZ + recZClamped,
        );
        if (self.sprinting) {
          fp.group.rotation.set(-0.22, 0.35, -poseOff.lean * 0.12);
        } else if (self.reloadTimer > 0) {
          fp.group.rotation.set(-0.35, 0, 0.36 * Math.sin(Math.min(1, self.reloadTimer / wp.reloadSec) * Math.PI) - poseOff.lean * 0.12);
        } else if (boltPhase > 0) {
          fp.group.rotation.set(-0.18 * boltPhase, -0.12 * boltPhase, 0.28 * boltPhase - poseOff.lean * 0.12);
        } else {
          fp.group.rotation.set(
            this._fpRecPitch * (adsActive ? 0.85 : 1.15),
            this._fpRecYaw * (adsActive ? 0.65 : 1.0),
            -poseOff.lean * 0.12 + this._fpRecRoll * (adsActive ? 0.70 : 1.15),
          );
        }

        // Reciprocating bolt / op-rod / charging-handle kick & bolt-action shell ejection
        if (fp.boltGroup) {
          fp.boltGroup.position.z = boltPhase > 0 ? (0.055 * boltPhase) : this.fpBoltKick;
        }
        if (wp.boltAction && (self.boltTimer || 0) > 0) {
          if (boltPhase > 0.85 && !this._boltCasingSpawned && !snapshot.rules?.airsoftMode) {
            this._boltCasingSpawned = true;
            this._spawnShellCasing(fp);
          }
        } else {
          this._boltCasingSpawned = false;
        }
        // Detachable magazine drop & reinsert during reload
        if (fp.magGroup) {
          const reloadFrac = self.reloadTimer > 0 ? Math.min(1, self.reloadTimer / Math.max(0.1, wp.reloadSec)) : 0;
          fp.magGroup.position.y = reloadFrac > 0 ? (-0.16 * Math.sin(reloadFrac * Math.PI)) : 0;
        }
      }
    }

    this.renderer.render(this.scene, this.camera);

    // Project markers for HUD
    const projectedFlags = (snapshot.flags || []).map((f) => {
      const v = this.flagVisuals.get(f.id);
      const sp = this.projectToScreen([f.x, (v?.baseY || 0) + 10.5, f.z]);
      const dist = self ? Math.round(Math.hypot(f.x - self.pos[0], f.z - self.pos[2])) : 0;
      return { ...f, screen: sp, dist };
    });

    const projectedSoldiers = [];
    if (spectateMode) {
      const maxD = isOverview ? 220 : 140;
      const refX = isOverview ? (viewOpts?.overview?.targetX ?? 0) : (self?.pos[0] ?? 0);
      const refZ = isOverview ? (viewOpts?.overview?.targetZ ?? 0) : (self?.pos[2] ?? 0);
      for (const s of snapshot.soldiers) {
        if (!s.alive) continue;
        if (!isOverview && self && s.id === self.id) continue;
        const dist = Math.hypot(s.pos[0] - refX, s.pos[2] - refZ);
        if (dist > maxD) continue;
        const sp = this.projectToScreen([s.pos[0], s.pos[1] + (s.crouching ? 1.55 : 2.15), s.pos[2]]);
        if (sp.inFront) {
          projectedSoldiers.push({ id: s.id, name: s.name, team: s.team, isAlly: s.team === 'blue', dist: Math.round(dist), screen: sp });
        }
      }
    } else if (self) {
      for (const s of snapshot.soldiers) {
        if (s.id === self.id || !s.alive) continue;
        const isAlly = s.team === self.team;
        if (!isAlly && s.spotTimer <= 0) continue;
        const dist = Math.hypot(s.pos[0] - self.pos[0], s.pos[2] - self.pos[2]);
        if (!isAlly && dist > 110) continue;
        if (!isAlly && isLineBlockedByArmySmoke(
          { x: self.pos[0], y: self.pos[1] + 1.4, z: self.pos[2] },
          { x: s.pos[0], y: s.pos[1] + 1.2, z: s.pos[2] },
          activeSmokes,
        )) continue;
        const sp = this.projectToScreen([s.pos[0], s.pos[1] + (s.crouching ? 1.55 : 2.15), s.pos[2]]);
        if (sp.inFront) {
          projectedSoldiers.push({ id: s.id, name: s.name, team: s.team, isAlly, dist: Math.round(dist), screen: sp });
        }
      }
    }

    // Subtle afternoon sun-haze glare factor when looking toward the sun
    let sunGlare = null;
    if (this.atmoQuality === 'high' && !useScope) {
      this.camera.getWorldDirection(this._camFwd);
      const dot = this._camFwd.dot(this._sunDir);
      if (dot > 0.45) {
        this._sunWorldPt.copy(this.camera.position).addScaledVector(this._sunDir, 240);
        const sp = this.projectToScreen([this._sunWorldPt.x, this._sunWorldPt.y, this._sunWorldPt.z]);
        if (sp.inFront) {
          sunGlare = {
            strength: Math.min(1, (dot - 0.45) / 0.55),
            x: sp.x,
            y: sp.y,
          };
        }
      }
    }

    const inSmokeDensity = (!isOverview && self?.alive)
      ? getArmySmokeDensityAt({ x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z }, activeSmokes)
      : 0;

    return { projectedFlags, projectedSoldiers, useScope, sunGlare, inSmokeDensity, scopeKickY: this._scopeKickY };
  }
}
