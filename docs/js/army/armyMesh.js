// Baked Pattern A (5.8-head faceless diorama miniature) soldier meshes
// (7 articulated draw-call meshes per soldier, 2 shared materials total across 32 soldiers,
//  procedural herringbone cloth micro-texture + bump map, zero-runtime-cost vertex-baked AO)
// and richly textured first-person weapon viewmodels for BATTLE STATION : ARMY.
import * as THREE from 'three';
import { getArmyFaction, getArmyWeaponSpec, normalizeArmyClass } from '../../games/army/armyClasses.js';
import { createStyledSoldierMesh, getSoldierMicroTextures } from './armySoldierStyles.js';

const bakedTemplateCache = new Map();
const sharedFinishMats = new Map();
let cachedFpTex = null;

function getSharedBakedMaterials(finish = 'painted') {
  if (sharedFinishMats.has(finish)) return sharedFinishMats.get(finish);
  const isPlastic = finish === 'plastic_tan' || finish === 'plastic_grey';
  const isHybrid = finish === 'hybrid';
  const micro = !isPlastic ? getSoldierMicroTextures() : null;
  const bodyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: isPlastic ? 0.40 : (isHybrid ? 0.50 : 0.84),
    metalness: isPlastic ? 0.04 : 0.06,
  });
  if (micro?.clothMap) {
    bodyMat.map = micro.clothMap;
    bodyMat.bumpMap = micro.clothBump;
    bodyMat.bumpScale = 0.011;
  }
  const mats = {
    bodyMat,
    weaponMat: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: isPlastic ? 0.36 : 0.54,
      metalness: isPlastic ? 0.06 : 0.24,
    }),
  };
  sharedFinishMats.set(finish, mats);
  return mats;
}

// DOM-guarded procedural walnut, laminated beech, gunmetal, Bakelite & perforated cooling-jacket textures.
function getFirstPersonTextures() {
  if (cachedFpTex) return cachedFpTex;
  if (typeof document === 'undefined') {
    cachedFpTex = {
      woodMap: null,
      laminateMap: null,
      metalMap: null,
      bakeliteMap: null,
      jacketMap: null,
    };
    return cachedFpTex;
  }
  const size = 128;
  // 1. Rich American walnut stock wood grain
  const cw = document.createElement('canvas');
  cw.width = size;
  cw.height = size;
  const wctx = cw.getContext('2d');
  wctx.fillStyle = '#cfa984';
  wctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const wave = Math.sin(y * 0.28) * 16 + Math.sin(y * 0.09) * 10;
    const shade = Math.max(0, Math.min(255, Math.round(182 + wave)));
    wctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.78)}, ${Math.round(shade * 0.56)})`;
    wctx.fillRect(0, y, size, 1);
  }
  wctx.strokeStyle = 'rgba(62,34,14,0.34)';
  for (let i = 0; i < 20; i++) {
    wctx.beginPath();
    const y0 = (i / 20) * size;
    wctx.moveTo(0, y0);
    wctx.bezierCurveTo(size * 0.33, y0 + ((i % 2 ? 1 : -1) * 5), size * 0.66, y0 - ((i % 2 ? 1 : -1) * 4), size, y0 + 2);
    wctx.stroke();
  }
  const woodMap = new THREE.CanvasTexture(cw);
  woodMap.wrapS = THREE.RepeatWrapping;
  woodMap.wrapT = THREE.RepeatWrapping;
  woodMap.colorSpace = THREE.SRGBColorSpace;

  // 2. German laminated beechwood (stratified lighter amber/tan layers for G43 & Kar98k)
  const cl = document.createElement('canvas');
  cl.width = size;
  cl.height = size;
  const lctx = cl.getContext('2d');
  lctx.fillStyle = '#d7be93';
  lctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const stripe = Math.sin(y * 0.92) * 18 + Math.sin(y * 0.21) * 9;
    const r = Math.max(0, Math.min(255, Math.round(212 + stripe)));
    const g = Math.max(0, Math.min(255, Math.round(184 + stripe * 0.92)));
    const b = Math.max(0, Math.min(255, Math.round(138 + stripe * 0.80)));
    lctx.fillStyle = `rgb(${r},${g},${b})`;
    lctx.fillRect(0, y, size, 1);
  }
  lctx.strokeStyle = 'rgba(98,68,36,0.28)';
  for (let i = 0; i < 16; i++) {
    lctx.beginPath();
    const y0 = (i / 16) * size;
    lctx.moveTo(0, y0);
    lctx.lineTo(size, y0 + ((i % 2 ? 1 : -1) * 2));
    lctx.stroke();
  }
  const laminateMap = new THREE.CanvasTexture(cl);
  laminateMap.wrapS = THREE.RepeatWrapping;
  laminateMap.wrapT = THREE.RepeatWrapping;
  laminateMap.colorSpace = THREE.SRGBColorSpace;

  // 3. Brushed blued/parkerized gunmetal micro-wear
  const cm = document.createElement('canvas');
  cm.width = size;
  cm.height = size;
  const mctx = cm.getContext('2d');
  mctx.fillStyle = '#cfd4d8';
  mctx.fillRect(0, 0, size, size);
  let s = 19440101;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 210; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const w = 12 + rnd() * 32;
    mctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(48,54,60,0.22)';
    mctx.fillRect(x, y, w, 1.5);
  }
  const metalMap = new THREE.CanvasTexture(cm);
  metalMap.wrapS = THREE.RepeatWrapping;
  metalMap.wrapT = THREE.RepeatWrapping;
  metalMap.colorSpace = THREE.SRGBColorSpace;

  // 4. Mottled reddish-brown German Bakelite (MP 40 lower/grip & MG 34 pistol grip)
  const cb = document.createElement('canvas');
  cb.width = size;
  cb.height = size;
  const bctx = cb.getContext('2d');
  bctx.fillStyle = '#5a2b20';
  bctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const rx = 5 + rnd() * 14;
    const ry = 2 + rnd() * 6;
    bctx.fillStyle = i % 3 === 0 ? 'rgba(130,66,42,0.26)' : (i % 3 === 1 ? 'rgba(34,14,10,0.28)' : 'rgba(96,42,28,0.22)');
    bctx.beginPath();
    bctx.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
    bctx.fill();
  }
  const bakeliteMap = new THREE.CanvasTexture(cb);
  bakeliteMap.wrapS = THREE.RepeatWrapping;
  bakeliteMap.wrapT = THREE.RepeatWrapping;
  bakeliteMap.colorSpace = THREE.SRGBColorSpace;

  // 5. MG 34 perforated cylindrical cooling jacket texture (staggered circular vent holes)
  const cj = document.createElement('canvas');
  cj.width = size;
  cj.height = size;
  const jctx = cj.getContext('2d');
  jctx.fillStyle = '#3c4248';
  jctx.fillRect(0, 0, size, size);
  jctx.strokeStyle = 'rgba(120,130,140,0.20)';
  for (let y = 0; y < size; y += 8) {
    jctx.beginPath();
    jctx.moveTo(0, y);
    jctx.lineTo(size, y);
    jctx.stroke();
  }
  const cols = 8;
  const rows = 8;
  const stepX = size / cols;
  const stepY = size / rows;
  for (let ry = 0; ry < rows; ry++) {
    for (let cx = 0; cx < cols; cx++) {
      const px = (cx + (ry % 2 ? 0.5 : 0)) * stepX;
      const py = (ry + 0.5) * stepY;
      jctx.fillStyle = '#07090b';
      jctx.beginPath();
      jctx.arc(px, py, stepX * 0.30, 0, Math.PI * 2);
      jctx.fill();
      jctx.strokeStyle = 'rgba(150,160,168,0.34)';
      jctx.lineWidth = 1.0;
      jctx.beginPath();
      jctx.arc(px, py, stepX * 0.31, Math.PI * 0.9, Math.PI * 1.9);
      jctx.stroke();
    }
  }
  const jacketMap = new THREE.CanvasTexture(cj);
  jacketMap.wrapS = THREE.RepeatWrapping;
  jacketMap.wrapT = THREE.RepeatWrapping;
  jacketMap.repeat.set(2, 3);
  jacketMap.colorSpace = THREE.SRGBColorSpace;

  cachedFpTex = { woodMap, laminateMap, metalMap, bakeliteMap, jacketMap };
  return cachedFpTex;
}

// Pure-Three.js colored geometry merger with UV preservation & zero-cost vertex-baked AO.
function mergeColoredGroup(rootObj, aoOpts = {}) {
  rootObj.position.set(0, 0, 0);
  rootObj.rotation.set(0, 0, 0);
  rootObj.scale.set(1, 1, 1);
  rootObj.updateMatrixWorld(true);

  const parts = [];
  let totalVerts = 0;

  rootObj.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    const baseGeo = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    baseGeo.applyMatrix4(node.matrixWorld);
    if (!baseGeo.attributes.normal) {
      baseGeo.computeVertexNormals();
    }
    const pos = baseGeo.attributes.position;
    const nrm = baseGeo.attributes.normal;
    if (!pos || !nrm || pos.count <= 0) {
      baseGeo.dispose();
      return;
    }
    const uv = baseGeo.attributes.uv || null;
    const matColor = node.material?.color || new THREE.Color(0xffffff);
    parts.push({ geo: baseGeo, pos, nrm, uv, color: matColor });
    totalVerts += pos.count;
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  const { headShadowY = null, waistCreaseY = null, innerLegSide = 0, ankleCreaseY = null } = aoOpts;

  let offset = 0;
  for (const part of parts) {
    const pArr = part.pos.array;
    const nArr = part.nrm.array;
    positions.set(pArr, offset * 3);
    normals.set(nArr, offset * 3);
    if (part.uv) {
      uvs.set(part.uv.array, offset * 2);
    }
    const r = part.color.r;
    const g = part.color.g;
    const b = part.color.b;
    for (let i = 0; i < part.pos.count; i++) {
      const pi = i * 3;
      const vx = pArr[pi];
      const vy = pArr[pi + 1];
      const vz = pArr[pi + 2];
      const nx = nArr[pi];
      const ny = nArr[pi + 1];

      // Hemisphere baked ambient occlusion (bright sky crown, darker undersides)
      let ao = 1.0;
      if (ny > 0.25) ao *= 1.0 + Math.min(0.07, (ny - 0.25) * 0.09);
      else if (ny < -0.15) ao *= Math.max(0.76, 1.0 + (ny + 0.15) * 0.28);

      // Authentic cast shadow beneath helmet brim over faceless head & neck
      if (headShadowY !== null && vy < headShadowY && vz < 0.05) {
        const d = Math.min(1, (headShadowY - vy) / 0.11);
        ao *= 1.0 - d * 0.20;
      }
      // Subtle tunic/belt crease fold darkening
      if (waistCreaseY !== null && vy > waistCreaseY - 0.06 && vy < waistCreaseY + 0.06) {
        const t = 1.0 - Math.abs(vy - waistCreaseY) / 0.06;
        ao *= 1.0 - t * 0.14;
      }
      // Inner-thigh / ankle crevice occlusion
      if (innerLegSide !== 0 && nx * (-innerLegSide) > 0.25) {
        ao *= 0.88;
      }
      if (ankleCreaseY !== null && Math.abs(vy - ankleCreaseY) < 0.07) {
        ao *= 0.86;
      }

      const idx = (offset + i) * 3;
      colors[idx] = Math.min(1, r * ao);
      colors[idx + 1] = Math.min(1, g * ao);
      colors[idx + 2] = Math.min(1, b * ao);
    }
    offset += part.pos.count;
    part.geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function getBakedSoldierTemplate(team, classId, finish = 'painted') {
  classId = normalizeArmyClass(classId);
  const key = `${finish}:${team}:${classId}`;
  if (bakedTemplateCache.has(key)) return bakedTemplateCache.get(key);

  const src = createStyledSoldierMesh({
    style: 'diorama',
    finish,
    team,
    classId,
    withBase: false,
  });

  // Detach weapon, head, and knees so all articulate independently with zero draw-call bloat
  src.upperPivot.remove(src.weaponGroup);
  src.upperPivot.remove(src.headPivot);
  src.leftLeg.remove(src.leftKnee);
  src.rightLeg.remove(src.rightKnee);
  src.bodyPivot.remove(src.leftLeg);
  src.bodyPivot.remove(src.rightLeg);

  // Move pelvis mesh(es) into upperPivot so hip seams remain airtight
  const pelvisMeshes = src.bodyPivot.children.filter((c) => c.isMesh);
  for (const pm of pelvisMeshes) {
    src.bodyPivot.remove(pm);
    pm.position.set(0, -0.02, 0);
    src.upperPivot.add(pm);
  }
  src.bodyPivot.remove(src.upperPivot);

  const spec = src.spec;
  const tpl = {
    upperGeo: mergeColoredGroup(src.upperPivot, { waistCreaseY: 0.02 }),
    headGeo: mergeColoredGroup(src.headPivot, { headShadowY: 0.16 }),
    leftThighGeo: mergeColoredGroup(src.leftLeg, { innerLegSide: -1 }),
    leftKneeGeo: mergeColoredGroup(src.leftKnee, { innerLegSide: -1, ankleCreaseY: -spec.shinLen }),
    rightThighGeo: mergeColoredGroup(src.rightLeg, { innerLegSide: 1 }),
    rightKneeGeo: mergeColoredGroup(src.rightKnee, { innerLegSide: 1, ankleCreaseY: -spec.shinLen }),
    weaponGeo: mergeColoredGroup(src.weaponGroup),
    spec,
  };
  bakedTemplateCache.set(key, tpl);
  return tpl;
}

export function createSoldierMesh(team, classId, finish = 'painted') {
  const tpl = getBakedSoldierTemplate(team, classId, finish);
  const mats = getSharedBakedMaterials(finish);
  const spec = tpl.spec;

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const upperPivot = new THREE.Group();
  upperPivot.position.set(0, spec.waistY, 0);
  bodyPivot.add(upperPivot);

  const upperMesh = new THREE.Mesh(tpl.upperGeo, mats.bodyMat);
  upperPivot.add(upperMesh);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, spec.torsoH + 0.025, 0);
  headPivot.scale.setScalar(spec.headScale);
  const headMesh = new THREE.Mesh(tpl.headGeo, mats.bodyMat);
  headPivot.add(headMesh);
  upperPivot.add(headPivot);

  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(spec.shoulderX * 0.68, spec.torsoH * 0.64, -0.18);
  const weaponMesh = new THREE.Mesh(tpl.weaponGeo, mats.weaponMat);
  weaponGroup.add(weaponMesh);
  upperPivot.add(weaponGroup);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-spec.hipSpread, spec.waistY - 0.02, 0);
  const leftThigh = new THREE.Mesh(tpl.leftThighGeo, mats.bodyMat);
  const leftKnee = new THREE.Mesh(tpl.leftKneeGeo, mats.bodyMat);
  leftKnee.position.set(0, -spec.thighLen, 0);
  leftLeg.add(leftThigh, leftKnee);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(spec.hipSpread, spec.waistY - 0.02, 0);
  const rightThigh = new THREE.Mesh(tpl.rightThighGeo, mats.bodyMat);
  const rightKnee = new THREE.Mesh(tpl.rightKneeGeo, mats.bodyMat);
  rightKnee.position.set(0, -spec.thighLen, 0);
  rightLeg.add(rightThigh, rightKnee);

  bodyPivot.add(leftLeg, rightLeg);

  return {
    root,
    bodyPivot,
    upperPivot,
    headPivot,
    leftLeg,
    leftKnee,
    rightLeg,
    rightKnee,
    weaponGroup,
    classId,
    team,
    finish,
    spec,
  };
}

function lerpNum(a, b, t) {
  return a + (b - a) * t;
}

function dampNum(cur, target, rate, dt) {
  return cur + (target - cur) * (1 - Math.exp(-rate * Math.max(0, dt)));
}

function smoothStepRange(a, b, t) {
  const u = Math.max(0, Math.min(1, (t - a) / Math.max(1e-5, b - a)));
  return u * u * (3 - 2 * u);
}

function evalGaitLeg(p, hipBias, hipAmp, kneeBase, kneeLiftAmp, cushionAmp) {
  const hipX = hipBias + Math.sin(p) * hipAmp;
  const swingLift = Math.max(0, Math.cos(p - 0.35));
  const cushion = Math.max(0, Math.sin(p - 0.55));
  const kneeX = -(kneeBase + swingLift * kneeLiftAmp + cushion * cushionAmp);
  return { hipX, kneeX };
}

export function animateSoldierRig(entry, s, dt = 1 / 60) {
  if (!entry || !s) return;
  const safeDt = Math.min(0.08, Math.max(0, dt));
  if (!entry.animState) {
    entry.animState = {
      phase: (s.id || 0) * 1.37,
      crouchBlend: s.crouching ? 1 : 0,
      moveBlend: 0,
      sprintBlend: 0,
      adsBlend: s.ads ? 1 : 0,
      leanBlend: s.lean || 0,
      peekBlend: s.crouching ? (s.peekUp || 0) : 0,
      strafeBlend: 0,
      backBlend: 0,
      deathTime: s.alive ? 0 : 1.0,
      deathStartPelvisY: entry.spec.waistY,
      deathStartCrouch: s.crouching ? 1 : 0,
      deathMode: null,
      deathSideDir: ((s.id || 0) % 2 ? 1 : -1),
      idleTime: (s.id || 0) * 0.91,
    };
  }
  const anim = entry.animState;
  const { bodyPivot, upperPivot, headPivot, leftLeg, leftKnee, rightLeg, rightKnee, weaponGroup, spec } = entry;

  if (!s.alive) {
    if (anim.deathMode === null) {
      const hitFwd = Number.isFinite(s.deathHitFwd) ? s.deathHitFwd : 0;
      const hitRight = Number.isFinite(s.deathHitRight) ? s.deathHitRight : 0;
      const isHead = Boolean(s.deathHeadshot);
      const style = Number.isFinite(s.deathStyle) ? s.deathStyle : ((s.id || 0) % 3);
      if (hitFwd < -0.22) {
        anim.deathMode = (isHead && style === 0) ? 'front' : 'back';
      } else if (hitFwd > 0.22) {
        anim.deathMode = 'front';
      } else {
        anim.deathMode = 'side';
      }
      // Rz(-π/2) tilts torso right (+X), so bullet pushing right (hitRight > 0) gives -1
      anim.deathSideDir = Math.abs(hitRight) > 0.12
        ? (hitRight >= 0 ? -1 : 1)
        : (((s.id || 0) + style) % 2 ? 1 : -1);
    }

    const isHead = Boolean(s.deathHeadshot);
    const mode = anim.deathMode;
    const sideDir = anim.deathSideDir;
    const t = anim.deathTime = Math.min(1.2, anim.deathTime + safeDt);

    // Phase 1: Impact recoil & knee buckle (0.00 -> 0.34s; faster knee collapse on headshot)
    const recoil = smoothStepRange(0.0, 0.14, t) * (1 - 0.55 * smoothStepRange(0.28, 0.72, t));
    const buckle = smoothStepRange(isHead ? 0.0 : 0.02, isHead ? 0.22 : 0.34, t);
    // Phase 2: Gravity crumple fall (0.18 -> 0.70s) + subtle damped ground-impact thud
    const fall = smoothStepRange(0.18, 0.70, t);
    const thud = (t > 0.68 && t < 0.90) ? Math.sin(((t - 0.68) / 0.22) * Math.PI) * 0.045 : 0;
    // Phase 3: Lagged secondary limb / head / weapon settle (0.35 -> 0.95s)
    const settle = smoothStepRange(0.35, 0.95, t);

    const startPelvisY = Number.isFinite(anim.deathStartPelvisY) ? anim.deathStartPelvisY : spec.waistY;
    const midPelvis = Math.min(startPelvisY, 0.48);
    const p1 = lerpNum(startPelvisY, midPelvis, buckle);
    const pelvisY = lerpNum(p1, 0.15, fall) + thud * 0.18;

    let bodyRx = 0;
    let bodyRz = 0;
    let bodyDx = 0;
    let bodyDz = 0;
    let upRx = 0, upRy = 0, upRz = 0;
    let hdRx = 0, hdRy = 0, hdRz = 0;
    let lHip = 0, lKnee = -0.05, rHip = 0, rKnee = -0.05;

    if (mode === 'back') {
      bodyRx = (fall - thud) * 1.49;
      bodyRz = sideDir * fall * 0.24;
      bodyDz = 0.34 * smoothStepRange(0.05, 0.70, t);
      upRx = 0.36 * recoil * (1 - settle) + 0.06 * settle;
      upRy = sideDir * 0.22 * fall;
      hdRx = 0.42 * recoil * (isHead ? 1.35 : 1.0) * (1 - settle) + 0.18 * settle;
      hdRy = sideDir * 0.48 * settle;
      hdRz = sideDir * 0.22 * settle;
      lHip = lerpNum(0.62 * buckle, 0.26, settle);
      lKnee = lerpNum(-1.15 * buckle, -0.44, settle);
      rHip = lerpNum(0.34 * buckle, 0.10, settle);
      rKnee = lerpNum(-0.82 * buckle, -0.18, settle);
    } else if (mode === 'front') {
      bodyRx = -(fall - thud) * 1.48;
      bodyRz = sideDir * fall * 0.28;
      bodyDz = -0.26 * smoothStepRange(0.05, 0.70, t);
      upRx = -0.52 * recoil * (1 - settle) - 0.08 * settle;
      upRy = -sideDir * 0.20 * settle;
      hdRx = -0.20 * settle;
      hdRy = sideDir * 0.68 * settle;
      hdRz = sideDir * 0.24 * settle;
      lHip = lerpNum(0.85 * buckle, 0.36, settle);
      lKnee = lerpNum(-1.30 * buckle, -0.78, settle);
      rHip = lerpNum(-0.22 * buckle, -0.16, settle);
      rKnee = lerpNum(-1.25 * buckle, -0.28, settle);
    } else {
      bodyRz = sideDir * (fall - thud) * 1.48;
      bodyRx = -0.18 * fall;
      bodyDx = -sideDir * 0.28 * smoothStepRange(0.05, 0.70, t);
      upRx = -0.26 * buckle * (1 - settle);
      upRy = sideDir * 0.34 * recoil * (1 - settle);
      upRz = sideDir * 0.16 * settle;
      hdRx = 0.12 * recoil * (1 - settle);
      hdRy = -sideDir * 0.42 * settle;
      hdRz = sideDir * 0.34 * settle;
      lHip = lerpNum(0.68 * buckle, 0.52, settle);
      lKnee = lerpNum(-1.05 * buckle, -0.86, settle);
      rHip = lerpNum(0.18 * buckle, 0.12, settle);
      rKnee = lerpNum(-0.78 * buckle, -0.32, settle);
    }

    const cosTilt = Math.cos(bodyRx) * Math.cos(bodyRz);
    bodyPivot.rotation.set(bodyRx, 0, bodyRz);
    bodyPivot.position.set(bodyDx, pelvisY - spec.waistY * cosTilt, bodyDz);
    upperPivot.position.set(0, spec.waistY, 0);
    upperPivot.rotation.set(upRx, upRy, upRz);
    headPivot.rotation.set(hdRx, hdRy, hdRz);
    leftLeg.position.set(-spec.hipSpread, spec.waistY - 0.02, 0);
    rightLeg.position.set(spec.hipSpread, spec.waistY - 0.02, 0);
    leftLeg.rotation.set(lHip, 0, 0);
    leftKnee.rotation.set(Math.min(-0.02, lKnee), 0, 0);
    rightLeg.rotation.set(rHip, 0, 0);
    rightKnee.rotation.set(Math.min(-0.02, rKnee), 0, 0);
    weaponGroup.position.set(
      spec.shoulderX * 0.68 - sideDir * 0.08 * settle,
      spec.torsoH * 0.64 - 0.12 * settle,
      -0.18 + 0.04 * settle,
    );
    weaponGroup.rotation.set(-0.12 - 0.30 * settle, 0.2, sideDir * 0.48 * settle);
    return;
  }

  anim.deathTime = 0;
  anim.deathMode = null;
  anim.idleTime += safeDt;

  const vel = s.vel || [0, 0, 0];
  const vx = Array.isArray(vel) ? vel[0] : (vel.x || 0);
  const vz = Array.isArray(vel) ? vel[2] : (vel.z || 0);
  const spd = Math.hypot(vx, vz);
  const yaw = s.yaw || 0;
  const fwdX = -Math.sin(yaw);
  const fwdZ = -Math.cos(yaw);
  const rgtX = Math.cos(yaw);
  const rgtZ = -Math.sin(yaw);
  const localFwd = vx * fwdX + vz * fwdZ;
  const localRight = vx * rgtX + vz * rgtZ;

  const isDigging = (s.digTimer || 0) > 0 || (s.buildTimer || 0) > 0;
  anim.crouchBlend = dampNum(anim.crouchBlend, (s.crouching || isDigging) ? 1 : 0, 13, safeDt);
  anim.moveBlend = dampNum(anim.moveBlend, Math.min(1, Math.max(0, (spd - 0.18) / 1.4)), 11, safeDt);
  anim.sprintBlend = dampNum(anim.sprintBlend, (s.sprinting && !s.crouching) ? 1 : 0, 10, safeDt);
  anim.adsBlend = dampNum(anim.adsBlend, s.ads ? 1 : 0, 14, safeDt);
  anim.leanBlend = dampNum(anim.leanBlend || 0, s.lean || 0, 13, safeDt);
  anim.peekBlend = dampNum(anim.peekBlend || 0, (s.crouching && !isDigging) ? (s.peekUp || 0) : 0, 14, safeDt);
  anim.strafeBlend = dampNum(
    anim.strafeBlend,
    spd > 0.25 ? Math.max(-1, Math.min(1, localRight / Math.max(1.2, spd))) : 0,
    10,
    safeDt,
  );
  anim.backBlend = dampNum(
    anim.backBlend,
    (spd > 0.25 && localFwd < -0.25) ? Math.min(1, -localFwd / Math.max(1.0, spd)) : 0,
    10,
    safeDt,
  );

  const standRate = lerpNum(lerpNum(2.25, 2.75, anim.adsBlend), 1.95, anim.sprintBlend);
  const strideRate = lerpNum(standRate, 3.25, anim.crouchBlend);
  const phaseSign = (localFwd < -0.35 && Math.abs(localFwd) >= Math.abs(localRight) * 0.6) ? -1 : 1;
  if (spd > 0.15) {
    anim.phase += spd * safeDt * strideRate * phaseSign;
  }

  const pL = anim.phase;
  const pR = anim.phase + Math.PI;
  const cb = anim.crouchBlend * (1 - anim.peekBlend * 0.72);
  const mb = anim.moveBlend;
  const sb = anim.sprintBlend;
  const ab = anim.adsBlend;
  const ln = anim.leanBlend;
  const st = anim.strafeBlend;
  const bk = anim.backBlend;
  const absSt = Math.abs(st);

  // Layer 1: Standing (athletic idle -> grounded natural stride)
  const sHipBias = lerpNum(0.05, 0.10, sb) * (1 - bk);
  const sHipAmp = lerpNum(0.50, 0.76, sb) * (1 - 0.24 * absSt) * (1 - 0.15 * bk);
  const sKneeBase = lerpNum(0.08, 0.14, sb);
  const sKneeLift = lerpNum(0.66, 1.02, sb);
  const sCushion = lerpNum(0.16, 0.22, sb);
  const standL = evalGaitLeg(pL, sHipBias, sHipAmp, sKneeBase, sKneeLift, sCushion);
  const standR = evalGaitLeg(pR, sHipBias, sHipAmp, sKneeBase, sKneeLift, sCushion);
  const standLHip = lerpNum(0.10, standL.hipX, mb);
  const standLKnee = lerpNum(-0.10, standL.kneeX, mb);
  const standRHip = lerpNum(-0.12, standR.hipX, mb);
  const standRKnee = lerpNum(-0.08, standR.kneeX, mb);
  const standY = -mb * (1 - Math.abs(Math.cos(anim.phase))) * lerpNum(0.042, 0.068, sb);

  // Layer 2: Stationary tactical kneel vs active alternating crouch-walk duck-stride
  const cWalkL = evalGaitLeg(pL, 0.72, 0.46, 0.90, 0.46, 0.16);
  const cWalkR = evalGaitLeg(pR, 0.72, 0.46, 0.90, 0.46, 0.16);
  const crouchLHip = lerpNum(1.14, cWalkL.hipX, mb);
  const crouchLKnee = lerpNum(-1.28, cWalkL.kneeX, mb);
  const crouchLZ = lerpNum(-0.06, 0, mb);
  const crouchRHip = lerpNum(-0.34, cWalkR.hipX, mb);
  const crouchRKnee = lerpNum(-1.42, cWalkR.kneeX, mb);
  const crouchRZ = lerpNum(0.04, 0, mb);
  const crouchY = lerpNum(-0.32, -0.24 - (1 - Math.abs(Math.cos(anim.phase))) * 0.042, mb);

  // Blend stand <-> crouch smoothly
  const finalY = lerpNum(standY, crouchY, cb);
  const finalLHip = lerpNum(standLHip, crouchLHip, cb);
  const finalLKnee = Math.min(-0.02, lerpNum(standLKnee, crouchLKnee, cb));
  const finalLZ = lerpNum(0, crouchLZ, cb);
  const finalRHip = lerpNum(standRHip, crouchRHip, cb);
  const finalRKnee = Math.min(-0.02, lerpNum(standRKnee, crouchRKnee, cb));
  const finalRZ = lerpNum(0, crouchRZ, cb);
  const strafeScissor = st * Math.sin(anim.phase) * 0.16 * mb;

  const weightRoll = -Math.sin(anim.phase) * mb * lerpNum(0.026, 0.046, cb) - st * 0.055 * mb;
  bodyPivot.position.set(ln * 0.14, finalY, 0);
  bodyPivot.rotation.set(0, 0, weightRoll);
  anim.deathStartPelvisY = spec.waistY + finalY;
  anim.deathStartCrouch = cb;

  leftLeg.position.set(-spec.hipSpread, spec.waistY - 0.02, finalLZ);
  rightLeg.position.set(spec.hipSpread, spec.waistY - 0.02, finalRZ);
  leftLeg.rotation.set(finalLHip, 0, strafeScissor);
  rightLeg.rotation.set(finalRHip, 0, -strafeScissor);
  leftKnee.rotation.set(finalLKnee, 0, 0);
  rightKnee.rotation.set(finalRKnee, 0, 0);

  // Upper torso: breathing + forward lean (-Rx tilts torso forward toward -Z) + counter-stride twist + ADS stance
  const breath = Math.sin(anim.idleTime * 2.15) * 0.008 * (1 - mb * 0.5);
  const bladeYaw = lerpNum(-0.10, -0.26, ab);
  const aimPitch = Math.max(-0.42, Math.min(0.42, (s.pitch || 0) * 0.48));
  const digBob = isDigging ? Math.sin(anim.idleTime * 11.5) : 0;
  const baseLean = (isDigging ? (0.36 + digBob * 0.14) : lerpNum(lerpNum(0.04, 0.18, sb), 0.18, cb)) + mb * lerpNum(0.04, 0.08, cb) - bk * 0.06;
  const twistYaw = bladeYaw + (isDigging ? digBob * 0.16 : Math.sin(anim.phase) * mb * lerpNum(0.09, 0.05, cb) * (1 - ab * 0.55));
  upperPivot.position.set(ln * 0.22, spec.waistY + breath, 0);
  upperPivot.rotation.set(-baseLean + (isDigging ? 0 : aimPitch * 0.45), twistYaw, -weightRoll * 0.5 - ln * 0.36);

  // Head: stays level & tracks aim target smoothly with subtle cheek-weld on ADS
  const headPitch = isDigging ? 0.24 : (aimPitch * 0.45 + baseLean * 0.68);
  headPivot.rotation.set(headPitch, -twistYaw, ab * 0.12 + cb * 0.04 + ln * 0.12);

  // Smooth blended weapon stance (hip / ADS / sprint / bolt-or-reload tilt / slung while digging)
  const wpBaseY = spec.torsoH * 0.64;
  const hipWpY = wpBaseY - 0.02;
  const adsWpY = spec.torsoH * 0.76;
  const sprintWpY = wpBaseY - 0.04;
  const wpX = lerpNum(lerpNum(spec.shoulderX * 0.68, spec.shoulderX * 0.45, ab), spec.shoulderX * 0.66, sb);
  const wpY = lerpNum(lerpNum(hipWpY, adsWpY, ab), sprintWpY, sb);
  const wpZ = lerpNum(lerpNum(-0.18, -0.21, ab), -0.16, sb);
  const wpRotX = lerpNum(lerpNum(-0.12, 0.02, ab), -0.18, sb);
  const wpRotY = lerpNum(lerpNum(0.22, -bladeYaw, ab), 0.30, sb);
  const wpRotZ = lerpNum(0, -0.14, sb);
  const busyTilt = isDigging ? 0.48 : (((s.reloadTimer || 0) > 0 || (s.boltTimer || 0) > 0) ? 0.18 : 0);
  weaponGroup.position.set(wpX, wpY - busyTilt * 0.18, wpZ);
  weaponGroup.rotation.set(wpRotX - busyTilt * 0.55, wpRotY, wpRotZ + busyTilt * 0.65);
}

const _fpSegUp = new THREE.Vector3(0, 1, 0);
function orientWeaponSegment(mesh, fromX, fromY, fromZ, toX, toY, toZ) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dz = toZ - fromZ;
  const len = Math.hypot(dx, dy, dz);
  mesh.position.set((fromX + toX) * 0.5, (fromY + toY) * 0.5, (fromZ + toZ) * 0.5);
  if (len > 1e-5) {
    mesh.quaternion.setFromUnitVectors(_fpSegUp, new THREE.Vector3(dx / len, dy / len, dz / len));
  }
  return mesh;
}

function addHoodedFrontSight(group, z, mat) {
  const hood = new THREE.Mesh(new THREE.TorusGeometry(0.0155, 0.0028, 6, 16), mat);
  hood.position.set(0, 0.044, z);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.018, 0.010), mat);
  post.position.set(0, 0.039, z);
  group.add(hood, post);
}

function addFpArms(group, mats, pose = {}) {
  const rHandPos = pose.rHandPos || [0.024, -0.062, 0.065];
  const rCuffFrom = pose.rCuffFrom || [0.032, -0.070, 0.088];
  const rCuffTo = pose.rCuffTo || [0.048, -0.088, 0.124];
  const rSleeveFrom = pose.rSleeveFrom || [0.046, -0.086, 0.120];
  const rSleeveTo = pose.rSleeveTo || [0.140, -0.186, 0.330];

  const lHandPos = pose.lHandPos || [-0.022, -0.044, -0.23];
  const lCuffFrom = pose.lCuffFrom || [-0.036, -0.056, -0.205];
  const lCuffTo = pose.lCuffTo || [-0.060, -0.074, -0.172];
  const lSleeveFrom = pose.lSleeveFrom || [-0.056, -0.071, -0.178];
  const lSleeveTo = pose.lSleeveTo || [-0.196, -0.182, 0.012];

  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.043, 10, 8), mats.hand);
  rHand.scale.set(0.92, 0.95, 1.15);
  rHand.position.set(rHandPos[0], rHandPos[1], rHandPos[2]);
  const rCuff = orientWeaponSegment(
    new THREE.Mesh(new THREE.CylinderGeometry(0.051, 0.047, 0.042, 8), mats.cuff),
    rCuffFrom[0], rCuffFrom[1], rCuffFrom[2], rCuffTo[0], rCuffTo[1], rCuffTo[2]
  );
  const rSleeve = orientWeaponSegment(
    new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.049, 0.25, 8), mats.sleeve),
    rSleeveFrom[0], rSleeveFrom[1], rSleeveFrom[2], rSleeveTo[0], rSleeveTo[1], rSleeveTo[2]
  );

  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.041, 10, 8), mats.hand);
  lHand.scale.set(0.95, 0.85, 1.2);
  lHand.position.set(lHandPos[0], lHandPos[1], lHandPos[2]);
  const lCuff = orientWeaponSegment(
    new THREE.Mesh(new THREE.CylinderGeometry(0.051, 0.047, 0.042, 8), mats.cuff),
    lCuffFrom[0], lCuffFrom[1], lCuffFrom[2], lCuffTo[0], lCuffTo[1], lCuffTo[2]
  );
  const lSleeve = orientWeaponSegment(
    new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.049, 0.26, 8), mats.sleeve),
    lSleeveFrom[0], lSleeveFrom[1], lSleeveFrom[2], lSleeveTo[0], lSleeveTo[1], lSleeveTo[2]
  );

  group.add(rHand, rCuff, rSleeve, lHand, lCuff, lSleeve);
}

function buildFpThompson(group, mats) {
  // M1A1 Thompson: tall squared blued receiver, finned barrel, Cutts compensator, horizontal forend, 30-rd vertical mag
  const rec = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.066, 0.28), mats.blued);
  rec.position.set(0, 0.004, -0.08);
  const lowerFrame = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.030, 0.22), mats.blued);
  lowerFrame.position.set(0, -0.040, -0.02);
  // Right-side cylindrical cocking knob & slot
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.012, 0.14), mats.darkSlot);
  slot.position.set(0.028, 0.012, -0.09);
  const boltGroup = new THREE.Group();
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.028, 8), mats.steelAccent);
  knob.rotation.z = Math.PI / 2;
  knob.position.set(0.038, 0.012, -0.06);
  boltGroup.add(knob);
  // Stepped Lyman L-sight with protective triangular wings (centered at y=0.048)
  const sightBase = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.034), mats.blued);
  sightBase.position.set(0, 0.038, 0.02);
  const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.026, 0.028), mats.blued);
  wingL.position.set(-0.016, 0.048, 0.02);
  const wingR = wingL.clone();
  wingR.position.x = 0.016;
  const peepBridge = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.006, 0.008), mats.blued);
  peepBridge.position.set(0, 0.042, 0.02);
  // Detached lower buttstock + angled walnut pistol grip
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.078, 0.27), mats.walnut);
  stock.position.set(0, -0.066, 0.18);
  stock.rotation.x = -0.22;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.095, 0.044), mats.walnutDark);
  grip.position.set(0, -0.088, 0.035);
  grip.rotation.x = 0.28;
  // Horizontal grooved walnut forend on steel mounting bar
  const foreBar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.014, 0.20), mats.blued);
  foreBar.position.set(0, -0.012, -0.31);
  const forend = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.042, 0.19), mats.walnut);
  forend.position.set(0, -0.028, -0.32);
  // Ribbed/finned short heavy barrel + slotted Cutts compensator
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.27, 10), mats.blued);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.018, -0.35);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.009, 10), mats.steelAccent);
    fin.rotation.x = Math.PI / 2;
    fin.position.set(0, 0.018, -0.25 - i * 0.028);
    group.add(fin);
  }
  const comp = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.017, 0.062, 10), mats.blued);
  comp.rotation.x = Math.PI / 2;
  comp.position.set(0, 0.018, -0.495);
  for (const cz of [-0.482, -0.502]) {
    const cut = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.008, 0.010), mats.darkSlot);
    cut.position.set(0, 0.032, cz);
    group.add(cut);
  }
  // Front blade sight aligned to y=0.048
  const frontBlade = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.028, 0.014), mats.blued);
  frontBlade.position.set(0, 0.040, -0.495);
  // 30-rd vertical steel stick mag with center reinforcing rib
  const magGroup = new THREE.Group();
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.22, 0.044), mats.blued);
  mag.position.set(0, -0.135, -0.185);
  const magRib = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.21, 0.010), mats.steelAccent);
  magRib.position.set(0, -0.135, -0.185);
  magGroup.add(mag, magRib);

  group.add(rec, lowerFrame, slot, boltGroup, sightBase, wingL, wingR, peepBridge, stock, grip, foreBar, forend, barrel, comp, frontBlade, magGroup);
  addFpArms(group, mats, {
    rHandPos: [0.022, -0.082, 0.055],
    rCuffFrom: [0.032, -0.090, 0.082],
    rCuffTo: [0.048, -0.106, 0.120],
    rSleeveFrom: [0.046, -0.104, 0.116],
    rSleeveTo: [0.140, -0.196, 0.320],
    lHandPos: [-0.018, -0.048, -0.27],
    lCuffFrom: [-0.034, -0.060, -0.242],
    lCuffTo: [-0.058, -0.078, -0.205],
    lSleeveFrom: [-0.054, -0.075, -0.210],
    lSleeveTo: [-0.192, -0.182, -0.020],
  });
  return { muzzleOffsetZ: -0.53, boltGroup, magGroup, ejectOffset: [0.032, 0.020, -0.08] };
}

function buildFpM1Garand(group, mats) {
  // M1 Garand: sleek full walnut stock, open-top receiver w/ brass en-bloc clip, right op-rod, under-barrel gas cylinder
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.082, 0.34), mats.walnut);
  stock.position.set(0, -0.048, 0.15);
  stock.rotation.x = -0.16;
  const foreStock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.048, 0.44), mats.walnut);
  foreStock.position.set(0, -0.016, -0.26);
  // Two-piece contoured upper walnut handguard
  const upperRear = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.17, 10), mats.walnutDark);
  upperRear.rotation.x = Math.PI / 2;
  upperRear.scale.set(1.0, 1.0, 0.72);
  upperRear.position.set(0, 0.018, -0.21);
  const upperFront = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.16, 10), mats.walnutDark);
  upperFront.rotation.x = Math.PI / 2;
  upperFront.scale.set(1.0, 1.0, 0.70);
  upperFront.position.set(0, 0.018, -0.39);
  const lowerBand = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.058, 0.020), mats.parker);
  lowerBand.position.set(0, 0.004, -0.305);
  const frontBand = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.052, 0.022), mats.parker);
  frontBand.position.set(0, 0.004, -0.48);

  // Open-top recessed receiver (side walls + dark breech well + visible brass en-bloc clip)
  const recBase = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.036, 0.24), mats.parker);
  recBase.position.set(0, -0.006, -0.07);
  const recWallL = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.030, 0.21), mats.parker);
  recWallL.position.set(-0.021, 0.020, -0.07);
  const recWallR = recWallL.clone();
  recWallR.position.x = 0.021;
  const breechWell = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.014, 0.14), mats.darkSlot);
  breechWell.position.set(0, 0.016, -0.08);
  const boltGroup = new THREE.Group();
  const boltCarrier = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.085, 8), mats.blued);
  boltCarrier.rotation.x = Math.PI / 2;
  boltCarrier.position.set(0, 0.021, -0.045);
  const clipBrass = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.068, 8), mats.brass);
  clipBrass.rotation.x = Math.PI / 2;
  clipBrass.position.set(0, 0.024, -0.105);
  // Signature right-side curved operating rod handle
  const opRodShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.22, 6), mats.parker);
  opRodShaft.rotation.x = Math.PI / 2;
  opRodShaft.position.set(0.029, 0.008, -0.22);
  const opRodHandle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.018), mats.steelAccent);
  opRodHandle.position.set(0.038, 0.012, -0.11);
  boltGroup.add(boltCarrier, opRodHandle);

  // Rear aperture peep sight with side ears & knurled windage/elevation drums (y=0.048)
  const peepEarL = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.032, 0.026), mats.parker);
  peepEarL.position.set(-0.016, 0.042, 0.028);
  const peepEarR = peepEarL.clone();
  peepEarR.position.x = 0.016;
  const peepRing = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0028, 6, 12), mats.blued);
  peepRing.position.set(0, 0.048, 0.028);
  const drumL = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.010, 10), mats.steelAccent);
  drumL.rotation.z = Math.PI / 2;
  drumL.position.set(-0.028, 0.030, 0.028);
  const drumR = drumL.clone();
  drumR.position.x = 0.028;

  // Exposed barrel, gas cylinder tube, bayonet lug & wide eared front sight (y=0.048)
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.56, 10), mats.parker);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.024, -0.45);
  const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.011, 0.25, 8), mats.parker);
  gasTube.rotation.x = Math.PI / 2;
  gasTube.position.set(0, 0.002, -0.58);
  const gasLock = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.036, 0.024), mats.parker);
  gasLock.position.set(0, 0.012, -0.69);
  const bayoLug = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.024), mats.blued);
  bayoLug.position.set(0, -0.012, -0.67);
  const fPost = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.024, 0.012), mats.blued);
  fPost.position.set(0, 0.040, -0.69);
  const fEarL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.028, 0.018), mats.parker);
  fEarL.position.set(-0.013, 0.042, -0.69);
  const fEarR = fEarL.clone();
  fEarR.position.x = 0.013;

  group.add(
    stock, foreStock, upperRear, upperFront, lowerBand, frontBand,
    recBase, recWallL, recWallR, breechWell, boltGroup, clipBrass, opRodShaft,
    peepEarL, peepEarR, peepRing, drumL, drumR,
    barrel, gasTube, gasLock, bayoLug, fPost, fEarL, fEarR
  );
  addFpArms(group, mats, {
    lHandPos: [-0.020, -0.038, -0.27],
    lCuffFrom: [-0.034, -0.052, -0.24],
    lCuffTo: [-0.058, -0.072, -0.205],
    lSleeveFrom: [-0.054, -0.068, -0.210],
    lSleeveTo: [-0.194, -0.180, -0.02],
  });
  return { muzzleOffsetZ: -0.74, boltGroup, magGroup: null, ejectOffset: [0.022, 0.040, -0.08] };
}

function buildFpM1903(group, mats) {
  // M1903A4 Springfield: slender walnut stock, long tapered barrel, turned-down bolt, long thin low Weaver scope
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.078, 0.34), mats.walnut);
  stock.position.set(0, -0.048, 0.15);
  stock.rotation.x = -0.17;
  const foreStock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, 0.42), mats.walnut);
  foreStock.position.set(0, -0.014, -0.26);
  const upperGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.021, 0.34, 10), mats.walnutDark);
  upperGuard.rotation.x = Math.PI / 2;
  upperGuard.scale.set(1.0, 1.0, 0.72);
  upperGuard.position.set(0, 0.018, -0.29);
  for (const bz of [-0.28, -0.45]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.048, 0.016), mats.steelAccent);
    band.position.set(0, 0.004, bz);
    group.add(band);
  }
  const rec = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.021, 0.24, 10), mats.blued);
  rec.rotation.x = Math.PI / 2;
  rec.position.set(0, 0.016, -0.07);
  // Swept-back turned-down bolt handle + rear safety shroud
  const boltGroup = new THREE.Group();
  const boltBody = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.16, 8), mats.steelAccent);
  boltBody.rotation.x = Math.PI / 2;
  boltBody.position.set(0, 0.018, -0.04);
  const safety = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.013, 0.026, 8), mats.blued);
  safety.rotation.x = Math.PI / 2;
  safety.position.set(0, 0.020, 0.050);
  const boltStem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.052, 6), mats.steelAccent);
  boltStem.rotation.z = Math.PI / 2.9;
  boltStem.position.set(0.032, 0.006, 0.018);
  const boltKnob = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), mats.steelAccent);
  boltKnob.position.set(0.052, -0.010, 0.024);
  boltGroup.add(boltBody, boltStem, boltKnob);

  // Long slender tapered barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.014, 0.66, 10), mats.blued);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.022, -0.50);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.024, 10), mats.blued);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.022, -0.83);

  // Long thin low-mounted Weaver 330 / M73B1 telescopic scope
  const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 12), mats.blued);
  scopeTube.rotation.x = Math.PI / 2;
  scopeTube.position.set(0, 0.060, -0.14);
  const eyeRing = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.0145, 0.036, 12), mats.blued);
  eyeRing.rotation.x = Math.PI / 2;
  eyeRing.position.set(0, 0.060, 0.025);
  const objRing = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.0145, 0.040, 12), mats.blued);
  objRing.rotation.x = Math.PI / 2;
  objRing.position.set(0, 0.060, -0.31);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.0145, 12), mats.lens);
  lens.position.set(0, 0.060, 0.044);
  const turretTop = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.018, 8), mats.steelAccent);
  turretTop.position.set(0, 0.078, -0.11);
  const turretSide = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.018, 8), mats.steelAccent);
  turretSide.rotation.z = Math.PI / 2;
  turretSide.position.set(0.018, 0.060, -0.11);
  for (const rz of [-0.04, -0.21]) {
    const ring = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.030, 0.016), mats.steelAccent);
    ring.position.set(0, 0.042, rz);
    group.add(ring);
  }

  group.add(stock, foreStock, upperGuard, rec, boltGroup, safety, barrel, muzzle, scopeTube, eyeRing, objRing, lens, turretTop, turretSide);
  addFpArms(group, mats, {
    lHandPos: [-0.020, -0.036, -0.26],
    lCuffFrom: [-0.034, -0.050, -0.23],
    lCuffTo: [-0.058, -0.070, -0.195],
    lSleeveFrom: [-0.054, -0.066, -0.200],
    lSleeveTo: [-0.192, -0.178, -0.01],
  });
  return { muzzleOffsetZ: -0.84, boltGroup, magGroup: null, ejectOffset: [0.030, 0.028, -0.07] };
}

function buildFpBar(group, mats) {
  // M1918A2 BAR: massive wide parkerized square receiver, iconic angled left carry handle, wide forend, 20-rd mag, flash hider & bipod
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.094, 0.34), mats.walnut);
  stock.position.set(0, -0.042, 0.16);
  stock.rotation.x = -0.12;
  const rec = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.078, 0.38), mats.parker);
  rec.position.set(0, 0.002, -0.10);
  // Left-side reciprocating charging handle & right ejection port
  const chargeSlot = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.014, 0.16), mats.darkSlot);
  chargeSlot.position.set(-0.033, 0.008, -0.08);
  const boltGroup = new THREE.Group();
  const chargeKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.026, 8), mats.steelAccent);
  chargeKnob.rotation.z = Math.PI / 2;
  chargeKnob.position.set(-0.044, 0.008, -0.04);
  boltGroup.add(chargeKnob);
  const ejectPort = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.026, 0.09), mats.darkSlot);
  ejectPort.position.set(0.033, 0.018, -0.12);
  // Iconic BAR carry handle angled to upper-left so ADS sightline (x=0, y=0.048) stays completely unobstructed
  const chPivot = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.024), mats.steelAccent);
  chPivot.position.set(-0.036, 0.030, -0.24);
  const chStem = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.068, 6), mats.steelAccent);
  chStem.position.set(-0.056, 0.058, -0.24);
  chStem.rotation.z = 0.58;
  const chGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.088, 8), mats.walnutDark);
  chGrip.rotation.x = Math.PI / 2;
  chGrip.position.set(-0.072, 0.082, -0.205);
  // Tall square-winged folding leaf rear peep sight (y=0.048)
  const rearL = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.036, 0.022), mats.parker);
  rearL.position.set(-0.018, 0.046, 0.04);
  const rearR = rearL.clone();
  rearR.position.x = 0.018;
  const rearBridge = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.006, 0.010), mats.blued);
  rearBridge.position.set(0, 0.042, 0.04);
  // Wide blocky checkered walnut forend with subtle side rails
  const forend = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.058, 0.30), mats.walnut);
  forend.position.set(0, -0.022, -0.34);
  // Heavy barrel, thick gas regulator tube, conical flash hider & folded bipod legs
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.56, 10), mats.parker);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.022, -0.54);
  const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.013, 0.42, 8), mats.parker);
  gasTube.rotation.x = Math.PI / 2;
  gasTube.position.set(0, -0.004, -0.47);
  const hider = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.014, 0.080, 10), mats.steelAccent);
  hider.rotation.x = Math.PI / 2;
  hider.position.set(0, 0.022, -0.83);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.34, 6), mats.steelAccent);
    leg.rotation.x = Math.PI / 2;
    leg.position.set(sx * 0.026, -0.018, -0.56);
    group.add(leg);
  }
  const fPost = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.028, 0.014), mats.blued);
  fPost.position.set(0, 0.042, -0.77);
  const fEarL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.030, 0.018), mats.parker);
  fEarL.position.set(-0.014, 0.044, -0.77);
  const fEarR = fEarL.clone();
  fEarR.position.x = 0.014;
  // 20-rd straight steel box magazine underneath
  const magGroup = new THREE.Group();
  const barMag = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.185, 0.060), mats.blued);
  barMag.position.set(0, -0.115, -0.185);
  magGroup.add(barMag);

  group.add(
    stock, rec, chargeSlot, boltGroup, ejectPort, chPivot, chStem, chGrip,
    rearL, rearR, rearBridge, forend, barrel, gasTube, hider, fPost, fEarL, fEarR, magGroup
  );
  addFpArms(group, mats, {
    lHandPos: [-0.030, -0.056, -0.29],
    lCuffFrom: [-0.048, -0.070, -0.26],
    lCuffTo: [-0.072, -0.088, -0.22],
    lSleeveFrom: [-0.068, -0.084, -0.225],
    lSleeveTo: [-0.212, -0.188, -0.03],
  });
  return { muzzleOffsetZ: -0.87, boltGroup, magGroup, ejectOffset: [0.038, 0.022, -0.11] };
}

function buildFpMp40(group, mats) {
  // MP 40: ZERO wood! Cylindrical stamped-steel upper tube, left cocking knob, Bakelite lower & grip,
  // folded under-stock struts, under-barrel resting hook, hooded circular front sight, 32-rd stick mag
  const upperTube = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.34, 14), mats.blued);
  upperTube.rotation.x = Math.PI / 2;
  upperTube.position.set(0, 0.012, -0.10);
  // Subtle longitudinal stamping ribs along the steel tube
  for (const sx of [-1, 1]) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.006, 0.24), mats.steelAccent);
    rib.position.set(sx * 0.023, 0.010, -0.12);
    group.add(rib);
  }
  // Left-side hooked cocking handle in receiver slot
  const cockSlot = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.010, 0.14), mats.darkSlot);
  cockSlot.position.set(-0.024, 0.016, -0.09);
  const boltGroup = new THREE.Group();
  const cockKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.030, 8), mats.steelAccent);
  cockKnob.rotation.z = Math.PI / 2;
  cockKnob.position.set(-0.036, 0.018, -0.045);
  boltGroup.add(cockKnob);
  // Deep reddish-brown mottled Bakelite lower receiver & ribbed pistol grip
  const lower = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.038, 0.27), mats.bakelite);
  lower.position.set(0, -0.022, -0.09);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.10, 0.044), mats.bakelite);
  grip.position.set(0, -0.078, 0.025);
  grip.rotation.x = 0.24;
  // Underfolding steel twin-strut stock bars tucked neatly beneath receiver
  for (const sx of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.010, 0.26), mats.steelAccent);
    strut.position.set(sx * 0.018, -0.044, -0.06);
    group.add(strut);
  }
  const endCap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.024, 12), mats.steelAccent);
  endCap.rotation.x = Math.PI / 2;
  endCap.position.set(0, 0.012, 0.072);
  // Flip-up rear L-notch sight (centered at y=0.048)
  const rearL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.020, 0.014), mats.blued);
  rearL.position.set(-0.011, 0.044, 0.045);
  const rearR = rearL.clone();
  rearR.position.x = 0.011;
  const rearBase = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.018), mats.blued);
  rearBase.position.set(0, 0.036, 0.045);
  // Slender exposed barrel + Bakelite resting hook underneath + iconic German circular hooded front sight
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.29, 10), mats.blued);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.016, -0.40);
  const restBar = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.020, 0.19), mats.bakelite);
  restBar.position.set(0, -0.002, -0.40);
  const restHook = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.028, 0.016), mats.bakelite);
  restHook.position.set(0, -0.016, -0.49);
  const muzzleNut = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.022, 10), mats.steelAccent);
  muzzleNut.rotation.x = Math.PI / 2;
  muzzleNut.position.set(0, 0.016, -0.545);
  addHoodedFrontSight(group, -0.52, mats.blued);
  // Ribbed magazine housing + long slender 32-round stick mag tilted slightly forward
  const magWell = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.068, 0.056), mats.blued);
  magWell.position.set(0, -0.032, -0.235);
  const magGroup = new THREE.Group();
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.25, 0.036), mats.blued);
  mag.position.set(0, -0.15, -0.242);
  mag.rotation.x = 0.06;
  magGroup.add(mag);

  group.add(upperTube, cockSlot, boltGroup, lower, grip, endCap, rearL, rearR, rearBase, barrel, restBar, restHook, muzzleNut, magWell, magGroup);
  addFpArms(group, mats, {
    rHandPos: [0.022, -0.072, 0.055],
    rCuffFrom: [0.032, -0.080, 0.082],
    rCuffTo: [0.048, -0.096, 0.120],
    rSleeveFrom: [0.046, -0.094, 0.116],
    rSleeveTo: [0.140, -0.190, 0.320],
    lHandPos: [-0.018, -0.052, -0.22],
    lCuffFrom: [-0.034, -0.064, -0.192],
    lCuffTo: [-0.058, -0.082, -0.155],
    lSleeveFrom: [-0.054, -0.078, -0.160],
    lSleeveTo: [-0.190, -0.184, 0.025],
  });
  return { muzzleOffsetZ: -0.56, boltGroup, magGroup, ejectOffset: [0.030, 0.020, -0.11] };
}

function buildFpG43(group, mats) {
  // Gewehr 43: lighter German laminated beech stock, squared stamped receiver dust cover,
  // LEFT-side charging handle, stepped tangent rear sight, 10-rd mag, hooded globe front sight
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.082, 0.33), mats.laminate);
  stock.position.set(0, -0.048, 0.15);
  stock.rotation.x = -0.16;
  const foreStock = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.048, 0.38), mats.laminate);
  foreStock.position.set(0, -0.016, -0.24);
  const upperGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.24, 10), mats.laminate);
  upperGuard.rotation.x = Math.PI / 2;
  upperGuard.scale.set(1.0, 1.0, 0.72);
  upperGuard.position.set(0, 0.018, -0.26);
  // Squared stamped-steel receiver dust cover (distinct from M1 Garand's open breech!)
  const rec = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.052, 0.26), mats.blued);
  rec.position.set(0, 0.008, -0.07);
  const dustCover = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.018, 0.20), mats.steelAccent);
  dustCover.position.set(0, 0.030, -0.055);
  // Signature LEFT-side charging handle (opposite side from M1 Garand!)
  const boltGroup = new THREE.Group();
  const chargeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.032, 8), mats.steelAccent);
  chargeHandle.rotation.z = Math.PI / 2;
  chargeHandle.position.set(-0.036, 0.018, -0.11);
  const chargeKnob = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), mats.steelAccent);
  chargeKnob.position.set(-0.050, 0.018, -0.11);
  boltGroup.add(chargeHandle, chargeKnob);
  // Mid-mounted stepped tangent rear sight ramp (y=0.048)
  const sightRamp = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.018, 0.075), mats.blued);
  sightRamp.position.set(0, 0.036, -0.21);
  const notchL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.014, 0.012), mats.blued);
  notchL.position.set(-0.009, 0.047, -0.20);
  const notchR = notchL.clone();
  notchR.position.x = 0.009;
  // Band + exposed front gas-piston cylinder cover + barrel + hooded globe front sight
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.056, 0.024), mats.blued);
  band.position.set(0, 0.002, -0.40);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.56, 10), mats.blued);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.022, -0.46);
  const gasCover = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.16, 8), mats.steelAccent);
  gasCover.rotation.x = Math.PI / 2;
  gasCover.position.set(0, 0.036, -0.48);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.028, 10), mats.blued);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.022, -0.73);
  addHoodedFrontSight(group, -0.70, mats.blued);
  // 10-rd detachable steel box magazine protruding clearly below receiver
  const magGroup = new THREE.Group();
  const g43Mag = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.098, 0.072), mats.blued);
  g43Mag.position.set(0, -0.064, -0.105);
  magGroup.add(g43Mag);

  group.add(stock, foreStock, upperGuard, rec, dustCover, boltGroup, sightRamp, notchL, notchR, band, barrel, gasCover, muzzle, magGroup);
  addFpArms(group, mats, {
    lHandPos: [-0.020, -0.040, -0.25],
    lCuffFrom: [-0.034, -0.054, -0.22],
    lCuffTo: [-0.058, -0.074, -0.185],
    lSleeveFrom: [-0.054, -0.070, -0.190],
    lSleeveTo: [-0.194, -0.180, -0.01],
  });
  return { muzzleOffsetZ: -0.74, boltGroup, magGroup, ejectOffset: [0.026, 0.032, -0.09] };
}

function buildFpKar98k(group, mats) {
  // Kar98k ZF39: lighter German laminated beech stock w/ takedown disk, H-band & cleaning rod,
  // turned-down Mauser bolt, shorter chunkier HIGH-mounted ZF39 scope, hooded front sight
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.080, 0.34), mats.laminate);
  stock.position.set(0, -0.048, 0.15);
  stock.rotation.x = -0.16;
  const disk = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.048, 10), mats.steelAccent);
  disk.rotation.z = Math.PI / 2;
  disk.position.set(0, -0.052, 0.16);
  const foreStock = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.046, 0.42), mats.laminate);
  foreStock.position.set(0, -0.015, -0.25);
  const upperGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.30, 10), mats.laminate);
  upperGuard.rotation.x = Math.PI / 2;
  upperGuard.scale.set(1.0, 1.0, 0.72);
  upperGuard.position.set(0, 0.018, -0.28);
  // Front H-band + bayonet lug + thin steel cleaning rod tucked beneath barrel
  const hBand = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.052, 0.026), mats.blued);
  hBand.position.set(0, 0.002, -0.45);
  const cleanRod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.28, 6), mats.steelAccent);
  cleanRod.rotation.x = Math.PI / 2;
  cleanRod.position.set(0, -0.008, -0.58);
  const rec = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.048, 0.22), mats.blued);
  rec.position.set(0, 0.014, -0.07);
  // Classic turned-down Mauser bolt handle on right side
  const boltGroup = new THREE.Group();
  const boltStem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.054, 6), mats.steelAccent);
  boltStem.rotation.z = Math.PI / 2.6;
  boltStem.position.set(0.032, 0.008, 0.012);
  const boltKnob = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), mats.steelAccent);
  boltKnob.position.set(0.055, -0.012, 0.012);
  boltGroup.add(boltStem, boltKnob);
  // Barrel + hooded front sight
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.014, 0.62, 10), mats.blued);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.022, -0.48);
  addHoodedFrontSight(group, -0.76, mats.blued);
  // Shorter, chunkier German ZF39 scope mounted HIGHER on twin claw/turret mounts
  const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.27, 12), mats.blued);
  scopeTube.rotation.x = Math.PI / 2;
  scopeTube.position.set(0, 0.076, -0.12);
  const scopeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.019, 0.065, 12), mats.blued);
  scopeBell.rotation.x = Math.PI / 2;
  scopeBell.position.set(0, 0.076, -0.265);
  const eyeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.019, 0.038, 12), mats.blued);
  eyeBell.rotation.x = Math.PI / 2;
  eyeBell.position.set(0, 0.076, 0.018);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.019, 12), mats.lens);
  lens.position.set(0, 0.076, 0.038);
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.022, 8), mats.steelAccent);
  turret.position.set(0, 0.098, -0.11);
  for (const rz of [-0.04, -0.18]) {
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.044, 0.018), mats.steelAccent);
    mount.position.set(0, 0.050, rz);
    group.add(mount);
  }

  group.add(stock, disk, foreStock, upperGuard, hBand, cleanRod, rec, boltGroup, barrel, scopeTube, scopeBell, eyeBell, lens, turret);
  addFpArms(group, mats, {
    lHandPos: [-0.020, -0.038, -0.26],
    lCuffFrom: [-0.034, -0.052, -0.23],
    lCuffTo: [-0.058, -0.072, -0.195],
    lSleeveFrom: [-0.054, -0.068, -0.200],
    lSleeveTo: [-0.192, -0.178, -0.01],
  });
  return { muzzleOffsetZ: -0.80, boltGroup, magGroup: null, ejectOffset: [0.030, 0.028, -0.07] };
}

function buildFpMg34(group, mats) {
  // MG 34: perforated cylindrical cooling jacket (jacketMap), flared conical recoil booster,
  // top feed tray, left 50-rd Gurttrommel drum + brass linked 7.92mm belt, AA spider sight, Bakelite grip, folded bipod
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.088, 0.30), mats.walnutDark);
  stock.position.set(0, -0.044, 0.16);
  stock.rotation.x = -0.16;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.10, 0.046), mats.bakelite);
  grip.position.set(0, -0.078, 0.025);
  grip.rotation.x = 0.24;
  const rec = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.066, 0.32), mats.blued);
  rec.position.set(0, 0.008, -0.10);
  // Top feed tray cover + right-side charging handle (boltGroup)
  const feedTray = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.016, 0.16), mats.parker);
  feedTray.position.set(0, 0.044, -0.11);
  const boltGroup = new THREE.Group();
  const mgCharge = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.030, 8), mats.steelAccent);
  mgCharge.rotation.z = Math.PI / 2;
  mgCharge.position.set(0.038, 0.012, -0.05);
  boltGroup.add(mgCharge);
  // Tall flip-up rear sight + anti-aircraft spider/ring sight aligned to y=0.048
  const rearL = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.024, 0.016), mats.blued);
  rearL.position.set(-0.012, 0.052, -0.01);
  const rearR = rearL.clone();
  rearR.position.x = 0.012;
  // Perforated cylindrical steel cooling jacket + barrel-change locking rings
  const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.026, 0.46, 14), mats.jacket);
  shroud.rotation.x = Math.PI / 2;
  shroud.position.set(0, 0.020, -0.47);
  for (const rz of [-0.30, -0.46, -0.62]) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.020, 12), mats.steelAccent);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.020, rz);
    group.add(ring);
  }
  // Iconic flared conical recoil booster (Mündungsfeuerdämpfer)
  const booster = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.015, 0.078, 12), mats.steelAccent);
  booster.rotation.x = Math.PI / 2;
  booster.position.set(0, 0.020, -0.78);
  const muzzleTip = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.055, 10), mats.blued);
  muzzleTip.rotation.x = Math.PI / 2;
  muzzleTip.position.set(0, 0.020, -0.725);
  // Anti-aircraft spider ring sight at front shroud
  const aaRing = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0024, 6, 16), mats.blued);
  aaRing.position.set(0, 0.054, -0.58);
  const aaPost = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.028, 0.010), mats.blued);
  aaPost.position.set(0, 0.046, -0.58);
  // Left-mounted 50-rd Gurttrommel basket drum + visible linked brass 7.92mm cartridges
  const magGroup = new THREE.Group();
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.046, 14), mats.parker);
  drum.rotation.x = Math.PI / 2;
  drum.position.set(-0.056, 0.010, -0.11);
  const drumHub = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.052, 10), mats.steelAccent);
  drumHub.rotation.x = Math.PI / 2;
  drumHub.position.set(-0.056, 0.010, -0.11);
  magGroup.add(drum, drumHub);
  for (let i = 0; i < 3; i++) {
    const round = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.005, 0.040, 6), mats.brass);
    round.rotation.x = Math.PI / 2;
    round.position.set(-0.036, 0.030 + i * 0.004, -0.11 + (i - 1) * 0.014);
    magGroup.add(round);
  }
  // Folded twin bipod legs hugging the cooling shroud
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.36, 6), mats.steelAccent);
    leg.rotation.x = Math.PI / 2;
    leg.position.set(sx * 0.026, -0.016, -0.49);
    group.add(leg);
  }

  group.add(stock, grip, rec, feedTray, boltGroup, rearL, rearR, shroud, booster, muzzleTip, aaRing, aaPost, magGroup);
  addFpArms(group, mats, {
    rHandPos: [0.022, -0.072, 0.055],
    rCuffFrom: [0.032, -0.080, 0.082],
    rCuffTo: [0.048, -0.096, 0.120],
    rSleeveFrom: [0.046, -0.094, 0.116],
    rSleeveTo: [0.140, -0.190, 0.320],
    lHandPos: [-0.026, -0.052, -0.28],
    lCuffFrom: [-0.044, -0.066, -0.25],
    lCuffTo: [-0.068, -0.084, -0.21],
    lSleeveFrom: [-0.064, -0.080, -0.215],
    lSleeveTo: [-0.206, -0.186, -0.025],
  });
  return { muzzleOffsetZ: -0.82, boltGroup, magGroup, ejectOffset: [0.036, 0.020, -0.11] };
}

export function createFirstPersonWeapon(team, classId) {
  classId = normalizeArmyClass(classId);
  const wp = getArmyWeaponSpec(team, classId);
  const group = new THREE.Group();
  const fac = getArmyFaction(team);
  const fpTex = getFirstPersonTextures();
  const cloth = getSoldierMicroTextures();

  const mats = {
    walnut: new THREE.MeshStandardMaterial({
      color: team === 'blue' ? 0x7b4f2b : 0x674226,
      map: fpTex.woodMap,
      roughness: 0.62,
      metalness: 0.06,
    }),
    walnutDark: new THREE.MeshStandardMaterial({
      color: 0x54341b,
      map: fpTex.woodMap,
      roughness: 0.68,
      metalness: 0.06,
    }),
    laminate: new THREE.MeshStandardMaterial({
      color: 0xb08a58,
      map: fpTex.laminateMap,
      roughness: 0.60,
      metalness: 0.05,
    }),
    bakelite: new THREE.MeshStandardMaterial({
      color: 0x5e2c20,
      map: fpTex.bakeliteMap,
      roughness: 0.38,
      metalness: 0.08,
    }),
    blued: new THREE.MeshStandardMaterial({
      color: 0x262b31,
      map: fpTex.metalMap,
      roughness: 0.32,
      metalness: 0.80,
    }),
    parker: new THREE.MeshStandardMaterial({
      color: 0x454c4d,
      map: fpTex.metalMap,
      roughness: 0.44,
      metalness: 0.68,
    }),
    steelAccent: new THREE.MeshStandardMaterial({
      color: 0x828990,
      map: fpTex.metalMap,
      roughness: 0.30,
      metalness: 0.86,
    }),
    jacket: new THREE.MeshStandardMaterial({
      color: 0x3b4147,
      map: fpTex.jacketMap,
      roughness: 0.38,
      metalness: 0.78,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xc9a24b,
      roughness: 0.28,
      metalness: 0.88,
    }),
    lens: new THREE.MeshStandardMaterial({
      color: 0x162b3d,
      roughness: 0.08,
      metalness: 0.92,
    }),
    darkSlot: new THREE.MeshStandardMaterial({
      color: 0x0d1013,
      roughness: 0.90,
      metalness: 0.15,
    }),
    hand: new THREE.MeshStandardMaterial({ color: 0xdcb08e, roughness: 0.84 }),
    sleeve: new THREE.MeshStandardMaterial({
      color: fac.uniformHex,
      map: cloth.clothMap,
      bumpMap: cloth.clothBump,
      bumpScale: 0.012,
      roughness: 0.88,
    }),
    cuff: new THREE.MeshStandardMaterial({
      color: fac.gearHex,
      map: cloth.clothMap,
      roughness: 0.86,
    }),
  };

  let built;
  if (wp.id === 'thompson') built = buildFpThompson(group, mats);
  else if (wp.id === 'm1_garand') built = buildFpM1Garand(group, mats);
  else if (wp.id === 'm1903') built = buildFpM1903(group, mats);
  else if (wp.id === 'bar') built = buildFpBar(group, mats);
  else if (wp.id === 'mp40') built = buildFpMp40(group, mats);
  else if (wp.id === 'g43') built = buildFpG43(group, mats);
  else if (wp.id === 'kar98k') built = buildFpKar98k(group, mats);
  else built = buildFpMg34(group, mats);

  return {
    group,
    muzzleOffsetZ: built.muzzleOffsetZ,
    weaponId: wp.id,
    classId,
    team,
    boltGroup: built.boltGroup,
    magGroup: built.magGroup,
    ejectOffset: built.ejectOffset,
  };
}
