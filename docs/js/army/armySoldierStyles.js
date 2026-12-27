// Styled low-poly WW2 soldier builder for BATTLE STATION : ARMY
// Supports Pattern A (5.8-head diorama miniature) vs Pattern B (4.4-head toy soldier),
// plus painted miniature and classic "Green Army Men" molded plastic finishes.
import * as THREE from 'three';
import { getArmyFaction, getArmyWeaponSpec, normalizeArmyClass } from '../../games/army/armyClasses.js';

export const SOLDIER_STYLE_SPECS = Object.freeze({
  diorama: Object.freeze({
    id: 'diorama',
    label: 'A: 模型ジオラマ (5.8頭身)',
    shortLabel: 'A: 5.8頭身',
    subtitle: 'タミヤ1/35風・無表情ミニチュア',
    thighLen: 0.41,
    shinLen: 0.39,
    bootH: 0.09,
    hipSpread: 0.108,
    legR: 0.082,
    waistY: 0.90,
    torsoH: 0.50,
    chestW: 0.215,
    chestD: 0.135,
    waistW: 0.17,
    waistD: 0.118,
    shoulderX: 0.228,
    headScale: 1.0,
    armScale: 1.0,
    weaponScale: 1.0,
    packScale: 1.0,
    baseRadius: 0.31,
  }),
  toy: Object.freeze({
    id: 'toy',
    label: 'B: トイ・ソルジャー (4.4頭身)',
    shortLabel: 'B: 4.4頭身',
    subtitle: 'がっしり玩具兵・遠距離も高視認性',
    thighLen: 0.32,
    shinLen: 0.31,
    bootH: 0.105,
    hipSpread: 0.128,
    legR: 0.098,
    waistY: 0.74,
    torsoH: 0.45,
    chestW: 0.258,
    chestD: 0.162,
    waistW: 0.205,
    waistD: 0.140,
    shoulderX: 0.275,
    headScale: 1.33,
    armScale: 1.15,
    weaponScale: 1.16,
    packScale: 1.12,
    baseRadius: 0.35,
  }),
});

export const SOLDIER_FINISH_SPECS = Object.freeze({
  painted: Object.freeze({
    id: 'painted',
    label: '塗装ジオラマ',
    shortLabel: '塗装',
  }),
  plastic_tan: Object.freeze({
    id: 'plastic_tan',
    label: 'アーミーメン（緑 vs 茶）',
    shortLabel: '緑 vs 茶',
  }),
  plastic_grey: Object.freeze({
    id: 'plastic_grey',
    label: 'アーミーメン（緑 vs 灰）',
    shortLabel: '緑 vs 灰',
  }),
  hybrid: Object.freeze({
    id: 'hybrid',
    label: 'ハイブリッド（プラ質感＋装備強調）',
    shortLabel: 'ハイブリッド',
  }),
});

const materialCache = new Map();
let cachedMicroTex = null;

// DOM-guarded procedural herringbone wool/canvas micro-texture & bump map (safe in Node).
export function getSoldierMicroTextures() {
  if (cachedMicroTex) return cachedMicroTex;
  if (typeof document === 'undefined') {
    cachedMicroTex = { clothMap: null, clothBump: null };
    return cachedMicroTex;
  }
  const size = 128;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctx = cMap.getContext('2d');
  ctx.fillStyle = '#efefef';
  ctx.fillRect(0, 0, size, size);

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const bctx = cBump.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Subtle diagonal herringbone twill weave
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const band = ((x >> 3) % 2) === 0 ? (x + y) : (x - y + size);
      const ridge = (band & 3) < 2;
      ctx.fillStyle = ridge ? 'rgba(255,255,255,0.22)' : 'rgba(130,126,118,0.16)';
      ctx.fillRect(x, y, 2, 2);
      bctx.fillStyle = ridge ? 'rgba(215,215,215,0.45)' : 'rgba(72,72,72,0.45)';
      bctx.fillRect(x, y, 2, 2);
    }
  }
  // Light weathered wool / dust speckles
  let s = 19440812;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 420; i++) {
    const px = rnd() * size;
    const py = rnd() * size;
    const sz = 1 + rnd() * 3.2;
    const dark = i % 3 !== 0;
    ctx.fillStyle = dark ? 'rgba(105,98,86,0.10)' : 'rgba(250,246,236,0.12)';
    ctx.fillRect(px, py, sz, sz);
    bctx.fillStyle = dark ? 'rgba(85,85,85,0.22)' : 'rgba(190,190,190,0.20)';
    bctx.fillRect(px, py, sz, sz);
  }

  const clothMap = new THREE.CanvasTexture(cMap);
  clothMap.wrapS = THREE.RepeatWrapping;
  clothMap.wrapT = THREE.RepeatWrapping;
  clothMap.repeat.set(3, 3);
  clothMap.colorSpace = THREE.SRGBColorSpace;

  const clothBump = new THREE.CanvasTexture(cBump);
  clothBump.wrapS = THREE.RepeatWrapping;
  clothBump.wrapT = THREE.RepeatWrapping;
  clothBump.repeat.set(3, 3);

  cachedMicroTex = { clothMap, clothBump };
  return cachedMicroTex;
}

function makeMat(color, roughness, metalness = 0.04, clearcoat = false, clothTex = null) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: false,
    envMapIntensity: clearcoat ? 0.9 : 0.6,
  });
  if (clothTex?.clothMap) {
    mat.map = clothTex.clothMap;
    mat.bumpMap = clothTex.clothBump;
    mat.bumpScale = 0.012;
  }
  return mat;
}

function getPaletteMaterials(finish, team) {
  const key = `${finish}:${team}`;
  if (materialCache.has(key)) return materialCache.get(key);

  const fac = getArmyFaction(team);
  let mats;

  if (finish === 'plastic_tan') {
    if (team === 'blue') {
      // Classic injection-molded Green Army Men
      mats = {
        uniform: makeMat(0x4b7740, 0.40, 0.04, true),
        uniformAlt: makeMat(0x436d39, 0.40, 0.04, true),
        gear: makeMat(0x528046, 0.39, 0.04, true),
        skin: makeMat(0x4b7740, 0.39, 0.04, true),
        helmet: makeMat(0x47733c, 0.36, 0.05, true),
        helmetBand: makeMat(0x56854a, 0.40, 0.04, true),
        boot: makeMat(0x416837, 0.38, 0.04, true),
        gaiter: makeMat(0x517d45, 0.40, 0.04, true),
        gunWood: makeMat(0x436b38, 0.38, 0.04, true),
        gunMetal: makeMat(0x3a5f31, 0.34, 0.06, true),
        metalAccent: makeMat(0x5c8b4f, 0.36, 0.08, true),
        base: makeMat(0x446d3a, 0.41, 0.03, true),
        badge: makeMat(0x639854, 0.38, 0.04, true),
      };
    } else {
      // Classic injection-molded Tan / Sand enemy soldiers
      mats = {
        uniform: makeMat(0xb7965d, 0.42, 0.04, true),
        uniformAlt: makeMat(0xa88851, 0.42, 0.04, true),
        gear: makeMat(0xc09f65, 0.41, 0.04, true),
        skin: makeMat(0xb7965d, 0.41, 0.04, true),
        helmet: makeMat(0xb08e56, 0.38, 0.05, true),
        helmetBand: makeMat(0xa0814c, 0.42, 0.04, true),
        boot: makeMat(0x9e7f4a, 0.40, 0.04, true),
        gaiter: makeMat(0xaa8b54, 0.42, 0.04, true),
        gunWood: makeMat(0xa4854f, 0.40, 0.04, true),
        gunMetal: makeMat(0x8e7242, 0.36, 0.06, true),
        metalAccent: makeMat(0xc6a76e, 0.38, 0.08, true),
        base: makeMat(0xa68750, 0.42, 0.03, true),
        badge: makeMat(0xd0b278, 0.40, 0.04, true),
      };
    }
  } else if (finish === 'plastic_grey') {
    if (team === 'blue') {
      mats = {
        uniform: makeMat(0x4b7740, 0.40, 0.04, true),
        uniformAlt: makeMat(0x436d39, 0.40, 0.04, true),
        gear: makeMat(0x528046, 0.39, 0.04, true),
        skin: makeMat(0x4b7740, 0.39, 0.04, true),
        helmet: makeMat(0x47733c, 0.36, 0.05, true),
        helmetBand: makeMat(0x56854a, 0.40, 0.04, true),
        boot: makeMat(0x416837, 0.38, 0.04, true),
        gaiter: makeMat(0x517d45, 0.40, 0.04, true),
        gunWood: makeMat(0x436b38, 0.38, 0.04, true),
        gunMetal: makeMat(0x3a5f31, 0.34, 0.06, true),
        metalAccent: makeMat(0x5c8b4f, 0.36, 0.08, true),
        base: makeMat(0x446d3a, 0.41, 0.03, true),
        badge: makeMat(0x639854, 0.38, 0.04, true),
      };
    } else {
      // Molded Panzer-grey Wehrmacht plastic
      mats = {
        uniform: makeMat(0x5e6972, 0.40, 0.05, true),
        uniformAlt: makeMat(0x525c64, 0.40, 0.05, true),
        gear: makeMat(0x68747e, 0.39, 0.05, true),
        skin: makeMat(0x5e6972, 0.39, 0.05, true),
        helmet: makeMat(0x545f68, 0.36, 0.06, true),
        helmetBand: makeMat(0x49535c, 0.40, 0.05, true),
        boot: makeMat(0x49535b, 0.38, 0.05, true),
        gaiter: makeMat(0x525d66, 0.40, 0.05, true),
        gunWood: makeMat(0x4d565e, 0.38, 0.05, true),
        gunMetal: makeMat(0x3e474f, 0.34, 0.08, true),
        metalAccent: makeMat(0x75828c, 0.36, 0.10, true),
        base: makeMat(0x505a62, 0.41, 0.04, true),
        badge: makeMat(0x7f8e98, 0.38, 0.05, true),
      };
    }
  } else if (finish === 'hybrid') {
    const clothTex = getSoldierMicroTextures();
    if (team === 'blue') {
      // Satin molded army green body + subtle cloth grain + dark contrasted gear & gun
      mats = {
        uniform: makeMat(0x4f7842, 0.46, 0.04, true, clothTex),
        uniformAlt: makeMat(0x636e42, 0.48, 0.04, true, clothTex),
        gear: makeMat(0x8c7b4d, 0.56, 0.06, false, clothTex),
        skin: makeMat(0xdfc0a3, 0.62, 0.02),
        helmet: makeMat(0x375230, 0.40, 0.14, true),
        helmetBand: makeMat(0x2d3f26, 0.58, 0.06),
        boot: makeMat(0x3e2d1f, 0.54, 0.08),
        gaiter: makeMat(0x9a895a, 0.60, 0.04, false, clothTex),
        gunWood: makeMat(0x6b4524, 0.48, 0.05),
        gunMetal: makeMat(0x262b30, 0.36, 0.62),
        metalAccent: makeMat(0x8d8f86, 0.42, 0.45),
        base: makeMat(0x3f5e36, 0.46, 0.04, true),
        badge: makeMat(fac.accentHex, 0.42, 0.05),
      };
    } else {
      // Satin molded field-grey body + subtle cloth grain + dark contrasted Stahlhelm, leather & gun
      mats = {
        uniform: makeMat(0x5d6967, 0.46, 0.05, true, clothTex),
        uniformAlt: makeMat(0x4c5655, 0.48, 0.05, true, clothTex),
        gear: makeMat(0x292b2d, 0.44, 0.12, false, clothTex),
        skin: makeMat(0xdab89a, 0.62, 0.02),
        helmet: makeMat(0x30373b, 0.38, 0.18, true),
        helmetBand: makeMat(0x22272a, 0.52, 0.10),
        boot: makeMat(0x1f2123, 0.40, 0.16),
        gaiter: makeMat(0x25282a, 0.44, 0.14, false, clothTex),
        gunWood: makeMat(0x5a3b22, 0.48, 0.05),
        gunMetal: makeMat(0x22262b, 0.36, 0.65),
        metalAccent: makeMat(0x868c8f, 0.40, 0.48),
        base: makeMat(0x444e4d, 0.46, 0.05, true),
        badge: makeMat(fac.accentHex, 0.42, 0.05),
      };
    }
  } else {
    // 'painted': matte WW2 diorama miniature paint with herringbone wool grain
    const clothTex = getSoldierMicroTextures();
    if (team === 'blue') {
      mats = {
        uniform: makeMat(0x6e6a46, 0.86, 0.03, false, clothTex),
        uniformAlt: makeMat(0x586240, 0.86, 0.03, false, clothTex),
        gear: makeMat(0x8d8159, 0.84, 0.04, false, clothTex),
        skin: makeMat(0xddb593, 0.78, 0.0),
        helmet: makeMat(0x465236, 0.66, 0.18),
        helmetBand: makeMat(0x5b6543, 0.82, 0.05),
        boot: makeMat(0x4a3423, 0.76, 0.08),
        gaiter: makeMat(0xa5976d, 0.88, 0.03, false, clothTex),
        gunWood: makeMat(0x664123, 0.70, 0.05),
        gunMetal: makeMat(0x2a2f34, 0.40, 0.70),
        metalAccent: makeMat(0x7c8077, 0.45, 0.55),
        base: makeMat(0x565445, 0.85, 0.02),
        badge: makeMat(0x9fb87e, 0.75, 0.05),
      };
    } else {
      mats = {
        uniform: makeMat(0x4f5a55, 0.86, 0.03, false, clothTex),
        uniformAlt: makeMat(0x434d49, 0.86, 0.03, false, clothTex),
        gear: makeMat(0x282927, 0.68, 0.12, false, clothTex),
        skin: makeMat(0xd9b18f, 0.78, 0.0),
        helmet: makeMat(0x343b3b, 0.58, 0.24),
        helmetBand: makeMat(0x26292a, 0.72, 0.12),
        boot: makeMat(0x1f2122, 0.56, 0.18),
        gaiter: makeMat(0x242628, 0.60, 0.14, false, clothTex),
        gunWood: makeMat(0x583a22, 0.70, 0.05),
        gunMetal: makeMat(0x262a2e, 0.40, 0.72),
        metalAccent: makeMat(0x757c80, 0.44, 0.58),
        base: makeMat(0x464844, 0.85, 0.02),
        badge: makeMat(0xb54e45, 0.72, 0.06),
      };
    }
  }

  materialCache.set(key, mats);
  return mats;
}

function enableShadows(obj) {
  obj.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return obj;
}

function buildWeaponMesh(team, classId, mats) {
  classId = normalizeArmyClass(classId);
  const wp = getArmyWeaponSpec(team, classId);
  const g = new THREE.Group();
  const bLen = (wp.barrelLen || 0.88) * 0.92;

  if (classId === 'gunner' && team === 'blue') {
    // M1918A2 BAR (heavy walnut buttstock & wide forend, 20-rd straight box mag, folded bipod legs along Z)
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.094, 0.31), mats.gunWood);
    stock.position.set(0, -0.032, 0.17);
    stock.rotation.x = -0.10;
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.074, 0.36), mats.gunMetal);
    rec.position.set(0, 0.016, -0.10);
    const forend = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.056, 0.30), mats.gunWood);
    forend.position.set(0, -0.012, -0.32);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.56, 8), mats.gunMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.024, -0.52);
    const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.42, 6), mats.gunMetal);
    gasTube.rotation.x = Math.PI / 2;
    gasTube.position.set(0, -0.004, -0.44);
    const hider = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.075, 8), mats.gunMetal);
    hider.rotation.x = Math.PI / 2;
    hider.position.set(0, 0.024, -0.82);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.17, 0.056), mats.gunMetal);
    mag.position.set(0, -0.096, -0.18);
    // Folded bipod legs neatly hugging barrel along Z (zero sideways protrusion)
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.32, 6), mats.metalAccent);
      leg.rotation.x = Math.PI / 2;
      leg.position.set(sx * 0.022, -0.016, -0.56);
      g.add(leg);
    }
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.032, 0.016), mats.gunMetal);
    sight.position.set(0, 0.048, -0.76);
    g.add(stock, rec, forend, barrel, gasTube, hider, mag, sight);
    return g;
  }

  if (classId === 'gunner' && team === 'red') {
    // MG 34 (wooden buttstock, long perforated cooling jacket, left 50-rd Gurttrommel drum, folded bipod)
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.088, 0.28), mats.gunWood);
    stock.position.set(0, -0.028, 0.19);
    stock.rotation.x = -0.12;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.10, 0.044), mats.gear);
    grip.position.set(0, -0.068, 0.03);
    grip.rotation.x = 0.24;
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.066, 0.34), mats.gunMetal);
    rec.position.set(0, 0.016, -0.11);
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.023, 0.44, 10), mats.gunMetal);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(0, 0.018, -0.49);
    const barrelTip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.14, 8), mats.gunMetal);
    barrelTip.rotation.x = Math.PI / 2;
    barrelTip.position.set(0, 0.018, -0.76);
    const booster = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.014, 0.068, 8), mats.metalAccent);
    booster.rotation.x = Math.PI / 2;
    booster.position.set(0, 0.018, -0.84);
    // Left-mounted 50-round Gurttrommel saddle drum
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.042, 12), mats.gunMetal);
    drum.rotation.x = Math.PI / 2;
    drum.position.set(-0.045, 0.010, -0.12);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.34, 6), mats.metalAccent);
      leg.rotation.x = Math.PI / 2;
      leg.position.set(sx * 0.022, -0.018, -0.52);
      g.add(leg);
    }
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.032, 0.014), mats.gunMetal);
    sight.position.set(0, 0.048, -0.68);
    g.add(stock, grip, rec, shroud, barrelTip, booster, drum, sight);
    return g;
  }

  if (classId === 'officer' && team === 'red') {
    // MP 40 (German stamped-steel SMG with vertical stick mag & Bakelite lower)
    const receiver = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 8), mats.gunMetal);
    receiver.rotation.x = Math.PI / 2;
    receiver.position.set(0, 0.015, -0.14);
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.048, 0.24), mats.gear);
    lower.position.set(0, -0.018, -0.06);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.10, 0.042), mats.gear);
    grip.position.set(0, -0.068, 0.02);
    grip.rotation.x = 0.24;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, bLen * 0.58, 8), mats.gunMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.018, -0.38);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.035, 8), mats.gunMetal);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(0, 0.018, -0.38 - bLen * 0.29);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.24, 0.036), mats.gunMetal);
    mag.position.set(0, -0.115, -0.25);
    const magWell = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.055, 0.048), mats.gunMetal);
    magWell.position.set(0, -0.018, -0.25);
    const foldStock = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.018, 0.24), mats.gunMetal);
    foldStock.position.set(0, -0.045, 0.11);
    const buttPlate = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.095, 0.018), mats.gunMetal);
    buttPlate.position.set(0, -0.02, 0.23);
    g.add(receiver, lower, grip, barrel, muzzle, mag, magWell, foldStock, buttPlate);
    return g;
  }

  if (classId === 'officer' && team === 'blue') {
    // M1A1 Thompson (heavy wood stock, chunky receiver, horizontal forend, stick mag)
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.088, 0.28), mats.gunWood);
    stock.position.set(0, -0.038, 0.17);
    stock.rotation.x = -0.14;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.095, 0.046), mats.gunWood);
    grip.position.set(0, -0.072, 0.03);
    grip.rotation.x = 0.25;
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.072, 0.30), mats.gunMetal);
    rec.position.set(0, 0.012, -0.07);
    const forend = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.052, 0.20), mats.gunWood);
    forend.position.set(0, -0.025, -0.28);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.28, 8), mats.gunMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.016, -0.35);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.20, 0.038), mats.gunMetal);
    mag.position.set(0, -0.11, -0.19);
    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.028, 0.016), mats.gunMetal);
    frontSight.position.set(0, 0.038, -0.47);
    g.add(stock, grip, rec, forend, barrel, mag, frontSight);
    return g;
  }

  // Rifleman (M1 Garand / G43) & Scout (M1903A4 / Kar98k ZF39)
  const stockRear = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.088, 0.30), mats.gunWood);
  stockRear.position.set(0, -0.034, 0.16);
  stockRear.rotation.x = -0.12;

  const stockMid = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.058, 0.44), mats.gunWood);
  stockMid.position.set(0, -0.008, -0.16);

  const foreWood = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.044, bLen * 0.42), mats.gunWood);
  foreWood.position.set(0, 0.0, -0.44);

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.048, 0.22), mats.gunMetal);
  receiver.position.set(0, 0.024, -0.06);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, bLen * 0.85, 8), mats.gunMetal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.026, -0.34 - bLen * 0.20);

  const bandFront = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.056, 0.028), mats.gunMetal);
  bandFront.position.set(0, 0.008, -0.52);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.030, 0.014), mats.gunMetal);
  sight.position.set(0, 0.046, -0.34 - bLen * 0.57);

  g.add(stockRear, stockMid, foreWood, receiver, barrel, bandFront, sight);

  if (team === 'blue' && classId === 'rifleman') {
    // M1 Garand lower gas cylinder tube
    const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.010, 0.28, 6), mats.gunMetal);
    gasTube.rotation.x = Math.PI / 2;
    gasTube.position.set(0, 0.004, -0.56);
    g.add(gasTube);
  }
  if (team === 'red' && classId === 'rifleman') {
    // Gewehr 43 detachable box magazine
    const g43Mag = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.095, 0.068), mats.gunMetal);
    g43Mag.position.set(0, -0.058, -0.10);
    g.add(g43Mag);
  }
  if (wp.scope) {
    // Optical sniper scope (M84/M73B1 or ZF39)
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.018, 0.30, 10), mats.gunMetal);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.072, -0.10);
    const scopeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.020, 0.06, 10), mats.gunMetal);
    scopeBell.rotation.x = Math.PI / 2;
    scopeBell.position.set(0, 0.072, -0.25);
    const mountF = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.038, 0.022), mats.gunMetal);
    mountF.position.set(0, 0.048, -0.16);
    const mountR = mountF.clone();
    mountR.position.z = -0.03;
    g.add(scopeTube, scopeBell, mountF, mountR);
  }
  if (wp.boltAction) {
    const boltHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.055, 6), mats.metalAccent);
    boltHandle.rotation.z = Math.PI / 2.6;
    boltHandle.position.set(0.036, 0.018, 0.02);
    const boltKnob = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 6), mats.metalAccent);
    boltKnob.position.set(0.060, 0.004, 0.02);
    g.add(boltHandle, boltKnob);
  }

  return g;
}

function buildHelmetAndHead(team, classId, mats) {
  classId = normalizeArmyClass(classId);
  const headPivot = new THREE.Group();

  // Seamless anatomical faceless head & neck via LatheGeometry (ordered bottom -> top for outward normals)
  const headProfile = [
    new THREE.Vector2(0.066, -0.006),
    new THREE.Vector2(0.058, 0.026),
    new THREE.Vector2(0.056, 0.052),
    new THREE.Vector2(0.064, 0.068), // chin start
    new THREE.Vector2(0.088, 0.098), // jawline
    new THREE.Vector2(0.101, 0.138), // cheekbone
    new THREE.Vector2(0.104, 0.172), // temple
    new THREE.Vector2(0.092, 0.214), // brow
    new THREE.Vector2(0.062, 0.244), // upper cranium
    new THREE.Vector2(0.004, 0.256), // crown
  ];
  const headGeo = new THREE.LatheGeometry(headProfile, 12);
  const headMesh = new THREE.Mesh(headGeo, mats.skin);
  headMesh.scale.set(0.92, 1.0, 1.03);
  headMesh.position.set(0, 0.0, -0.006);
  headPivot.add(headMesh);

  // Sniper neck scarf / wrap for instant class readability
  if (classId === 'sniper') {
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.026, 6, 10), mats.uniformAlt);
    scarf.rotation.x = Math.PI / 2 + 0.08;
    scarf.position.set(0, 0.042, 0.0);
    headPivot.add(scarf);
  }

  if (team === 'blue') {
    // Seamless Allies M1 Helmet sculpted with LatheGeometry (high rounded dome -> subtle flared rim)
    const m1Profile = [
      new THREE.Vector2(0.149, 0.146), // lower rim lip
      new THREE.Vector2(0.146, 0.160), // slight outward rim roll
      new THREE.Vector2(0.138, 0.178), // band seat
      new THREE.Vector2(0.134, 0.212), // mid dome
      new THREE.Vector2(0.118, 0.252), // upper curve
      new THREE.Vector2(0.084, 0.284),
      new THREE.Vector2(0.040, 0.300),
      new THREE.Vector2(0.004, 0.304),
    ];
    const m1Geo = new THREE.LatheGeometry(m1Profile, 12);
    const helmet = new THREE.Mesh(m1Geo, mats.helmet);
    helmet.scale.set(0.96, 1.0, 1.07);
    helmet.position.set(0, 0.006, 0.0);
    helmet.rotation.x = 0.05;

    const band = new THREE.Mesh(new THREE.TorusGeometry(0.137, 0.0085, 5, 12), mats.helmetBand);
    band.rotation.x = Math.PI / 2 + 0.05;
    band.scale.set(0.96, 1.06, 1.0);
    band.position.set(0, 0.186, 0.0);

    const chinStrapL = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.105, 0.016), mats.helmetBand);
    chinStrapL.position.set(-0.098, 0.120, -0.01);
    chinStrapL.rotation.z = 0.22;
    const chinStrapR = chinStrapL.clone();
    chinStrapR.position.x = 0.098;
    chinStrapR.rotation.z = -0.22;
    const strapBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.020, 0.022), mats.metalAccent);
    strapBuckle.position.set(-0.088, 0.084, -0.016);

    headPivot.add(helmet, band, chinStrapL, chinStrapR, strapBuckle);

    if (classId === 'sniper') {
      // Burlap scrim foliage tabs around helmet band
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.030, 0.024), mats.gear);
        leaf.position.set(Math.sin(a) * 0.145, 0.194, Math.cos(a) * 0.150);
        leaf.rotation.y = a;
        leaf.rotation.z = (i % 2 ? 1 : -1) * 0.28;
        headPivot.add(leaf);
      }
    } else if (classId === 'officer') {
      // Classic WW2 US Officer vertical white stripe on rear of M1 helmet
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.088, 0.016), mats.badge);
      stripe.position.set(0, 0.228, 0.140);
      stripe.rotation.x = -0.28;
      headPivot.add(stripe);
    }
  } else {
    // Seamless single-piece Axis Stahlhelm (LatheGeometry + vertex sculpting for flared neck guard & visor peak)
    const shProfile = [
      new THREE.Vector2(0.158, 0.132), // flared skirt bottom
      new THREE.Vector2(0.144, 0.154), // skirt taper
      new THREE.Vector2(0.130, 0.180), // iconic waist step
      new THREE.Vector2(0.128, 0.214), // mid dome
      new THREE.Vector2(0.114, 0.250),
      new THREE.Vector2(0.082, 0.280),
      new THREE.Vector2(0.038, 0.296),
      new THREE.Vector2(0.004, 0.300),
    ];
    const shGeo = new THREE.LatheGeometry(shProfile, 12);
    const pos = shGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      if (y < 0.176) {
        const t = Math.max(0, Math.min(1, (0.176 - y) / 0.044));
        if (z > 0.01) {
          // Flare rear & side neck guard outward and slightly downward (+Z is back)
          x *= 1 + 0.08 * t;
          z += 0.030 * t;
          y -= 0.022 * t;
        } else if (z < -0.05) {
          // Crisp forward visor peak (-Z is forward)
          z -= 0.024 * t;
          y += 0.008 * t;
        }
      }
      pos.setXYZ(i, x, y, z);
    }
    shGeo.computeVertexNormals();

    const helmet = new THREE.Mesh(shGeo, mats.helmet);
    helmet.scale.set(0.97, 1.0, 1.05);
    helmet.position.set(0, 0.008, 0.004);

    const rimBand = new THREE.Mesh(new THREE.TorusGeometry(0.131, 0.0075, 5, 12), mats.helmetBand);
    rimBand.rotation.x = Math.PI / 2 + 0.04;
    rimBand.scale.set(0.97, 1.04, 1.0);
    rimBand.position.set(0, 0.188, 0.004);

    // Side vent rivets
    for (const sx of [-1, 1]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.011, 5, 5), mats.metalAccent);
      rivet.position.set(sx * 0.128, 0.200, -0.012);
      headPivot.add(rivet);
    }

    headPivot.add(helmet, rimBand);

    if (classId === 'sniper') {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.2;
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.026, 0.024), mats.uniformAlt);
        leaf.position.set(Math.sin(a) * 0.138, 0.196, Math.cos(a) * 0.144);
        leaf.rotation.y = a;
        leaf.rotation.z = (i % 2 ? -1 : 1) * 0.26;
        headPivot.add(leaf);
      }
    } else if (classId === 'officer') {
      // Crisp silver officer rim trim band on Stahlhelm
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.134, 0.009, 5, 12), mats.metalAccent);
      trim.rotation.x = Math.PI / 2 + 0.04;
      trim.scale.set(0.97, 1.04, 1.0);
      trim.position.set(0, 0.192, 0.004);
      headPivot.add(trim);
    }
  }

  return headPivot;
}

function buildLeg(spec, mats, team, side) {
  const hipPivot = new THREE.Group();
  hipPivot.position.set(side * spec.hipSpread, spec.waistY - 0.02, 0);

  // Sculpted tapered wool trouser thigh via LatheGeometry (bottom -> top)
  const thighProfile = [
    new THREE.Vector2(spec.legR * 0.84, -spec.thighLen),
    new THREE.Vector2(spec.legR * 0.90, -spec.thighLen * 0.68),
    new THREE.Vector2(spec.legR * 1.04, -spec.thighLen * 0.32),
    new THREE.Vector2(spec.legR * 1.09, -spec.thighLen * 0.06),
    new THREE.Vector2(spec.legR * 0.96, 0.01),
  ];
  const thigh = new THREE.Mesh(new THREE.LatheGeometry(thighProfile, 10), mats.uniform);
  thigh.scale.set(0.96, 1.0, 1.05);
  hipPivot.add(thigh);

  // Knee pivot
  const kneePivot = new THREE.Group();
  kneePivot.position.set(0, -spec.thighLen, 0);
  hipPivot.add(kneePivot);

  const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(spec.legR * 0.85, 8, 6), mats.uniform);
  kneePivot.add(kneeCap);

  if (team === 'blue') {
    // Bloused WW2 trouser overhanging tall tan canvas gaiters
    const shinTrouserProfile = [
      new THREE.Vector2(spec.legR * 0.78, -spec.shinLen * 0.56),
      new THREE.Vector2(spec.legR * 0.96, -spec.shinLen * 0.50), // authentic bloused overhang!
      new THREE.Vector2(spec.legR * 0.90, -spec.shinLen * 0.25),
      new THREE.Vector2(spec.legR * 0.84, 0.01),
    ];
    const upperShin = new THREE.Mesh(new THREE.LatheGeometry(shinTrouserProfile, 10), mats.uniform);
    const gaiterProfile = [
      new THREE.Vector2(spec.legR * 0.72, -spec.shinLen),
      new THREE.Vector2(spec.legR * 0.76, -spec.shinLen * 0.74),
      new THREE.Vector2(spec.legR * 0.82, -spec.shinLen * 0.51),
    ];
    const gaiter = new THREE.Mesh(new THREE.LatheGeometry(gaiterProfile, 10), mats.gaiter);
    kneePivot.add(upperShin, gaiter);
  } else {
    // Bloused German trousers tucked into iconic flared tall jackboots (Knobelbecher)
    const shinTrouserProfile = [
      new THREE.Vector2(spec.legR * 0.82, -spec.shinLen * 0.34),
      new THREE.Vector2(spec.legR * 0.98, -spec.shinLen * 0.28), // bloused tuck fold
      new THREE.Vector2(spec.legR * 0.90, -spec.shinLen * 0.12),
      new THREE.Vector2(spec.legR * 0.86, 0.01),
    ];
    const upperShin = new THREE.Mesh(new THREE.LatheGeometry(shinTrouserProfile, 10), mats.uniform);
    const bootShaftProfile = [
      new THREE.Vector2(spec.legR * 0.73, -spec.shinLen),
      new THREE.Vector2(spec.legR * 0.78, -spec.shinLen * 0.68),
      new THREE.Vector2(spec.legR * 0.89, -spec.shinLen * 0.30),
      new THREE.Vector2(spec.legR * 0.92, -spec.shinLen * 0.25),
    ];
    const jackBoot = new THREE.Mesh(new THREE.LatheGeometry(bootShaftProfile, 10), mats.boot);
    kneePivot.add(upperShin, jackBoot);
  }

  // Sculpted boot foot: arched instep, rounded toe cap, distinct heel block & treaded sole
  const footY = -spec.shinLen - spec.bootH * 0.26;
  const ankle = new THREE.Mesh(new THREE.BoxGeometry(spec.legR * 1.44, spec.bootH * 0.92, spec.legR * 1.82), mats.boot);
  ankle.position.set(0, footY, -0.025);
  const bootTrim = new THREE.Mesh(new THREE.TorusGeometry(spec.legR * 0.72, 0.009, 5, 10), mats.gear);
  bootTrim.rotation.x = Math.PI / 2;
  bootTrim.position.set(0, -spec.shinLen + 0.01, 0);
  const toe = new THREE.Mesh(new THREE.SphereGeometry(spec.legR * 0.74, 8, 6), mats.boot);
  toe.scale.set(0.98, 0.68, 1.38);
  toe.position.set(0, footY - spec.bootH * 0.12, -spec.legR * 1.36);
  const heel = new THREE.Mesh(new THREE.BoxGeometry(spec.legR * 1.48, 0.036, spec.legR * 1.05), mats.boot);
  heel.position.set(0, -spec.shinLen - spec.bootH * 0.64, 0.035);
  const sole = new THREE.Mesh(new THREE.BoxGeometry(spec.legR * 1.52, 0.026, spec.legR * 2.05), mats.boot);
  sole.position.set(0, -spec.shinLen - spec.bootH * 0.68, -0.095);
  kneePivot.add(ankle, bootTrim, toe, heel, sole);

  return { hipPivot, kneePivot };
}

function buildBackAmmoBox(spec, mats) {
  const s = spec.packScale;
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.25 * s, 0.17 * s, 0.105 * s), mats.helmet);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.262 * s, 0.028 * s, 0.114 * s), mats.helmetBand);
  lid.position.set(0, 0.088 * s, 0);
  const handleBar = new THREE.Mesh(new THREE.BoxGeometry(0.124 * s, 0.012 * s, 0.014 * s), mats.metalAccent);
  handleBar.position.set(0, 0.125 * s, 0);
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.032 * s, 0.048 * s, 0.014 * s), mats.metalAccent);
  latch.position.set(0, 0.056 * s, 0.056 * s);
  g.add(box, lid, handleBar, latch);
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.014 * s, 0.026 * s, 0.014 * s), mats.metalAccent);
    post.position.set(sx * 0.055 * s, 0.112 * s, 0);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.026 * s, 0.184 * s, 0.114 * s), mats.gear);
    strap.position.set(sx * 0.082 * s, 0, 0);
    g.add(post, strap);
  }
  return g;
}

function buildWebGear(team, classId, spec, mats) {
  classId = normalizeArmyClass(classId);
  const gear = new THREE.Group();
  const s = spec.packScale;

  // Waist belt
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.waistW * 1.08, spec.waistW * 1.12, 0.068, 10),
    mats.gear,
  );
  belt.scale.set(1.0, 1.0, spec.waistD / spec.waistW * 1.06);
  belt.position.set(0, 0.035, 0);
  gear.add(belt);

  // Belt buckle
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.056, 0.022), mats.metalAccent);
  buckle.position.set(0, 0.035, -spec.waistD - 0.012);
  gear.add(buckle);

  if (team === 'blue') {
    // US Cartridge belt pouches around front
    for (const px of [-0.14, -0.075, 0.075, 0.14]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.078, 0.044), mats.gear);
      p.position.set(px, 0.036, -spec.waistD * (Math.abs(px) > 0.1 ? 0.88 : 1.02));
      p.rotation.y = px > 0 ? 0.25 : -0.25;
      gear.add(p);
    }

    // Shoulder harness straps
    for (const sx of [-0.095, 0.095]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.034, spec.torsoH * 0.88, 0.022), mats.gear);
      strap.position.set(sx, spec.torsoH * 0.50, -spec.chestD * 0.90);
      strap.rotation.x = -0.10;
      const strapBack = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.03, spec.chestD * 2.02), mats.gear);
      strapBack.position.set(sx, spec.torsoH * 0.94, 0);
      gear.add(strap, strapBack);
    }

    // Hip canteen & shovel pouch
    const canteen = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.046, 8), mats.gear);
    canteen.rotation.z = Math.PI / 2;
    canteen.position.set(spec.waistW + 0.022, -0.02, 0.05);
    const pouchL = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.10, 0.075), mats.gear);
    pouchL.position.set(-spec.waistW - 0.018, -0.01, 0.05);

    gear.add(canteen, pouchL);

    // M1928 Haversack backpack, rolled blanket & folding entrenching shovel (Rifleman only)
    if (classId === 'rifleman') {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.24 * s, 0.26 * s, 0.11 * s), mats.gear);
      pack.position.set(0, spec.torsoH * 0.62, spec.chestD + 0.058 * s);
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.246 * s, 0.07 * s, 0.118 * s), mats.gear);
      flap.position.set(0, spec.torsoH * 0.72, spec.chestD + 0.060 * s);
      const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.048 * s, 0.048 * s, 0.28 * s, 8), mats.uniformAlt);
      bedroll.rotation.z = Math.PI / 2;
      bedroll.position.set(0, spec.torsoH * 0.88, spec.chestD + 0.056 * s);

      const shovelHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.30 * s, 6), mats.gunWood);
      shovelHandle.position.set(0.03 * s, spec.torsoH * 0.56, spec.chestD + 0.125 * s);
      shovelHandle.rotation.z = 0.22;
      const shovelHead = new THREE.Mesh(new THREE.BoxGeometry(0.11 * s, 0.13 * s, 0.020), mats.metalAccent);
      shovelHead.position.set(0.06 * s, spec.torsoH * 0.35, spec.chestD + 0.122 * s);
      shovelHead.rotation.z = 0.22;
      gear.add(pack, flap, bedroll, shovelHandle, shovelHead);
    }

    // Clipped pineapple grenade on chest strap for rifleman/officer
    if (classId === 'rifleman' || classId === 'officer') {
      const gren = new THREE.Mesh(new THREE.SphereGeometry(0.028, 7, 6), mats.helmet);
      gren.scale.set(0.9, 1.25, 0.9);
      gren.position.set(-0.105, spec.torsoH * 0.66, -spec.chestD - 0.012);
      gear.add(gren);
    }
    // Slung SMG bandolier across chest for officer class
    if (classId === 'officer') {
      const bando = new THREE.Mesh(new THREE.BoxGeometry(0.055, spec.torsoH * 0.85, 0.024), mats.uniformAlt);
      bando.position.set(0.02, spec.torsoH * 0.50, -spec.chestD - 0.012);
      bando.rotation.z = -0.58;
      gear.add(bando);
    }
    // BAR heavy magazine belt & back-mounted steel ammo box for gunner
    if (classId === 'gunner') {
      for (const side of [-1, 1]) {
        const barP = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.165, 0.062), mats.gear);
        barP.position.set(side * 0.115, 0.08, -spec.waistD - 0.020);
        barP.rotation.y = side * 0.18;
        gear.add(barP);
      }
      const ammoBox = buildBackAmmoBox(spec, mats);
      ammoBox.position.set(0, spec.torsoH * 0.58, spec.chestD + 0.068 * s);
      gear.add(ammoBox);
    }
  } else {
    // German triple front ammo pouches
    for (const side of [-1, 1]) {
      for (const offset of [0.0, 0.042, 0.084]) {
        const px = side * (0.068 + offset * 0.9);
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.090, 0.044), mats.gear);
        p.position.set(px, 0.050, -spec.waistD - 0.004 + offset * 0.25);
        p.rotation.y = side * 0.24;
        gear.add(p);
      }
    }

    // Signature Y-straps (front & back)
    for (const sx of [-0.098, 0.098]) {
      const fStrap = new THREE.Mesh(new THREE.BoxGeometry(0.030, spec.torsoH * 0.90, 0.020), mats.gear);
      fStrap.position.set(sx, spec.torsoH * 0.50, -spec.chestD * 0.91);
      fStrap.rotation.x = -0.10;
      const topStrap = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.024, spec.chestD * 2.02), mats.gear);
      topStrap.position.set(sx, spec.torsoH * 0.95, 0);
      const bStrap = new THREE.Mesh(new THREE.BoxGeometry(0.028, spec.torsoH * 0.62, 0.018), mats.gear);
      bStrap.position.set(sx * 0.56, spec.torsoH * 0.68, spec.chestD * 0.94);
      bStrap.rotation.z = sx > 0 ? 0.32 : -0.32;
      gear.add(fStrap, topStrap, bStrap);
    }
    const yStem = new THREE.Mesh(new THREE.BoxGeometry(0.030, spec.torsoH * 0.36, 0.018), mats.gear);
    yStem.position.set(0, spec.torsoH * 0.24, spec.waistD * 1.02);
    gear.add(yStem);

    // Iconic angled cylindrical Wehrmacht gas-mask canister across lower back
    const canister = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052 * s, 0.052 * s, 0.27 * s, 10),
      mats.helmet,
    );
    canister.position.set(-0.01, 0.09, spec.waistD + 0.072 * s);
    canister.rotation.z = Math.PI / 2 - 0.18;
    const canisterCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056 * s, 0.056 * s, 0.032 * s, 10),
      mats.helmetBand,
    );
    canisterCap.position.set(0.115 * s, 0.068, spec.waistD + 0.072 * s);
    canisterCap.rotation.z = Math.PI / 2 - 0.18;

    // Canteen beneath canister & bayonet scabbard (all classes)
    const canteen = new THREE.Mesh(new THREE.SphereGeometry(0.050 * s, 8, 6), mats.gear);
    canteen.scale.set(0.85, 1.15, 0.65);
    canteen.position.set(0.09, -0.01, spec.waistD + 0.090 * s);
    const bayonet = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.26 * s, 0.026), mats.gunMetal);
    bayonet.position.set(-spec.waistW - 0.022, -0.06, 0.06);
    bayonet.rotation.x = 0.22;

    gear.add(canister, canisterCap, canteen, bayonet);

    // Breadbag, Zeltbahn rolled tent cape & mess tin (Rifleman only)
    if (classId === 'rifleman') {
      const breadbag = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 0.13 * s, 0.075 * s), mats.uniformAlt);
      breadbag.position.set(0.04, -0.02, spec.waistD + 0.045 * s);
      const zelt = new THREE.Mesh(new THREE.CylinderGeometry(0.042 * s, 0.042 * s, 0.25 * s, 8), mats.uniformAlt);
      zelt.rotation.z = Math.PI / 2;
      zelt.position.set(0, spec.torsoH * 0.42, spec.chestD + 0.052 * s);
      const messTin = new THREE.Mesh(new THREE.CylinderGeometry(0.044 * s, 0.044 * s, 0.11 * s, 8), mats.helmet);
      messTin.scale.set(1.25, 1.0, 0.72);
      messTin.position.set(-0.08 * s, 0.01, spec.waistD + 0.088 * s);
      gear.add(breadbag, zelt, messTin);
    }

    // Stick grenade tucked into front belt for rifleman/officer
    if (classId === 'rifleman' || classId === 'officer') {
      const stickH = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 6), mats.gunWood);
      stickH.position.set(-0.02, 0.09, -spec.waistD - 0.022);
      stickH.rotation.z = -0.35;
      const stickCan = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.065, 8), mats.helmet);
      stickCan.position.set(-0.055, 0.175, -spec.waistD - 0.022);
      stickCan.rotation.z = -0.35;
      gear.add(stickH, stickCan);
    }
    // Dual tall SMG magazine pouches for officer class
    if (classId === 'officer') {
      for (const side of [-1, 1]) {
        const smgP = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.165, 0.052), mats.gear);
        smgP.position.set(side * 0.115, 0.09, -spec.waistD - 0.016);
        smgP.rotation.y = side * 0.2;
        gear.add(smgP);
      }
    }
    // Draped brass ammo belt across chest, back-mounted Patronenkasten ammo box & spare barrel tube for MG34 gunner
    if (classId === 'gunner') {
      const mgBelt = new THREE.Mesh(new THREE.BoxGeometry(0.048, spec.torsoH * 0.90, 0.028), mats.metalAccent);
      mgBelt.position.set(-0.01, spec.torsoH * 0.52, -spec.chestD - 0.016);
      mgBelt.rotation.z = 0.54;
      const ammoBox = buildBackAmmoBox(spec, mats);
      ammoBox.position.set(0.03 * s, spec.torsoH * 0.60, spec.chestD + 0.068 * s);
      const barrelCase = new THREE.Mesh(new THREE.CylinderGeometry(0.032 * s, 0.032 * s, 0.40 * s, 8), mats.helmet);
      barrelCase.position.set(-0.17 * s, spec.torsoH * 0.54, spec.chestD + 0.055 * s);
      barrelCase.rotation.z = 0.24;
      gear.add(mgBelt, ammoBox, barrelCase);
    }
  }

  return gear;
}

export function createStyledSoldierMesh({
  style = 'diorama',
  finish = 'painted',
  team = 'blue',
  classId = 'rifleman',
  withBase = false,
} = {}) {
  classId = normalizeArmyClass(classId);
  const spec = SOLDIER_STYLE_SPECS[style] || SOLDIER_STYLE_SPECS.diorama;
  const mats = getPaletteMaterials(finish, team);

  const root = new THREE.Group();

  // Optional classic circular toy-soldier base plate
  const baseDisc = new THREE.Group();
  const baseHeight = 0.036;
  const discTop = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.baseRadius * 0.94, spec.baseRadius, baseHeight, 22),
    mats.base,
  );
  discTop.position.y = baseHeight * 0.5;
  const discRim = new THREE.Mesh(
    new THREE.TorusGeometry(spec.baseRadius * 0.96, 0.010, 6, 22),
    mats.uniformAlt,
  );
  discRim.rotation.x = Math.PI / 2;
  discRim.position.y = baseHeight * 0.72;
  baseDisc.add(discTop, discRim);
  baseDisc.visible = Boolean(withBase);
  root.add(baseDisc);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = withBase ? baseHeight : 0;
  root.add(bodyPivot);

  // Pelvis block so hips connect cleanly during crouching & running
  const pelvis = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.waistW * 0.98, spec.waistW * 1.02, 0.14, 10),
    mats.uniform,
  );
  pelvis.scale.set(1.0, 1.0, spec.waistD / spec.waistW);
  pelvis.position.set(0, spec.waistY - 0.02, 0);
  bodyPivot.add(pelvis);

  // Articulated legs
  const left = buildLeg(spec, mats, team, -1);
  const right = buildLeg(spec, mats, team, 1);
  bodyPivot.add(left.hipPivot, right.hipPivot);

  // Upper body pivot (rotates independently for aiming/running/breathing)
  const upperPivot = new THREE.Group();
  upperPivot.position.set(0, spec.waistY, 0);
  bodyPivot.add(upperPivot);

  // Sculpted bloused WW2 tunic torso + skirt hem via single LatheGeometry (bottom -> top)
  const torsoProfile = [
    new THREE.Vector2(spec.waistW * 1.19, -0.145), // flared jacket skirt hem
    new THREE.Vector2(spec.waistW * 1.10, -0.045),
    new THREE.Vector2(spec.waistW * 0.96, 0.032), // slight cinch under belt
    new THREE.Vector2(spec.waistW * 1.07, 0.095), // authentic bloused wool fold!
    new THREE.Vector2(spec.chestW * 0.94, spec.torsoH * 0.50),
    new THREE.Vector2(spec.chestW * 1.02, spec.torsoH * 0.80), // broad ribcage/chest
    new THREE.Vector2(spec.chestW * 0.90, spec.torsoH * 0.96), // rounded shoulder slope
    new THREE.Vector2(0.112, spec.torsoH + 0.010), // collar base
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoProfile, 12), mats.uniform);
  torso.scale.set(1.0, 1.0, spec.chestD / spec.chestW);
  upperPivot.add(torso);

  // Rounded chest volume, front pockets, button placket & collar lapel tabs
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.118, 0.068, 10), mats.uniformAlt);
  collar.position.set(0, spec.torsoH + 0.012, -0.004);
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.032, spec.torsoH * 0.88, 0.016), mats.uniformAlt);
  placket.position.set(0, spec.torsoH * 0.48, -spec.chestD * 0.96);
  upperPivot.add(collar, placket);
  for (const sx of [-1, 1]) {
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.115, 0.022), mats.uniformAlt);
    pocket.position.set(sx * spec.chestW * 0.46, spec.torsoH * 0.62, -spec.chestD * 0.94);
    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.110, 0.030, 0.026), mats.uniform);
    flap.position.set(sx * spec.chestW * 0.46, spec.torsoH * 0.675, -spec.chestD * 0.96);
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.048, 0.022), mats.uniformAlt);
    lapel.position.set(sx * 0.052, spec.torsoH * 0.94, -spec.chestD * 0.72);
    lapel.rotation.z = sx * -0.45;
    upperPivot.add(pocket, flap, lapel);
  }

  // Rounded shoulder caps for non-boxy heroic silhouette
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.082 * spec.armScale, 8, 8), mats.uniform);
    cap.scale.set(0.95, 0.92, 1.0);
    cap.position.set(sx * spec.shoulderX * 0.92, spec.torsoH - 0.05, 0);
    upperPivot.add(cap);
  }

  // Distinct faction + class web gear
  upperPivot.add(buildWebGear(team, classId, spec, mats));

  // Subtle shoulder faction patch
  for (const sx of [-1, 1]) {
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.050, 0.060), mats.badge);
    patch.position.set(sx * (spec.shoulderX + 0.02), spec.torsoH - 0.095, 0);
    upperPivot.add(patch);
  }

  // Head + distinct helmet (with class scout scrim/scarf)
  const headPivot = buildHelmetAndHead(team, classId, mats);
  headPivot.scale.setScalar(spec.headScale);
  headPivot.position.set(0, spec.torsoH + 0.025, 0);
  upperPivot.add(headPivot);

  // Weapon & two-handed articulated arms group
  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(spec.shoulderX * 0.68, spec.torsoH * 0.64, -0.18);
  upperPivot.add(weaponGroup);

  const weaponModel = buildWeaponMesh(team, classId, mats);
  weaponModel.scale.setScalar(spec.weaponScale);
  weaponGroup.add(weaponModel);

  const armR = spec.armScale * 0.056;
  // Right arm (trigger hand)
  const rUpper = new THREE.Mesh(new THREE.CylinderGeometry(armR * 1.12, armR * 0.92, 0.24 * spec.armScale, 8), mats.uniform);
  rUpper.position.set(0.08, 0.05, 0.16);
  rUpper.rotation.x = Math.PI / 2 - 0.52;
  rUpper.rotation.z = -0.22;
  const rFore = new THREE.Mesh(new THREE.CylinderGeometry(armR * 0.94, armR * 0.80, 0.21 * spec.armScale, 8), mats.uniform);
  rFore.position.set(0.03, -0.025, 0.07);
  rFore.rotation.x = Math.PI / 2 + 0.12;
  rFore.rotation.z = 0.22;
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(armR * 0.86, 8, 6), mats.skin);
  rHand.position.set(0.0, -0.03, 0.01);

  // Left arm (supporting forend)
  const lUpper = new THREE.Mesh(new THREE.CylinderGeometry(armR * 1.10, armR * 0.92, 0.27 * spec.armScale, 8), mats.uniform);
  lUpper.position.set(-spec.shoulderX * 1.38, 0.04, 0.10);
  lUpper.rotation.x = Math.PI / 2 - 0.45;
  lUpper.rotation.y = 0.52;
  const lFore = new THREE.Mesh(new THREE.CylinderGeometry(armR * 0.92, armR * 0.78, 0.27 * spec.armScale, 8), mats.uniform);
  lFore.position.set(-spec.shoulderX * 0.62, -0.03, -0.14);
  lFore.rotation.x = Math.PI / 2 + 0.18;
  lFore.rotation.z = -0.82;
  const lHand = new THREE.Mesh(new THREE.SphereGeometry(armR * 0.86, 8, 6), mats.skin);
  lHand.position.set(0.0, -0.02, -0.25 * spec.weaponScale);

  weaponGroup.add(rUpper, rFore, rHand, lUpper, lFore, lHand);

  enableShadows(root);

  return {
    root,
    baseDisc,
    bodyPivot,
    upperPivot,
    headPivot,
    leftLeg: left.hipPivot,
    leftKnee: left.kneePivot,
    rightLeg: right.hipPivot,
    rightKnee: right.kneePivot,
    weaponGroup,
    style: spec.id,
    finish,
    team,
    classId,
    baseHeight,
    withBase: Boolean(withBase),
    spec,
  };
}

export function setStyledSoldierBase(rig, withBase) {
  if (!rig) return;
  rig.withBase = Boolean(withBase);
  if (rig.baseDisc) rig.baseDisc.visible = rig.withBase;
}

export function animateStyledSoldier(rig, pose = 'idle', time = 0) {
  if (!rig) return;
  const baseY = rig.withBase ? rig.baseHeight : 0;
  const { bodyPivot, upperPivot, headPivot, leftLeg, leftKnee, rightLeg, rightKnee, weaponGroup, spec } = rig;

  // Reset clean neutral transforms
  bodyPivot.position.set(0, baseY, 0);
  bodyPivot.rotation.set(0, 0, 0);
  upperPivot.position.set(0, spec.waistY, 0);
  upperPivot.rotation.set(0, 0, 0);
  headPivot.rotation.set(0, 0, 0);
  leftLeg.position.set(-spec.hipSpread, spec.waistY - 0.02, 0);
  rightLeg.position.set(spec.hipSpread, spec.waistY - 0.02, 0);
  leftLeg.rotation.set(0, 0, 0);
  rightLeg.rotation.set(0, 0, 0);
  leftKnee.rotation.set(0, 0, 0);
  rightKnee.rotation.set(0, 0, 0);
  weaponGroup.position.set(spec.shoulderX * 0.68, spec.torsoH * 0.64, -0.18);
  weaponGroup.rotation.set(0, 0, 0);

  if (pose === 'idle') {
    const breath = Math.sin(time * 2.1) * 0.012;
    upperPivot.position.y += breath;
    upperPivot.rotation.y = -0.18;
    headPivot.rotation.y = 0.18 + Math.sin(time * 0.7) * 0.05;
    leftLeg.rotation.x = 0.10;
    leftKnee.rotation.x = -0.10;
    rightLeg.rotation.x = -0.12;
    rightKnee.rotation.x = -0.06;
    weaponGroup.rotation.x = -0.22 + breath * 0.8;
    weaponGroup.rotation.y = 0.24;
    weaponGroup.position.y -= 0.05;
    return;
  }

  if (pose === 'aim') {
    const sway = Math.sin(time * 1.6) * 0.006;
    upperPivot.rotation.set(0.08, -0.34, 0);
    upperPivot.position.y += sway;
    headPivot.rotation.set(-0.04, 0.32, 0.14);
    leftLeg.rotation.x = 0.20;
    leftKnee.rotation.x = -0.12;
    rightLeg.rotation.x = -0.24;
    rightKnee.rotation.x = -0.08;
    weaponGroup.position.set(spec.shoulderX * 0.44, spec.torsoH * 0.78, -0.22);
    weaponGroup.rotation.set(0.02, 0.34, 0);
    return;
  }

  if (pose === 'run') {
    const t = time * 9.5;
    const s = Math.sin(t);
    const c = Math.cos(t);
    bodyPivot.position.y = baseY - (1 - Math.abs(c)) * 0.055;
    upperPivot.rotation.set(-0.22, s * 0.14, 0);
    headPivot.rotation.set(0.16, -s * 0.12, 0);
    leftLeg.rotation.x = s * 0.68;
    leftKnee.rotation.x = -(Math.max(0, Math.cos(t - 0.35)) * 0.90 + 0.12);
    rightLeg.rotation.x = -s * 0.68;
    rightKnee.rotation.x = -(Math.max(0, Math.cos(t + Math.PI - 0.35)) * 0.90 + 0.12);
    weaponGroup.position.set(spec.shoulderX * 0.66, spec.torsoH * 0.56, -0.16);
    weaponGroup.rotation.set(-0.18 + Math.abs(s) * 0.08, 0.36, -0.16);
    return;
  }

  if (pose === 'crouch') {
    // Lowers helmet crown cleanly below/at the 1.18m sandbag lip so cover silhouettes feel authentic
    const drop = spec.id === 'toy' ? 0.30 : 0.38;
    bodyPivot.position.y = baseY - drop;
    upperPivot.rotation.set(-0.20, -0.28, 0);
    headPivot.rotation.set(0.16, 0.28, 0.08);
    leftLeg.position.z = -0.10;
    leftLeg.rotation.x = 1.05;
    leftKnee.rotation.x = -1.35;
    rightLeg.position.z = 0.06;
    rightLeg.rotation.x = -0.55;
    rightKnee.rotation.x = -1.05;
    weaponGroup.position.set(spec.shoulderX * 0.48, spec.torsoH * 0.72, -0.24);
    weaponGroup.rotation.set(0.02, 0.28, 0);
    return;
  }

  if (pose === 'ko') {
    // Non-gory 3-phase directional collapse (impact buckle -> backward/askew fall -> ground settle -> reset)
    const ss = (a, b, x) => {
      const u = Math.max(0, Math.min(1, (x - a) / Math.max(1e-5, b - a)));
      return u * u * (3 - 2 * u);
    };
    const cycle = time % 4.0;
    const rev = cycle > 3.25 ? (1 - ss(3.25, 3.95, cycle)) : 1;
    const t = Math.min(1.0, cycle) * rev;
    const recoil = ss(0.0, 0.14, t) * (1 - 0.55 * ss(0.28, 0.72, t));
    const buckle = ss(0.02, 0.34, t);
    const fall = ss(0.18, 0.70, t);
    const thud = (t > 0.68 && t < 0.90) ? Math.sin(((t - 0.68) / 0.22) * Math.PI) * 0.045 : 0;
    const settle = ss(0.35, 0.95, t);
    const dir = rig.team === 'blue' ? 1 : -1;
    const bodyRx = (fall - thud) * 1.49;
    const bodyRz = dir * fall * 0.24;
    const pelvisMid = Math.min(spec.waistY, 0.48);
    const pelvisY = (spec.waistY + (pelvisMid - spec.waistY) * buckle) * (1 - fall) + 0.15 * fall + thud * 0.18;
    const cosTilt = Math.cos(bodyRx) * Math.cos(bodyRz);
    bodyPivot.rotation.set(bodyRx, 0, bodyRz);
    bodyPivot.position.set(0, baseY + pelvisY - spec.waistY * cosTilt, 0.34 * ss(0.05, 0.70, t));
    upperPivot.rotation.set(0.34 * recoil * (1 - settle) + 0.06 * settle, -0.18 + dir * 0.22 * fall, 0);
    headPivot.rotation.set(0.40 * recoil * (1 - settle) + 0.18 * settle, dir * 0.46 * settle, dir * 0.20 * settle);
    leftLeg.rotation.x = 0.62 * buckle * (1 - settle) + 0.26 * settle;
    leftKnee.rotation.x = Math.min(-0.02, -1.15 * buckle * (1 - settle) - 0.44 * settle);
    rightLeg.rotation.x = 0.34 * buckle * (1 - settle) + 0.10 * settle;
    rightKnee.rotation.x = Math.min(-0.02, -0.82 * buckle * (1 - settle) - 0.18 * settle);
    weaponGroup.position.set(spec.shoulderX * 0.68 - dir * 0.08 * settle, spec.torsoH * 0.64 - 0.12 * settle, -0.18 + 0.04 * settle);
    weaponGroup.rotation.set(-0.15 - 0.28 * settle, 0.22, dir * 0.48 * settle);
  }
}
