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

// DOM-guarded procedural walnut wood-grain & brushed gunmetal textures for first-person weapons.
function getFirstPersonTextures() {
  if (cachedFpTex) return cachedFpTex;
  if (typeof document === 'undefined') {
    cachedFpTex = { woodMap: null, metalMap: null };
    return cachedFpTex;
  }
  const size = 128;
  // Walnut stock wood grain
  const cw = document.createElement('canvas');
  cw.width = size;
  cw.height = size;
  const wctx = cw.getContext('2d');
  wctx.fillStyle = '#d6c6b2';
  wctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const wave = Math.sin(y * 0.28) * 14 + Math.sin(y * 0.09) * 8;
    const shade = Math.max(0, Math.min(255, Math.round(188 + wave)));
    wctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.82)}, ${Math.round(shade * 0.64)})`;
    wctx.fillRect(0, y, size, 1);
  }
  wctx.strokeStyle = 'rgba(72,42,18,0.28)';
  for (let i = 0; i < 18; i++) {
    wctx.beginPath();
    const y0 = (i / 18) * size;
    wctx.moveTo(0, y0);
    wctx.bezierCurveTo(size * 0.33, y0 + ((i % 2 ? 1 : -1) * 5), size * 0.66, y0 - ((i % 2 ? 1 : -1) * 4), size, y0 + 2);
    wctx.stroke();
  }
  const woodMap = new THREE.CanvasTexture(cw);
  woodMap.wrapS = THREE.RepeatWrapping;
  woodMap.wrapT = THREE.RepeatWrapping;
  woodMap.colorSpace = THREE.SRGBColorSpace;

  // Brushed blued gunmetal micro-wear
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
  for (let i = 0; i < 180; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const w = 12 + rnd() * 28;
    mctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(60,66,72,0.18)';
    mctx.fillRect(x, y, w, 1.5);
  }
  const metalMap = new THREE.CanvasTexture(cm);
  metalMap.wrapS = THREE.RepeatWrapping;
  metalMap.wrapT = THREE.RepeatWrapping;
  metalMap.colorSpace = THREE.SRGBColorSpace;

  cachedFpTex = { woodMap, metalMap };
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

export function createFirstPersonWeapon(team, classId) {
  classId = normalizeArmyClass(classId);
  const wp = getArmyWeaponSpec(team, classId);
  const group = new THREE.Group();
  const fac = getArmyFaction(team);
  const fpTex = getFirstPersonTextures();
  const cloth = getSoldierMicroTextures();

  const woodMat = new THREE.MeshStandardMaterial({
    color: team === 'blue' ? 0x764c2b : 0x654328,
    map: fpTex.woodMap,
    roughness: 0.64,
    metalness: 0.06,
  });
  const woodDarkMat = new THREE.MeshStandardMaterial({
    color: team === 'blue' ? 0x56361d : 0x482f1b,
    map: fpTex.woodMap,
    roughness: 0.70,
    metalness: 0.06,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x2c3136,
    map: fpTex.metalMap,
    roughness: 0.34,
    metalness: 0.78,
  });
  const steelAccent = new THREE.MeshStandardMaterial({
    color: 0x7e858b,
    map: fpTex.metalMap,
    roughness: 0.32,
    metalness: 0.85,
  });
  const handMat = new THREE.MeshStandardMaterial({ color: 0xdcb08e, roughness: 0.84 });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: fac.uniformHex,
    map: cloth.clothMap,
    bumpMap: cloth.clothBump,
    bumpScale: 0.012,
    roughness: 0.88,
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: fac.gearHex,
    map: cloth.clothMap,
    roughness: 0.86,
  });

  const bLen = wp.barrelLen || 0.84;
  // Receiver / upper body
  const rec = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.072, 0.34), metalMat);
  rec.position.set(0, 0.002, -0.09);
  const boltSide = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.045, 8), steelAccent);
  boltSide.rotation.z = Math.PI / 2;
  boltSide.position.set(0.036, 0.020, -0.03);
  const boltKnob = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), steelAccent);
  boltKnob.position.set(0.058, 0.020, -0.03);
  group.add(rec, boltSide, boltKnob);

  // Barrel & muzzle crown
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, bLen * 0.74, 10), metalMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.022, -0.22 - bLen * 0.30);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.032, 10), metalMat);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.022, -0.21 - bLen * 0.66);
  group.add(barrel, muzzle);

  // Front sight blade & protective ears (aligned cleanly to ADS center x=0, y=0.048)
  const frontZ = -0.20 - bLen * 0.62;
  const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.036, 0.012), metalMat);
  frontPost.position.set(0, 0.048, frontZ);
  const earL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.032, 0.018), metalMat);
  earL.position.set(-0.013, 0.046, frontZ);
  const earR = earL.clone();
  earR.position.x = 0.013;
  const rearSightL = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.024, 0.022), metalMat);
  rearSightL.position.set(-0.018, 0.044, -0.02);
  const rearSightR = rearSightL.clone();
  rearSightR.position.x = 0.018;
  group.add(frontPost, earL, earR, rearSightL, rearSightR);

  // Weapon-specific furniture & silhouettes
  if (!(classId === 'officer' && team === 'red') && !(classId === 'gunner' && team === 'red')) {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.084, 0.34), woodMat);
    stock.position.set(0, -0.046, 0.14);
    stock.rotation.x = -0.18;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.056, 0.36), woodMat);
    guard.position.set(0, -0.012, -0.24);
    group.add(stock, guard);
    if (classId !== 'gunner') {
      const upperHandguard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.026, 0.28, 10),
        woodDarkMat
      );
      upperHandguard.rotation.x = Math.PI / 2;
      upperHandguard.scale.set(1.0, 1.0, 0.72);
      upperHandguard.position.set(0, 0.014, -0.28);
      group.add(upperHandguard);
    }
    const bandF = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.066, 0.022), steelAccent);
    bandF.position.set(0, 0.0, -0.40);
    const bandR = bandF.clone();
    bandR.position.z = -0.22;
    group.add(bandF, bandR);
  } else if (classId === 'officer' && team === 'red') {
    // MP 40 Bakelite lower, resting bar & ribbed barrel sleeve
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.042, 0.28), woodDarkMat);
    lower.position.set(0, -0.036, -0.14);
    const restBar = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.018, 0.22), metalMat);
    restBar.position.set(0, 0.004, -0.42);
    const magWell = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.058, 0.052), metalMat);
    magWell.position.set(0, -0.032, -0.24);
    group.add(lower, restBar, magWell);
  } else {
    // MG 34 wooden buttstock, perforated cylindrical barrel cooling jacket, Gurttrommel drum & folded bipod
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.088, 0.30), woodMat);
    stock.position.set(0, -0.044, 0.16);
    stock.rotation.x = -0.16;
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.025, 0.44, 10), metalMat);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(0, 0.020, -0.44);
    for (const rz of [-0.30, -0.44, -0.58]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.018, 10), steelAccent);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 0.020, rz);
      group.add(ring);
    }
    const booster = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.015, 0.068, 10), steelAccent);
    booster.rotation.x = Math.PI / 2;
    booster.position.set(0, 0.020, -0.78);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.044, 12), metalMat);
    drum.rotation.x = Math.PI / 2;
    drum.position.set(-0.052, 0.008, -0.10);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.34, 6), steelAccent);
      leg.rotation.x = Math.PI / 2;
      leg.position.set(sx * 0.022, -0.016, -0.48);
      group.add(leg);
    }
    group.add(stock, shroud, booster, drum);
  }

  // Class-specific signature details
  if (classId === 'rifleman' && team === 'blue') {
    const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.011, 0.30, 8), metalMat);
    gasTube.rotation.x = Math.PI / 2;
    gasTube.position.set(0, 0.002, -0.52);
    group.add(gasTube);
  } else if (classId === 'rifleman' && team === 'red') {
    const g43Mag = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.09, 0.072), metalMat);
    g43Mag.position.set(0, -0.058, -0.10);
    group.add(g43Mag);
  } else if (classId === 'officer') {
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.22, 0.044), metalMat);
    mag.position.set(0, -0.13, -0.23);
    group.add(mag);
  } else if (classId === 'gunner' && team === 'blue') {
    // M1918A2 BAR heavy gas tube, 20-rd straight box mag, flash hider & folded bipod along Z
    const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.42, 8), metalMat);
    gasTube.rotation.x = Math.PI / 2;
    gasTube.position.set(0, -0.004, -0.46);
    const barMag = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.175, 0.058), metalMat);
    barMag.position.set(0, -0.105, -0.18);
    const hider = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.014, 0.075, 8), steelAccent);
    hider.rotation.x = Math.PI / 2;
    hider.position.set(0, 0.022, -0.82);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.34, 6), steelAccent);
      leg.rotation.x = Math.PI / 2;
      leg.position.set(sx * 0.024, -0.018, -0.52);
      group.add(leg);
    }
    group.add(gasTube, barMag, hider);
  } else if (wp.scope) {
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.30, 12), metalMat);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.068, -0.14);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.020, 0.06, 12), metalMat);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(0, 0.068, -0.29);
    const ringF = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.038, 0.018), steelAccent);
    ringF.position.set(0, 0.046, -0.20);
    const ringR = ringF.clone();
    ringR.position.z = -0.08;
    group.add(scopeTube, bell, ringF, ringR);
  }

  // Rounded sleeves, cuffs & sculpted hands gripping stock and forend
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), handMat);
  rHand.scale.set(0.92, 0.95, 1.15);
  rHand.position.set(0.024, -0.062, 0.065);
  const rCuff = orientWeaponSegment(
    new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.042, 8), cuffMat),
    0.032, -0.070, 0.088, 0.048, -0.088, 0.124
  );
  const rSleeve = orientWeaponSegment(
    new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.050, 0.25, 8), sleeveMat),
    0.046, -0.086, 0.120, 0.140, -0.186, 0.330
  );

  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), handMat);
  lHand.scale.set(0.95, 0.85, 1.2);
  lHand.position.set(-0.022, -0.044, -0.23);
  const lCuff = orientWeaponSegment(
    new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.042, 8), cuffMat),
    -0.036, -0.056, -0.205, -0.060, -0.074, -0.172
  );
  const lSleeve = orientWeaponSegment(
    new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.050, 0.26, 8), sleeveMat),
    -0.056, -0.071, -0.178, -0.196, -0.182, 0.012
  );

  group.add(rHand, rCuff, rSleeve, lHand, lCuff, lSleeve);

  return { group, muzzleOffsetZ: -0.25 - bLen * 0.65, weaponId: wp.id, classId, team };
}
