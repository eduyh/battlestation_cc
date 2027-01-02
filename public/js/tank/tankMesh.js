// Procedural WW2 tank 3D models for all 6 tanks (detailed low-poly silhouettes,
// spinning road wheels, scrollable tracks, muzzle flash, hatch & commander)
import * as THREE from 'three';
import { getTankSpec } from '../../games/tank/tankTypes.js';

let _cachedArmorTex = null;
let _cachedArmorBumpTex = null;
let _cachedTrackBaseTex = null;

function canUseCanvas() {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function buildArmorCanvas() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Neutral bright base so material.color drives exact tank tint cleanly
  ctx.fillStyle = '#ececec';
  ctx.fillRect(0, 0, size, size);

  // Subtle rolled-homogeneous-armor micro grain (deterministic LCG)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = 216 + Math.floor(rand() * 36);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Welded armor plate seam lines
  ctx.strokeStyle = 'rgba(58, 58, 56, 0.30)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(4, 4, 248, 120);
  ctx.strokeRect(4, 132, 120, 120);
  ctx.strokeRect(132, 132, 120, 120);

  // Crisp edge highlights along weld beads
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(8, 8); ctx.lineTo(248, 8);
  ctx.moveTo(8, 136); ctx.lineTo(248, 136);
  ctx.stroke();

  // Rivet rows near plate seams
  for (let x = 20; x < 244; x += 26) {
    for (const y of [12, 114, 140]) {
      ctx.fillStyle = 'rgba(48, 48, 45, 0.38)';
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.beginPath();
      ctx.arc(x - 0.8, y - 0.8, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Faint vertical oil/rain weathering streaks
  for (let i = 0; i < 20; i++) {
    const sx = rand() * size;
    const sh = 40 + rand() * 110;
    const sg = ctx.createLinearGradient(0, 0, 0, sh);
    sg.addColorStop(0, 'rgba(62, 58, 48, 0.14)');
    sg.addColorStop(1, 'rgba(62, 58, 48, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sx, 0, 3 + rand() * 6, sh);
  }

  // Subtle lower-edge dust grime
  const grad = ctx.createLinearGradient(0, 176, 0, 256);
  grad.addColorStop(0, 'rgba(130, 120, 95, 0)');
  grad.addColorStop(1, 'rgba(105, 96, 76, 0.24)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 176, 256, 80);
  return canvas;
}

function getArmorTexture() {
  if (_cachedArmorTex) return _cachedArmorTex;
  if (!canUseCanvas()) return null;

  const canvas = buildArmorCanvas();
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if ('SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  _cachedArmorTex = tex;
  return tex;
}

function getArmorBumpTexture() {
  if (_cachedArmorBumpTex) return _cachedArmorBumpTex;
  if (!canUseCanvas()) return null;

  const srcCanvas = buildArmorCanvas();
  const size = srcCanvas.width;
  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d');
  const sctx = srcCanvas.getContext('2d');
  const src = sctx.getImageData(0, 0, size, size);
  const dst = bctx.createImageData(size, size);
  const sd = src.data;
  const dd = dst.data;
  for (let i = 0; i < sd.length; i += 4) {
    const lum = Math.max(0, Math.min(255, Math.round(sd[i] * 0.299 + sd[i + 1] * 0.587 + sd[i + 2] * 0.114)));
    dd[i] = lum;
    dd[i + 1] = lum;
    dd[i + 2] = lum;
    dd[i + 3] = 255;
  }
  bctx.putImageData(dst, 0, 0);

  const tex = new THREE.CanvasTexture(bc);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if ('NoColorSpace' in THREE) tex.colorSpace = THREE.NoColorSpace;
  _cachedArmorBumpTex = tex;
  return tex;
}

function getTrackBaseTexture() {
  if (_cachedTrackBaseTex) return _cachedTrackBaseTex;
  if (!canUseCanvas()) return null;

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#383a3c';
  ctx.fillRect(0, 0, 64, 128);

  // Horizontal steel grouser cleats / track links
  for (let y = 0; y < 128; y += 16) {
    ctx.fillStyle = '#202224';
    ctx.fillRect(0, y, 64, 5);
    ctx.fillStyle = '#5a5c5f';
    ctx.fillRect(2, y + 6, 60, 4);
    ctx.fillStyle = '#434548';
    ctx.fillRect(6, y + 11, 52, 4);
    // Center guide horn gap
    ctx.fillStyle = '#181a1c';
    ctx.fillRect(27, y + 2, 10, 12);
    // Pin ends on outer track edges
    ctx.fillStyle = '#6c6862';
    ctx.fillRect(0, y + 7, 4, 3);
    ctx.fillRect(60, y + 7, 4, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 10);
  if ('SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  _cachedTrackBaseTex = tex;
  return tex;
}

function cloneTrackTexture(repeatY = 10) {
  const base = getTrackBaseTexture();
  if (!base) return null;
  const tex = base.clone();
  tex.needsUpdate = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, repeatY);
  return tex;
}

function makeWheelGroup({ radius, width, tireMat, hubMat, boltMat, spokeCount = 4 }) {
  const g = new THREE.Group();
  g.userData.radius = radius;

  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 10);
  tireGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(tireGeo, tireMat));

  const hubR = radius * 0.72;
  const hubGeo = new THREE.CylinderGeometry(hubR, hubR, width + 0.025, 10);
  hubGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(hubGeo, hubMat));

  // Center axle cap
  const capGeo = new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width + 0.06, 6);
  capGeo.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(capGeo, boltMat));

  // Crossed spoke / lug bars so wheel spin reads clearly
  const barLen = hubR * 1.48;
  const barGeo = new THREE.BoxGeometry(width + 0.045, radius * 0.16, barLen);
  for (let i = 0; i < Math.min(2, Math.floor(spokeCount / 2)); i++) {
    const bar = new THREE.Mesh(barGeo, boltMat);
    bar.rotation.x = (i * Math.PI) / 2;
    g.add(bar);
  }
  return g;
}

function addTrackSegment(parent, xCenter, trackW, thickness, y1, z1, y2, z2, mat) {
  const dy = y2 - y1;
  const dz = z2 - z1;
  const len = Math.hypot(dy, dz);
  if (len < 0.01) return;
  const seg = new THREE.Mesh(new THREE.BoxGeometry(trackW, thickness, len + 0.03), mat);
  seg.position.set(xCenter, (y1 + y2) * 0.5, (z1 + z2) * 0.5);
  seg.rotation.x = Math.atan2(-dy, dz);
  parent.add(seg);
}

function buildTrackLoop(parent, {
  xCenter, trackW, trackH, thickness, zBot, zEnd, endY, endR, mat,
}) {
  const botY = thickness * 0.5;
  const topY = Math.min(trackH - thickness * 0.5, endY + endR + thickness * 0.5);
  const outerZ = zEnd + endR + thickness * 0.45;
  const outerMidY = endY;

  // Bottom ground run between front & rear road wheels
  addTrackSegment(parent, xCenter, trackW, thickness, botY, -zBot, botY, zBot, mat);

  // Top return run between front drive sprocket & rear idler
  addTrackSegment(parent, xCenter, trackW, thickness, topY, -zEnd, topY, zEnd, mat);

  // Front angled lower tension run + upper wrap around drive sprocket
  addTrackSegment(parent, xCenter, trackW, thickness, botY, -zBot, outerMidY, -outerZ, mat);
  addTrackSegment(parent, xCenter, trackW, thickness, outerMidY, -outerZ, topY, -zEnd, mat);

  // Rear angled lower tension run + upper wrap around idler
  addTrackSegment(parent, xCenter, trackW, thickness, botY, zBot, outerMidY, outerZ, mat);
  addTrackSegment(parent, xCenter, trackW, thickness, outerMidY, outerZ, topY, zEnd, mat);
}

function makeMuzzleFlash() {
  const flash = new THREE.Group();
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xffaa33,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Forward burst fins (crossed planes)
  const finGeo = new THREE.ConeGeometry(0.42, 1.85, 6);
  finGeo.rotateX(-Math.PI / 2);
  const cone = new THREE.Mesh(finGeo, outerMat);
  cone.position.z = -0.78;
  flash.add(cone);

  const wingGeo = new THREE.PlaneGeometry(1.55, 0.46);
  for (let i = 0; i < 2; i++) {
    const wing = new THREE.Mesh(wingGeo, outerMat);
    wing.position.z = -0.15;
    wing.rotation.z = (i * Math.PI) / 2;
    flash.add(wing);
  }

  const core = new THREE.Mesh(new THREE.SphereGeometry(0.28, 7, 5), coreMat);
  core.position.z = -0.1;
  flash.add(core);

  flash.userData.noShadow = true;
  flash.traverse((obj) => {
    obj.userData.noShadow = true;
  });
  flash.visible = false;
  return flash;
}

function makeHeadlight(x, y, z, steelMat, lensMat) {
  const g = new THREE.Group();
  g.position.set(x, y, z);

  const housingGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.16, 7);
  housingGeo.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(housingGeo, steelMat));

  const lensGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.03, 7);
  lensGeo.rotateX(Math.PI / 2);
  const lens = new THREE.Mesh(lensGeo, lensMat);
  lens.position.z = -0.08;
  g.add(lens);

  // Brush guard arch
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.04), steelMat);
  guard.position.set(0, 0.04, -0.11);
  g.add(guard);

  return g;
}

function addHullCommonDetails(hullGroup, { bodyW, bodyH, bodyTopY, sz, steelMat, exhaustMat, lensMat, teamBandMat }) {
  // Recessed rear engine louver grilles
  const deckLen = sz.l * 0.27;
  const deckZ = sz.l * 0.30;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.72, 0.09, deckLen), steelMat);
  deck.position.set(0, bodyTopY + 0.03, deckZ);
  hullGroup.add(deck);

  for (let i = -1; i <= 1; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.62, 0.04, 0.11), exhaustMat);
    slat.position.set(0, bodyTopY + 0.08, deckZ + i * 0.26);
    hullGroup.add(slat);
  }

  // Team ID stripe on rear deck
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.66, 0.05, 0.22), teamBandMat);
  stripe.position.set(0, bodyTopY + 0.09, sz.l * 0.41);
  hullGroup.add(stripe);

  // Twin front tow shackles
  for (const side of [-1, 1]) {
    const shackle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.20), steelMat);
    shackle.position.set(side * bodyW * 0.32, bodyTopY - bodyH * 0.56, -sz.l * 0.48);
    hullGroup.add(shackle);

    const rearHook = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.12, 0.16), steelMat);
    rearHook.position.set(side * bodyW * 0.30, bodyTopY - bodyH * 0.42, sz.l * 0.47);
    hullGroup.add(rearHook);
  }

  // Front twin headlights
  for (const side of [-1, 1]) {
    hullGroup.add(makeHeadlight(side * (bodyW * 0.42), bodyTopY + 0.08, -sz.l * 0.38, steelMat, lensMat));
  }
}

export function createTankMesh(tankType, team = 'blue') {
  const spec = getTankSpec(tankType);
  const sz = spec.size;
  const id = spec.id;
  const root = new THREE.Group();

  const armorTex = getArmorTexture();
  const armorBump = getArmorBumpTexture();
  const hullMat = new THREE.MeshStandardMaterial({
    color: spec.hullColor,
    map: armorTex || undefined,
    bumpMap: armorBump || undefined,
    bumpScale: 0.025,
    roughness: 0.72,
    metalness: 0.28,
  });
  const turretMat = new THREE.MeshStandardMaterial({
    color: spec.turretColor,
    map: armorTex || undefined,
    bumpMap: armorBump || undefined,
    bumpScale: 0.025,
    roughness: 0.70,
    metalness: 0.30,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x32363b,
    roughness: 0.42,
    metalness: 0.74,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1d1f21,
    roughness: 0.94,
    metalness: 0.05,
  });
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x4b382d,
    roughness: 0.88,
    metalness: 0.35,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xffe8b0,
    emissive: 0x554422,
    roughness: 0.3,
    metalness: 0.1,
  });
  const fuelDrumMat = new THREE.MeshStandardMaterial({
    color: spec.hullColor,
    roughness: 0.78,
    metalness: 0.28,
  });
  const teamBandMat = new THREE.MeshBasicMaterial({
    color: team === 'red' ? 0xe05548 : 0x4ca3ff,
  });

  // Independent track materials so left/right track cleats scroll separately
  const trackRepeat = id === 'churchill' ? 14 : (id === 'panther' || id === 'elefant') ? 13 : (id === 'tiger1' || id === 'kv2' || id === 'chito') ? 12 : id === 'matilda2' ? 11 : id === 'pz2l' ? 8 : 10;
  const leftTrackMat = new THREE.MeshStandardMaterial({
    color: 0x2c2e30,
    map: cloneTrackTexture(trackRepeat) || undefined,
    roughness: 0.90,
    metalness: 0.28,
  });
  const rightTrackMat = new THREE.MeshStandardMaterial({
    color: 0x2c2e30,
    map: cloneTrackTexture(trackRepeat) || undefined,
    roughness: 0.90,
    metalness: 0.28,
  });

  const leftWheels = [];
  const rightWheels = [];

  // Hull group (tracks, road wheels, fenders, body, stowage, exhausts)
  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  const trackH = id === 'churchill' ? sz.h * 0.84 : id === 'matilda2' ? sz.h * 0.72 : sz.h * 0.56;
  const bodyH = sz.h * 0.55;
  const trackOffsetX = (sz.w - sz.trackW) * 0.5;
  const trackLen = sz.l * 0.92;
  const trackThick = (id === 'tiger1' || id === 'kv2' || id === 'elefant') ? 0.12 : id === 'panther' ? 0.115 : 0.095;

  // Suspension profiles per tank
  const wheelCfg = {
    sherman:   { count: 6, r: trackH * 0.28, rollers: 3, interleave: false },
    m4a1:      { count: 6, r: trackH * 0.28, rollers: 3, interleave: false },
    t34_85:    { count: 5, r: trackH * 0.37, rollers: 0, interleave: false },
    pz4h:      { count: 8, r: trackH * 0.22, rollers: 4, interleave: false },
    tiger1:    { count: 6, r: trackH * 0.38, rollers: 0, interleave: true },
    churchill: { count: 9, r: trackH * 0.15, rollers: 0, interleave: false },
    chiha_kai: { count: 6, r: trackH * 0.24, rollers: 3, interleave: false },
    stug3g:    { count: 6, r: trackH * 0.25, rollers: 3, interleave: false },
    su100:     { count: 5, r: trackH * 0.37, rollers: 0, interleave: false },
    kv2:       { count: 6, r: trackH * 0.26, rollers: 3, interleave: false },
    pz2l:      { count: 5, r: trackH * 0.36, rollers: 0, interleave: true },
    matilda2:  { count: 8, r: trackH * 0.14, rollers: 0, interleave: false },
    chito:     { count: 7, r: trackH * 0.24, rollers: 3, interleave: false },
    honi3:     { count: 6, r: trackH * 0.24, rollers: 3, interleave: false },
    panther:   { count: 8, r: trackH * 0.38, rollers: 0, interleave: true },
    elefant:   { count: 6, r: trackH * 0.34, rollers: 0, interleave: false },
  }[id] || { count: 5, r: trackH * 0.30, rollers: 2, interleave: false };

  for (const side of [-1, 1]) {
    const xBase = side * trackOffsetX;
    const tMat = side === -1 ? leftTrackMat : rightTrackMat;
    const wList = side === -1 ? leftWheels : rightWheels;

    const endR = Math.min(trackH * 0.30, wheelCfg.r * 1.08);
    const endY = trackH * 0.58;
    const zEnd = trackLen * 0.41;
    const span = trackLen * 0.68;
    const zBot = span * 0.5 + wheelCfg.r * 0.32;

    buildTrackLoop(hullGroup, {
      xCenter: xBase,
      trackW: sz.trackW,
      trackH,
      thickness: trackThick,
      zBot,
      zEnd,
      endY,
      endR,
      mat: tMat,
    });

    // Raised front drive sprocket & rear idler wheel
    const frontSprocket = makeWheelGroup({
      radius: endR, width: sz.trackW * 0.88, tireMat: steelMat, hubMat: hullMat, boltMat: steelMat, spokeCount: 4,
    });
    frontSprocket.position.set(xBase, endY, -zEnd);
    hullGroup.add(frontSprocket);
    wList.push(frontSprocket);

    const rearIdler = makeWheelGroup({
      radius: endR * 0.94, width: sz.trackW * 0.84, tireMat: steelMat, hubMat: hullMat, boltMat: steelMat, spokeCount: 4,
    });
    rearIdler.position.set(xBase, endY, zEnd);
    hullGroup.add(rearIdler);
    wList.push(rearIdler);

    // Road wheels
    for (let i = 0; i < wheelCfg.count; i++) {
      const zPos = -span * 0.5 + (i / Math.max(1, wheelCfg.count - 1)) * span;
      const xOff = wheelCfg.interleave ? (i % 2 === 0 ? -0.07 : 0.07) * side : 0;
      const wheelW = wheelCfg.interleave ? sz.trackW * 0.72 : sz.trackW * 0.82;
      const wGroup = makeWheelGroup({
        radius: wheelCfg.r,
        width: wheelW,
        tireMat: id === 'tiger1' ? steelMat : rubberMat,
        hubMat: hullMat,
        boltMat: steelMat,
        spokeCount: 4,
      });
      wGroup.position.set(xBase + xOff, trackThick + wheelCfg.r * 0.96, zPos);
      hullGroup.add(wGroup);
      wList.push(wGroup);
    }

    // Small return rollers
    if (wheelCfg.rollers > 0) {
      const rr = trackH * 0.11;
      for (let i = 0; i < wheelCfg.rollers; i++) {
        const zPos = -span * 0.36 + (i / Math.max(1, wheelCfg.rollers - 1)) * span * 0.72;
        const rGroup = makeWheelGroup({
          radius: rr, width: sz.trackW * 0.62, tireMat: steelMat, hubMat: steelMat, boltMat: rubberMat, spokeCount: 2,
        });
        rGroup.position.set(xBase, trackH - trackThick - rr * 0.92, zPos);
        hullGroup.add(rGroup);
        wList.push(rGroup);
      }
    }

    // Fenders / side sponsons (flush with track width and length)
    if (id === 'churchill') {
      // Full-height enveloping armored track sponsons with side escape hatch doors
      const sponson = new THREE.Mesh(
        new THREE.BoxGeometry(0.10, trackH * 0.74, trackLen * 0.88),
        hullMat
      );
      sponson.position.set(side * (trackOffsetX + sz.trackW * 0.5 + 0.02), trackH * 0.58, 0);
      hullGroup.add(sponson);

      const topGuard = new THREE.Mesh(
        new THREE.BoxGeometry(sz.trackW + 0.06, 0.08, trackLen * 0.94),
        hullMat
      );
      topGuard.position.set(xBase, trackH + 0.04, 0);
      hullGroup.add(topGuard);

      // Iconic side escape door hatch
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.58, 0.76), steelMat);
      door.position.set(side * (trackOffsetX + sz.trackW * 0.5 + 0.03), trackH * 0.56, -0.35);
      hullGroup.add(door);
    } else if (id === 'matilda2') {
      // Iconic Matilda II full-length armored side skirts with 4 mud-chute cutouts
      const skirtX = side * (trackOffsetX + sz.trackW * 0.5 + 0.025);
      const skirt = new THREE.Mesh(
        new THREE.BoxGeometry(0.10, trackH * 0.76, trackLen * 0.90),
        hullMat
      );
      skirt.position.set(skirtX, trackH * 0.56, 0);
      hullGroup.add(skirt);

      const topGuard = new THREE.Mesh(
        new THREE.BoxGeometry(sz.trackW + 0.08, 0.08, trackLen * 0.94),
        hullMat
      );
      topGuard.position.set(xBase, trackH + 0.04, 0);
      hullGroup.add(topGuard);

      for (let i = 0; i < 4; i++) {
        const mz = -trackLen * 0.30 + i * (trackLen * 0.20);
        const chute = new THREE.Mesh(new THREE.BoxGeometry(0.115, trackH * 0.28, 0.42), rubberMat);
        chute.position.set(skirtX, trackH * 0.40, mz);
        hullGroup.add(chute);
      }
    } else {
      const fenderY = trackH + 0.035;
      const fender = new THREE.Mesh(
        new THREE.BoxGeometry(sz.trackW + 0.04, 0.055, trackLen * 0.92),
        hullMat
      );
      fender.position.set(xBase, fenderY, 0);
      hullGroup.add(fender);
    }
  }

  // Main upper hull body
  const bodyW = id === 'churchill' ? sz.w - sz.trackW * 1.32 : (id === 'tiger1' || id === 'kv2' || id === 'elefant') ? sz.w - 0.10 : id === 'panther' ? sz.w - 0.12 : id === 'matilda2' ? sz.w - sz.trackW * 1.24 : sz.w - sz.trackW * 0.44;
  const bodyY = id === 'churchill' ? sz.h * 0.52 : id === 'matilda2' ? sz.h * 0.54 : trackH * 0.85 + bodyH * 0.25;
  const bodyTopY = bodyY + bodyH * 0.5;
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, sz.l * 0.90), hullMat);
  bodyMesh.position.set(0, bodyY, 0.04);
  hullGroup.add(bodyMesh);

  // Sloped upper & lower front glacis plates (V-nose silhouette)
  const slopeRad = ((spec.armor.frontSlopeDeg || 15) * Math.PI) / 180;
  const upperGlacis = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.98, bodyH * 0.78, 0.46), hullMat);
  upperGlacis.position.set(0, bodyY + bodyH * 0.12, -sz.l * 0.43);
  upperGlacis.rotation.x = slopeRad * 0.78;
  hullGroup.add(upperGlacis);

  const lowerGlacis = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.96, bodyH * 0.48, 0.34), hullMat);
  lowerGlacis.position.set(0, bodyY - bodyH * 0.28, -sz.l * 0.46);
  lowerGlacis.rotation.x = -0.58;
  hullGroup.add(lowerGlacis);

  // Shared bow MG mount + stub barrel & driver vision hood
  const bowSide = (id === 'chiha_kai' || id === 'chito') ? -1 : 1;
  if (!['stug3g', 'su100', 'honi3', 'matilda2', 'pz2l', 'elefant'].includes(id)) {
    const bowMount = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 6), steelMat);
    bowMount.position.set(bowSide * bodyW * 0.26, bodyY + bodyH * 0.06, -sz.l * 0.46);
    hullGroup.add(bowMount);
    const bowMgGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.38, 6);
    bowMgGeo.rotateX(Math.PI / 2);
    const bowMg = new THREE.Mesh(bowMgGeo, steelMat);
    bowMg.position.set(bowSide * bodyW * 0.26, bodyY + bodyH * 0.06, -sz.l * 0.49);
    hullGroup.add(bowMg);
  }

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.18), steelMat);
  visor.position.set(-bowSide * bodyW * 0.24, bodyY + bodyH * 0.18, -sz.l * 0.45);
  hullGroup.add(visor);

  // Shared rear deck, tow shackles & headlights
  addHullCommonDetails(hullGroup, { bodyW, bodyH, bodyTopY, sz, steelMat, exhaustMat, lensMat, teamBandMat });

  // ----- Hull tank-specific signature details -----
  if (id === 'sherman') {
    // Rounded cast transmission nose housing across lower front
    const noseGeo = new THREE.CylinderGeometry(0.36, 0.36, bodyW * 0.94, 10);
    noseGeo.rotateZ(Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, hullMat);
    nose.position.set(0, bodyY - bodyH * 0.26, -sz.l * 0.46);
    hullGroup.add(nose);

    // Twin rear angled exhaust deflectors
    for (const side of [-1, 1]) {
      const ex = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 0.24), exhaustMat);
      ex.position.set(side * bodyW * 0.26, bodyTopY - 0.12, sz.l * 0.48);
      ex.rotation.x = 0.45;
      hullGroup.add(ex);
    }

    // Side hull stowage boxes
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.30, 0.95), steelMat);
    box.position.set(bodyW * 0.56, bodyTopY + 0.08, 0.65);
    hullGroup.add(box);
  } else if (id === 'm4a1') {
    // Rounded cast transmission nose housing across lower front
    const noseGeo = new THREE.CylinderGeometry(0.35, 0.35, bodyW * 0.92, 10);
    noseGeo.rotateZ(Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, hullMat);
    nose.position.set(0, bodyY - bodyH * 0.26, -sz.l * 0.46);
    hullGroup.add(nose);

    // Signature M4A1 rounded cast upper hull shoulders
    const shoulderGeo = new THREE.CylinderGeometry(0.22, 0.22, sz.l * 0.86, 8);
    shoulderGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(shoulderGeo, hullMat);
      shoulder.position.set(side * (bodyW * 0.48), bodyTopY - 0.14, 0.02);
      hullGroup.add(shoulder);
      const ex = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, 0.22), exhaustMat);
      ex.position.set(side * bodyW * 0.26, bodyTopY - 0.12, sz.l * 0.48);
      ex.rotation.x = 0.45;
      hullGroup.add(ex);
    }
  } else if (id === 't34_85') {
    // Twin horizontal cylindrical external diesel fuel drums on each rear hull side
    const drumGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.92, 9);
    drumGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (const zOff of [0.35, 1.48]) {
        const drum = new THREE.Mesh(drumGeo, fuelDrumMat);
        drum.position.set(side * (bodyW * 0.5 + 0.24), bodyTopY - 0.05, zOff);
        hullGroup.add(drum);
        // Steel mounting strap
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.06), steelMat);
        strap.position.set(side * (bodyW * 0.5 + 0.24), bodyTopY - 0.05, zOff);
        hullGroup.add(strap);
      }
    }
    // Rear sloped armored plate + twin angled exhaust stubs
    for (const side of [-1, 1]) {
      const exGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.42, 7);
      exGeo.rotateX(Math.PI * 0.4);
      const ex = new THREE.Mesh(exGeo, exhaustMat);
      ex.position.set(side * bodyW * 0.22, bodyTopY - 0.16, sz.l * 0.49);
      hullGroup.add(ex);
    }
  } else if (id === 'pz4h') {
    // Segmented Schürzen spaced side skirts (4 plates per side + mounting rail)
    const skirtPlates = 4;
    const plateLen = (sz.l * 0.86) / skirtPlates - 0.07;
    for (const side of [-1, 1]) {
      const sx = side * (trackOffsetX + sz.trackW * 0.5 + 0.04);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, sz.l * 0.84), steelMat);
      rail.position.set(sx - side * 0.05, trackH + 0.36, 0);
      hullGroup.add(rail);
      for (let i = 0; i < skirtPlates; i++) {
        const pz = -sz.l * 0.32 + i * (plateLen + 0.07);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.72, plateLen), hullMat);
        plate.position.set(sx, trackH * 0.96, pz);
        hullGroup.add(plate);
      }
    }
    // Spare track strip bolted across lower front nose
    const spare = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.76, 0.20, 0.10), leftTrackMat);
    spare.position.set(0, bodyY - bodyH * 0.28, -sz.l * 0.49);
    hullGroup.add(spare);

    // Rear horizontal cylindrical muffler
    const muffGeo = new THREE.CylinderGeometry(0.13, 0.13, bodyW * 0.62, 8);
    muffGeo.rotateZ(Math.PI / 2);
    const muff = new THREE.Mesh(muffGeo, exhaustMat);
    muff.position.set(0, bodyY - 0.10, sz.l * 0.49);
    hullGroup.add(muff);
  } else if (id === 'tiger1') {
    // Wide armored vertical front visor plate + spare tracks
    const visorPlate = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.96, 0.50, 0.18), hullMat);
    visorPlate.position.set(0, bodyTopY - 0.24, -sz.l * 0.45);
    hullGroup.add(visorPlate);
    const spare = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.72, 0.18, 0.10), leftTrackMat);
    spare.position.set(0, bodyY - bodyH * 0.26, -sz.l * 0.50);
    hullGroup.add(spare);

    // Iconic twin vertical rear exhaust stacks with heat shields
    const stackGeo = new THREE.CylinderGeometry(0.13, 0.14, 0.92, 8);
    for (const side of [-1, 1]) {
      const stack = new THREE.Mesh(stackGeo, exhaustMat);
      stack.position.set(side * 0.42, bodyY + 0.16, sz.l * 0.49);
      hullGroup.add(stack);
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.76, 0.12), hullMat);
      shield.position.set(side * 0.42, bodyY + 0.14, sz.l * 0.55);
      hullGroup.add(shield);
      // Twin Feifel air filter canisters on rear hull corners
      const feifel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.52, 8), steelMat);
      feifel.position.set(side * (bodyW * 0.34), bodyTopY - 0.08, sz.l * 0.44);
      hullGroup.add(feifel);
    }
  } else if (id === 'churchill') {
    // Boxy rear exhaust shroud
    const exBox = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.68, 0.36, 0.36), exhaustMat);
    exBox.position.set(0, bodyY + 0.04, sz.l * 0.49);
    hullGroup.add(exBox);
  } else if (id === 'chiha_kai') {
    // Twin cylindrical mufflers with heat covers along upper rear fenders
    const muffGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.05, 8);
    muffGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const muff = new THREE.Mesh(muffGeo, exhaustMat);
      muff.position.set(side * (trackOffsetX + 0.05), trackH + 0.18, sz.l * 0.24);
      hullGroup.add(muff);
      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 1.08), steelMat);
      cover.position.set(side * (trackOffsetX + 0.05), trackH + 0.25, sz.l * 0.24);
      hullGroup.add(cover);
    }
  } else if (id === 'stug3g') {
    // 4-plate Schürzen spaced side skirts + front spare track links + rear muffler
    const skirtPlates = 4;
    const plateLen = (sz.l * 0.86) / skirtPlates - 0.07;
    for (const side of [-1, 1]) {
      const sx = side * (trackOffsetX + sz.trackW * 0.5 + 0.04);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, sz.l * 0.84), steelMat);
      rail.position.set(sx - side * 0.05, trackH + 0.30, 0);
      hullGroup.add(rail);
      for (let i = 0; i < skirtPlates; i++) {
        const pz = -sz.l * 0.32 + i * (plateLen + 0.07);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.66, plateLen), hullMat);
        plate.position.set(sx, trackH * 0.96, pz);
        hullGroup.add(plate);
      }
    }
    const spare = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.78, 0.18, 0.10), leftTrackMat);
    spare.position.set(0, bodyY - bodyH * 0.26, -sz.l * 0.49);
    hullGroup.add(spare);
    const muffGeo = new THREE.CylinderGeometry(0.12, 0.12, bodyW * 0.60, 8);
    muffGeo.rotateZ(Math.PI / 2);
    const muff = new THREE.Mesh(muffGeo, exhaustMat);
    muff.position.set(0, bodyY - 0.08, sz.l * 0.49);
    hullGroup.add(muff);
  } else if (id === 'su100') {
    // Twin external cylindrical diesel fuel drums on each rear hull side + exhaust stubs
    const drumGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.92, 9);
    drumGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (const zOff of [0.55, 1.62]) {
        const drum = new THREE.Mesh(drumGeo, fuelDrumMat);
        drum.position.set(side * (bodyW * 0.5 + 0.22), bodyTopY - 0.06, zOff);
        hullGroup.add(drum);
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.06), steelMat);
        strap.position.set(side * (bodyW * 0.5 + 0.22), bodyTopY - 0.06, zOff);
        hullGroup.add(strap);
      }
      const exGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.42, 7);
      exGeo.rotateX(Math.PI * 0.4);
      const ex = new THREE.Mesh(exGeo, exhaustMat);
      ex.position.set(side * bodyW * 0.22, bodyTopY - 0.16, sz.l * 0.49);
      hullGroup.add(ex);
    }
  } else if (id === 'kv2') {
    // Heavy KV rear engine deck vents, exhaust pipes & fender stowage boxes
    for (const side of [-1, 1]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 1.35), steelMat);
      box.position.set(side * (trackOffsetX + 0.04), trackH + 0.20, 0.55);
      hullGroup.add(box);
      const pipeGeo = new THREE.CylinderGeometry(0.09, 0.10, 0.65, 8);
      pipeGeo.rotateX(Math.PI * 0.42);
      const pipe = new THREE.Mesh(pipeGeo, exhaustMat);
      pipe.position.set(side * (bodyW * 0.28), bodyTopY + 0.06, sz.l * 0.32);
      hullGroup.add(pipe);
    }
    const rearGrille = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.78, 0.10, 0.95), rubberMat);
    rearGrille.position.set(0, bodyTopY + 0.05, sz.l * 0.28);
    hullGroup.add(rearGrille);
  } else if (id === 'pz2l') {
    // Compact recon hull rear horizontal muffler & stowage bin
    const muffGeo = new THREE.CylinderGeometry(0.10, 0.10, bodyW * 0.68, 8);
    muffGeo.rotateZ(Math.PI / 2);
    const muff = new THREE.Mesh(muffGeo, exhaustMat);
    muff.position.set(0, bodyY - 0.05, sz.l * 0.49);
    hullGroup.add(muff);
    const bin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.72), steelMat);
    bin.position.set(-bodyW * 0.50, trackH + 0.14, 0.45);
    hullGroup.add(bin);
  } else if (id === 'matilda2') {
    // Boxy rear stowage crate & dual vertical exhaust pipes
    const crate = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.68, 0.32, 0.42), steelMat);
    crate.position.set(0, bodyTopY + 0.04, sz.l * 0.46);
    hullGroup.add(crate);
    for (const side of [-1, 1]) {
      const ex = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.85), exhaustMat);
      ex.position.set(side * (trackOffsetX - 0.04), trackH + 0.12, sz.l * 0.28);
      hullGroup.add(ex);
    }
  } else if (id === 'chito' || id === 'honi3') {
    // Japanese twin cylindrical mufflers with heat covers along upper rear fenders
    const muffGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.15, 8);
    muffGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const muff = new THREE.Mesh(muffGeo, exhaustMat);
      muff.position.set(side * (trackOffsetX + 0.04), trackH + 0.18, sz.l * 0.24);
      hullGroup.add(muff);
      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 1.18), steelMat);
      cover.position.set(side * (trackOffsetX + 0.04), trackH + 0.25, sz.l * 0.24);
      hullGroup.add(cover);
    }
  } else if (id === 'panther') {
    // Lower 4-plate Schürzen skirts, twin vertical rear exhaust pipes, stowage boxes & spare tracks
    const skirtPlates = 4;
    const plateLen = (sz.l * 0.84) / skirtPlates - 0.07;
    for (const side of [-1, 1]) {
      const sx = side * (trackOffsetX + sz.trackW * 0.5 + 0.04);
      for (let i = 0; i < skirtPlates; i++) {
        const pz = -sz.l * 0.31 + i * (plateLen + 0.07);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.54, plateLen), hullMat);
        plate.position.set(sx, trackH * 0.90, pz);
        hullGroup.add(plate);
      }
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.10, 0.88, 8), exhaustMat);
      stack.position.set(side * 0.34, bodyY + 0.18, sz.l * 0.48);
      hullGroup.add(stack);
      const bin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.58), steelMat);
      bin.position.set(side * (bodyW * 0.36), bodyY + 0.10, sz.l * 0.46);
      hullGroup.add(bin);
      const spare = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.28, 1.25), leftTrackMat);
      spare.position.set(side * (bodyW * 0.51), bodyTopY + 0.02, 0.72);
      hullGroup.add(spare);
    }
  } else if (id === 'elefant') {
    // Thick bolted 200mm stepped front armor plate + mid-hull engine louver vents + spare tracks
    const boltPlate = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.98, bodyH * 0.62, 0.24), hullMat);
    boltPlate.position.set(0, bodyY + bodyH * 0.16, -sz.l * 0.44);
    hullGroup.add(boltPlate);
    const lowerPlate = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.96, bodyH * 0.42, 0.22), hullMat);
    lowerPlate.position.set(0, bodyY - bodyH * 0.28, -sz.l * 0.46);
    hullGroup.add(lowerPlate);
    const midDeck = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.78, 0.10, 1.65), rubberMat);
    midDeck.position.set(0, bodyTopY + 0.04, -0.75);
    hullGroup.add(midDeck);
    for (const side of [-1, 1]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.95), steelMat);
      box.position.set(side * (trackOffsetX + 0.02), trackH + 0.16, -0.85);
      hullGroup.add(box);
    }
    const spare = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.74, 0.20, 0.12), leftTrackMat);
    spare.position.set(0, bodyY - bodyH * 0.26, -sz.l * 0.52);
    hullGroup.add(spare);
  }

  // ===== Casemate superstructure (fixed to hull) OR rotating turret =====
  const isCasemate = Boolean(spec.casemateYawLimitDeg);
  const turretOffsetMap = {
    sherman: -0.15,
    m4a1: -0.15,
    t34_85: -0.45,
    chiha_kai: -0.10,
    stug3g: -0.15,
    su100: -0.65,
    honi3: 0.10,
    kv2: -0.10,
    panther: -0.10,
    elefant: 1.35,
    chito: -0.05,
    pz2l: -0.15,
    matilda2: -0.20,
  };
  const turretOffsetZ = turretOffsetMap[id] ?? 0;
  const turretGroup = new THREE.Group();
  let gunPivot;
  let cupolaParent = turretGroup;
  let cupolaPos = [id === 'chiha_kai' ? 0.25 : -0.32, sz.turretH, 0.20];

  if (isCasemate) {
    // Fixed casemate superstructure sits directly on hullGroup
    const casemateGroup = new THREE.Group();
    casemateGroup.position.set(0, sz.h * 0.96, turretOffsetZ);
    hullGroup.add(casemateGroup);
    cupolaParent = casemateGroup;

    let casemateGunZ = -sz.turretL * 0.48;
    if (id === 'stug3g') {
      // Low boxy StuG III G fighting compartment with sloped front/cheek armor
      const main = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW, sz.turretH, sz.turretL * 0.88), turretMat);
      main.position.y = sz.turretH * 0.5;
      casemateGroup.add(main);
      const frontSlope = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.96, sz.turretH * 1.05, 0.28), turretMat);
      frontSlope.position.set(0, sz.turretH * 0.48, -sz.turretL * 0.44);
      frontSlope.rotation.x = 0.26;
      casemateGroup.add(frontSlope);
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.18, sz.turretH * 0.92, sz.turretL * 0.72), hullMat);
        cheek.position.set(side * (sz.turretW * 0.50 + 0.04), sz.turretH * 0.46, 0.04);
        cheek.rotation.z = side * 0.22;
        casemateGroup.add(cheek);
      }
      const rack = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.70, 0.22, 0.42), steelMat);
      rack.position.set(0, sz.turretH + 0.08, sz.turretL * 0.28);
      casemateGroup.add(rack);
      casemateGunZ = -sz.turretL * 0.46;
      cupolaPos = [-0.42, sz.turretH, 0.12];
    } else if (id === 'su100') {
      // Iconic SU-100 heavily sloped forward-mounted fighting compartment
      const main = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW, sz.turretH, sz.turretL * 0.78), turretMat);
      main.position.set(0, sz.turretH * 0.5, 0.22);
      casemateGroup.add(main);
      const glacis = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.98, sz.turretH * 1.28, 0.36), turretMat);
      glacis.position.set(0, sz.turretH * 0.46, -sz.turretL * 0.28);
      glacis.rotation.x = 0.78;
      casemateGroup.add(glacis);
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.14, sz.turretH * 1.05, sz.turretL * 0.80), turretMat);
        cheek.position.set(side * (sz.turretW * 0.49), sz.turretH * 0.50, 0.18);
        cheek.rotation.z = side * 0.24;
        casemateGroup.add(cheek);
      }
      casemateGunZ = -sz.turretL * 0.44;
      cupolaPos = [0.58, sz.turretH, 0.22];
    } else if (id === 'elefant') {
      // Towering rear-mounted Elefant boxy sloped 200mm casemate
      const main = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW, sz.turretH, sz.turretL * 0.88), turretMat);
      main.position.y = sz.turretH * 0.5;
      casemateGroup.add(main);
      const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.96, sz.turretH * 1.06, 0.34), turretMat);
      frontPlate.position.set(0, sz.turretH * 0.50, -sz.turretL * 0.42);
      frontPlate.rotation.x = 0.42;
      casemateGroup.add(frontPlate);
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.16, sz.turretH * 1.02, sz.turretL * 0.82), hullMat);
        cheek.position.set(side * (sz.turretW * 0.50), sz.turretH * 0.50, 0.02);
        cheek.rotation.z = side * 0.18;
        casemateGroup.add(cheek);
      }
      const rearDoor = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.10, 10), steelMat);
      rearDoor.rotation.x = Math.PI / 2;
      rearDoor.position.set(0, sz.turretH * 0.48, sz.turretL * 0.46);
      casemateGroup.add(rearDoor);
      casemateGunZ = -sz.turretL * 0.46;
      cupolaPos = [-0.58, sz.turretH, -0.45];
    } else {
      // Ho-Ni III heptagonal enclosed casemate on Chi-Ha chassis
      const main = new THREE.Mesh(new THREE.CylinderGeometry(sz.turretW * 0.45, sz.turretW * 0.56, sz.turretH, 7), turretMat);
      main.position.y = sz.turretH * 0.5;
      main.scale.set(0.96, 1.0, sz.turretL / sz.turretW);
      casemateGroup.add(main);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.84, 0.08, sz.turretL * 0.86), turretMat);
      roof.position.set(0, sz.turretH - 0.02, 0.02);
      casemateGroup.add(roof);
      casemateGunZ = -sz.turretL * 0.46;
      cupolaPos = [0.34, sz.turretH, 0.22];
    }

    // Slender whip antenna fixed to casemate roof
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 1.55, 5), steelMat);
    ant.position.set(sz.turretW * 0.36, sz.turretH + 0.72, sz.turretL * 0.28);
    ant.rotation.x = 0.08;
    casemateGroup.add(ant);

    // Mount rotating turretGroup right at the casemate gun aperture (yaw limited by TankWorld)
    turretGroup.position.set(0, sz.h * 0.96 + sz.turretH * 0.48, turretOffsetZ + casemateGunZ);
    root.add(turretGroup);
    gunPivot = new THREE.Group();
    gunPivot.position.set(0, 0, 0);
    turretGroup.add(gunPivot);

    if (id === 'stug3g') {
      // Cast rounded Saukopf (pig's head) mantlet
      const sauGeo = new THREE.CylinderGeometry(0.24, 0.38, 0.58, 10);
      sauGeo.rotateX(Math.PI / 2);
      const sau = new THREE.Mesh(sauGeo, turretMat);
      sau.position.z = -0.14;
      gunPivot.add(sau);
    } else if (id === 'su100') {
      // Large hemispherical cast armored mantlet
      const mant = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8), turretMat);
      mant.scale.set(1.22, 0.88, 0.82);
      mant.position.z = -0.10;
      gunPivot.add(mant);
    } else if (id === 'elefant') {
      // Heavy square bolted Elefant mantlet collar
      const mant = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.46, sz.turretH * 0.52, 0.48), steelMat);
      mant.position.z = -0.14;
      gunPivot.add(mant);
    } else {
      // Angular bolted Ho-Ni III gun shield
      const shield = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.52, sz.turretH * 0.72, 0.32), steelMat);
      shield.position.z = -0.06;
      gunPivot.add(shield);
    }
  } else {
    turretGroup.position.set(0, sz.h * 0.96, turretOffsetZ);
    root.add(turretGroup);

  if (id === 'sherman') {
    // Rounded cast oval turret + rear bustle overhang
    const main = new THREE.Mesh(
      new THREE.CylinderGeometry(sz.turretW * 0.46, sz.turretW * 0.54, sz.turretH, 10),
      turretMat
    );
    main.position.y = sz.turretH * 0.5;
    main.scale.set(1.0, 1.0, sz.turretL / sz.turretW);
    turretGroup.add(main);

    const bustle = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.74, sz.turretH * 0.72, 0.72), turretMat);
    bustle.position.set(0, sz.turretH * 0.56, sz.turretL * 0.34);
    turretGroup.add(bustle);

    const rack = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.68, 0.26, 0.34), steelMat);
    rack.position.set(0, sz.turretH * 0.42, sz.turretL * 0.58);
    turretGroup.add(rack);
  } else if (id === 'm4a1') {
    // Compact rounded cast 75mm turret with smaller rear bustle
    const main = new THREE.Mesh(
      new THREE.CylinderGeometry(sz.turretW * 0.44, sz.turretW * 0.54, sz.turretH, 10),
      turretMat
    );
    main.position.y = sz.turretH * 0.5;
    main.scale.set(0.98, 1.0, sz.turretL / sz.turretW);
    turretGroup.add(main);

    const bustle = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.64, sz.turretH * 0.62, 0.46), turretMat);
    bustle.position.set(0, sz.turretH * 0.52, sz.turretL * 0.34);
    turretGroup.add(bustle);
  } else if (id === 't34_85') {
    // Large rounded cast 85mm turret + pronounced rear bustle + twin roof vents
    const main = new THREE.Mesh(
      new THREE.CylinderGeometry(sz.turretW * 0.46, sz.turretW * 0.55, sz.turretH, 10),
      turretMat
    );
    main.position.y = sz.turretH * 0.5;
    main.scale.set(1.0, 1.0, sz.turretL / sz.turretW);
    turretGroup.add(main);

    const bustle = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.66, sz.turretH * 0.66, 0.85), turretMat);
    bustle.position.set(0, sz.turretH * 0.55, sz.turretL * 0.34);
    turretGroup.add(bustle);

    for (const side of [-1, 1]) {
      const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.12, 8), steelMat);
      vent.position.set(side * 0.34, sz.turretH + 0.05, 0.58);
      turretGroup.add(vent);
    }
  } else if (id === 'pz4h') {
    // Boxy chamfered turret + Rommelkiste rear stowage bin + wrap-around Schürzen collar
    const main = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW, sz.turretH, sz.turretL * 0.88), turretMat);
    main.position.y = sz.turretH * 0.5;
    turretGroup.add(main);

    const bin = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.72, sz.turretH * 0.66, 0.48), turretMat);
    bin.position.set(0, sz.turretH * 0.48, sz.turretL * 0.56);
    turretGroup.add(bin);

    // Spaced turret Schürzen collar
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.05, sz.turretH * 0.86, sz.turretL * 1.12), turretMat);
      skirt.position.set(side * (sz.turretW * 0.5 + 0.18), sz.turretH * 0.46, 0.16);
      turretGroup.add(skirt);
    }
    const rearSkirt = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW + 0.41, sz.turretH * 0.84, 0.05), turretMat);
    rearSkirt.position.set(0, sz.turretH * 0.46, sz.turretL * 0.72);
    turretGroup.add(rearSkirt);
  } else if (id === 'tiger1') {
    // Iconic Tiger I horseshoe turret (rounded rear drum + flat forward cheeks + rear stowage bin)
    const rearDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(sz.turretW * 0.49, sz.turretW * 0.51, sz.turretH, 12),
      turretMat
    );
    rearDrum.position.set(0, sz.turretH * 0.5, 0.20);
    turretGroup.add(rearDrum);

    const frontBox = new THREE.Mesh(
      new THREE.BoxGeometry(sz.turretW * 0.96, sz.turretH, sz.turretL * 0.58),
      turretMat
    );
    frontBox.position.set(0, sz.turretH * 0.5, -0.35);
    turretGroup.add(frontBox);

    const bin = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.64, sz.turretH * 0.62, 0.52), turretMat);
    bin.position.set(0, sz.turretH * 0.46, sz.turretL * 0.58);
    turretGroup.add(bin);
  } else if (id === 'churchill') {
    // Heavy welded blocky turret + rear stowage bin
    const main = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW, sz.turretH, sz.turretL), turretMat);
    main.position.y = sz.turretH * 0.5;
    turretGroup.add(main);

    const bin = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.68, sz.turretH * 0.62, 0.46), steelMat);
    bin.position.set(0, sz.turretH * 0.44, sz.turretL * 0.56);
    turretGroup.add(bin);
  } else if (id === 'chiha_kai') {
    // Conical tapered Shinhoto turret + extended rear bustle + signature horseshoe rail radio antenna
    const main = new THREE.Mesh(
      new THREE.CylinderGeometry(sz.turretW * 0.41, sz.turretW * 0.54, sz.turretH, 8),
      turretMat
    );
    main.position.y = sz.turretH * 0.5;
    main.scale.set(0.95, 1.0, sz.turretL / sz.turretW);
    turretGroup.add(main);

    const bustle = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.66, sz.turretH * 0.72, 0.72), turretMat);
    bustle.position.set(0, sz.turretH * 0.48, sz.turretL * 0.36);
    turretGroup.add(bustle);

    // Signature Japanese horseshoe/frame rail radio antenna around turret rear
    const railY = sz.turretH + 0.14;
    const rearRail = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 1.12, 0.045, 0.045), steelMat);
    rearRail.position.set(0, railY, sz.turretL * 0.58);
    turretGroup.add(rearRail);
    for (const side of [-1, 1]) {
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, sz.turretL * 0.96), steelMat);
      sideRail.position.set(side * sz.turretW * 0.56, railY, 0.08);
      turretGroup.add(sideRail);
      // Support stanchions
      for (const zPost of [-0.30, 0.62]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.04), steelMat);
        post.position.set(side * sz.turretW * 0.52, sz.turretH + 0.04, zPost);
        turretGroup.add(post);
      }
    }
  } else if (id === 'kv2') {
    // Iconic towering KV-2 boxy "refrigerator" turret + rear door plate
    const main = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW, sz.turretH, sz.turretL), turretMat);
    main.position.y = sz.turretH * 0.5;
    turretGroup.add(main);
    const door = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.56, sz.turretH * 0.68, 0.10), steelMat);
    door.position.set(0, sz.turretH * 0.46, sz.turretL * 0.51);
    turretGroup.add(door);
    cupolaPos = [-0.36, sz.turretH, 0.18];
  } else if (id === 'pz2l') {
    // Small angular chamfered Luchs recon turret with rear bulge
    const main = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW, sz.turretH, sz.turretL * 0.88), turretMat);
    main.position.y = sz.turretH * 0.5;
    turretGroup.add(main);
    const bulge = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.72, sz.turretH * 0.76, 0.44), turretMat);
    bulge.position.set(0, sz.turretH * 0.50, sz.turretL * 0.46);
    turretGroup.add(bulge);
    cupolaPos = [-0.20, sz.turretH, 0.14];
  } else if (id === 'matilda2') {
    // Narrow cast cylindrical Matilda II turret + small rear bulge + twin smoke dischargers
    const main = new THREE.Mesh(
      new THREE.CylinderGeometry(sz.turretW * 0.46, sz.turretW * 0.54, sz.turretH, 10),
      turretMat
    );
    main.position.y = sz.turretH * 0.5;
    main.scale.set(0.95, 1.0, sz.turretL / sz.turretW);
    turretGroup.add(main);
    const bulge = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.62, sz.turretH * 0.74, 0.52), turretMat);
    bulge.position.set(0, sz.turretH * 0.48, sz.turretL * 0.36);
    turretGroup.add(bulge);
    for (const side of [-1, 1]) {
      const smokeGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.24, 6);
      smokeGeo.rotateX(Math.PI * 0.35);
      const sm = new THREE.Mesh(smokeGeo, steelMat);
      sm.position.set(side * (sz.turretW * 0.48), sz.turretH * 0.72, -0.18);
      turretGroup.add(sm);
    }
    cupolaPos = [-0.18, sz.turretH, 0.16];
  } else if (id === 'chito') {
    // Large tapered welded Type 4 Chi-To turret with extended rear bustle
    const main = new THREE.Mesh(
      new THREE.CylinderGeometry(sz.turretW * 0.42, sz.turretW * 0.55, sz.turretH, 6),
      turretMat
    );
    main.position.y = sz.turretH * 0.5;
    main.scale.set(0.96, 1.0, sz.turretL / sz.turretW);
    turretGroup.add(main);
    const bustle = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.72, sz.turretH * 0.76, 0.78), turretMat);
    bustle.position.set(0, sz.turretH * 0.50, sz.turretL * 0.38);
    turretGroup.add(bustle);
    cupolaPos = [0.28, sz.turretH, 0.22];
  } else if (id === 'panther') {
    // Tapered chamfered Panther G turret with sloped sides/front + rear escape hatch
    const main = new THREE.Mesh(
      new THREE.CylinderGeometry(sz.turretW * 0.42, sz.turretW * 0.56, sz.turretH, 6),
      turretMat
    );
    main.position.y = sz.turretH * 0.5;
    main.scale.set(0.95, 1.0, sz.turretL / sz.turretW);
    turretGroup.add(main);
    const bustle = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.68, sz.turretH * 0.80, 0.78), turretMat);
    bustle.position.set(0, sz.turretH * 0.50, sz.turretL * 0.34);
    turretGroup.add(bustle);
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 8), steelMat);
    hatch.rotation.x = Math.PI / 2;
    hatch.position.set(0, sz.turretH * 0.48, sz.turretL * 0.50);
    turretGroup.add(hatch);
    cupolaPos = [-0.36, sz.turretH, 0.16];
  } else {
    const main = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW, sz.turretH, sz.turretL), turretMat);
    main.position.y = sz.turretH * 0.5;
    turretGroup.add(main);
  }

  // Slender whip radio antenna (for tanks without the Chi-Ha frame rail)
  if (id !== 'chiha_kai') {
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 1.55, 5), steelMat);
    ant.position.set(sz.turretW * 0.34, sz.turretH + 0.72, sz.turretL * 0.32);
    ant.rotation.x = 0.08;
    turretGroup.add(ant);
  }

  // Gun mantlet & elevation pivot
  gunPivot = new THREE.Group();
  gunPivot.position.set(0, sz.turretH * 0.48, -sz.turretL * 0.44);
  turretGroup.add(gunPivot);

  if (id === 'tiger1') {
    // Full-width thick armored slab mantlet
    const slab = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.88, sz.turretH * 0.56, 0.40), turretMat);
    gunPivot.add(slab);
  } else if (id === 'kv2') {
    // Huge boxy bolted 152mm gun mantlet
    const mant = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.62, sz.turretH * 0.54, 0.62), turretMat);
    mant.position.z = -0.10;
    gunPivot.add(mant);
  } else if (id === 'panther') {
    // Signature Panther G curved chin mantlet (cylindrical roll + flat lower chin deflector)
    const rollGeo = new THREE.CylinderGeometry(sz.turretH * 0.32, sz.turretH * 0.32, sz.turretW * 0.82, 10);
    rollGeo.rotateZ(Math.PI / 2);
    const roll = new THREE.Mesh(rollGeo, turretMat);
    roll.position.z = -0.06;
    gunPivot.add(roll);
    const chin = new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.78, sz.turretH * 0.24, 0.34), turretMat);
    chin.position.set(0, -sz.turretH * 0.22, -0.14);
    chin.rotation.x = 0.28;
    gunPivot.add(chin);
  } else if (id === 'sherman' || id === 'm4a1' || id === 't34_85' || id === 'matilda2') {
    const shieldGeo = new THREE.CylinderGeometry(sz.turretH * 0.28, sz.turretH * 0.28, sz.turretW * 0.56, 9);
    shieldGeo.rotateZ(Math.PI / 2);
    gunPivot.add(new THREE.Mesh(shieldGeo, steelMat));
  } else {
    gunPivot.add(new THREE.Mesh(new THREE.BoxGeometry(sz.turretW * 0.54, sz.turretH * 0.46, 0.44), steelMat));
  }
  }

  // Coaxial MG stub barrel beside main gun
  if (!isCasemate && (spec.coaxRpm || 0) > 0) {
    const coaxGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.58, 6);
    coaxGeo.rotateX(Math.PI / 2);
    const coax = new THREE.Mesh(coaxGeo, steelMat);
    coax.position.set(0.28, 0.02, -0.32);
    gunPivot.add(coax);
  }

  // Recoil group containing barrel + muzzle brake + muzzle flash
  const barrelGroup = new THREE.Group();
  gunPivot.add(barrelGroup);

  const barrelRadiusMap = {
    kv2: 0.165,
    tiger1: 0.115,
    elefant: 0.118,
    panther: 0.092,
    su100: 0.118,
    t34_85: 0.105,
    chiha_kai: 0.068,
    matilda2: 0.056,
    pz2l: 0.042,
  };
  const barrelRadius = barrelRadiusMap[id] || 0.088;
  const barrelGeo = new THREE.CylinderGeometry(barrelRadius * 0.82, barrelRadius, sz.barrelL, 9);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, turretMat);
  barrel.position.set(0, 0, -sz.barrelL * 0.5 - 0.1);
  barrelGroup.add(barrel);

  // KV-2 recoil recuperator tube under the fat 152mm howitzer
  if (id === 'kv2') {
    const recupGeo = new THREE.CylinderGeometry(0.095, 0.095, sz.barrelL * 0.56, 8);
    recupGeo.rotateX(Math.PI / 2);
    const recup = new THREE.Mesh(recupGeo, steelMat);
    recup.position.set(0, -0.22, -sz.barrelL * 0.30);
    barrelGroup.add(recup);
  }

  // Barrel base sleeve / collar
  const sleeveLen = Math.min(0.55, sz.barrelL * 0.40);
  const sleeveGeo = new THREE.CylinderGeometry(barrelRadius * 1.45, barrelRadius * 1.55, sleeveLen, 8);
  sleeveGeo.rotateX(Math.PI / 2);
  const sleeve = new THREE.Mesh(sleeveGeo, steelMat);
  sleeve.position.set(0, 0, -(sleeveLen * 0.5 + 0.08));
  barrelGroup.add(sleeve);

  // Muzzle brake / flash hider
  if (id === 'tiger1' || id === 'elefant' || id === 'panther' || id === 'pz4h' || id === 'sherman' || id === 'stug3g') {
    const brakeR = (id === 'tiger1' || id === 'elefant') ? barrelRadius * 1.85 : barrelRadius * 1.58;
    const brakeLen = (id === 'tiger1' || id === 'elefant') ? 0.46 : 0.36;
    const brakeGeo = new THREE.CylinderGeometry(brakeR, brakeR * 0.94, brakeLen, 8);
    brakeGeo.rotateX(Math.PI / 2);
    const brake = new THREE.Mesh(brakeGeo, steelMat);
    brake.position.set(0, 0, -sz.barrelL - 0.04);
    barrelGroup.add(brake);

    // Side baffle vents
    const baffle = new THREE.Mesh(new THREE.BoxGeometry(brakeR * 2.15, brakeR * 0.58, brakeLen * 0.42), rubberMat);
    baffle.position.set(0, 0, -sz.barrelL - 0.04);
    barrelGroup.add(baffle);
  } else if (id === 'pz2l') {
    // Slender conical flash hider on 20mm KwK 38
    const fhGeo = new THREE.CylinderGeometry(barrelRadius * 1.65, barrelRadius * 0.95, 0.18, 7);
    fhGeo.rotateX(Math.PI / 2);
    const fh = new THREE.Mesh(fhGeo, steelMat);
    fh.position.set(0, 0, -sz.barrelL - 0.03);
    barrelGroup.add(fh);
  }

  // Muzzle flash effect group (briefly shown on shot event)
  const muzzleFlash = makeMuzzleFlash();
  muzzleFlash.position.set(0, 0, -sz.barrelL - 0.35);
  barrelGroup.add(muzzleFlash);

  // ===== Commander cupola, hinged hatch lid & visible commander figure =====
  const cupolaGroup = new THREE.Group();
  cupolaGroup.position.set(cupolaPos[0], cupolaPos[1], cupolaPos[2]);
  cupolaParent.add(cupolaGroup);

  const cupolaR = id === 'tiger1' || id === 'pz4h' ? 0.34 : 0.31;
  const cupolaH = id === 'tiger1' || id === 'pz4h' ? 0.28 : 0.22;
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(cupolaR, cupolaR + 0.04, cupolaH, 10), turretMat);
  cupola.position.y = cupolaH * 0.5;
  cupolaGroup.add(cupola);

  // Vision-slit dark armored band
  const slitBand = new THREE.Mesh(new THREE.CylinderGeometry(cupolaR + 0.015, cupolaR + 0.015, 0.055, 10), rubberMat);
  slitBand.position.y = cupolaH * 0.72;
  cupolaGroup.add(slitBand);

  const hatchLidPivot = new THREE.Group();
  hatchLidPivot.position.set(0, cupolaH, cupolaR * 0.85);
  cupolaGroup.add(hatchLidPivot);

  const hatchLid = new THREE.Mesh(new THREE.CylinderGeometry(cupolaR * 0.88, cupolaR * 0.88, 0.06, 9), steelMat);
  hatchLid.position.set(0, 0.02, -cupolaR * 0.85);
  hatchLidPivot.add(hatchLid);

  // Commander upper body + shoulders + collared tunic + tanker helmet with goggles
  const commanderGroup = new THREE.Group();
  commanderGroup.position.set(0, cupolaH, 0);
  const tunicMat = new THREE.MeshStandardMaterial({ color: spec.hullColor, roughness: 0.9, metalness: 0.05 });
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.19, 0.36, 7), tunicMat);
  torso.position.y = 0.18;
  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.19), tunicMat);
  shoulders.position.y = 0.32;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 8, 6), new THREE.MeshStandardMaterial({ color: 0x2c3029, roughness: 0.75 }));
  helmet.position.y = 0.49;
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.055, 0.08), steelMat);
  goggles.position.set(0, 0.50, -0.12);
  commanderGroup.add(torso, shoulders, helmet, goggles);
  cupolaGroup.add(commanderGroup);

  // Engine damage / wreck fire glow
  const fireGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.85, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff5a22, transparent: true, opacity: 0.72 })
  );
  fireGlow.position.set(0, sz.h * 1.15, 0.4);
  fireGlow.visible = false;
  root.add(fireGlow);

  return {
    root,
    hullGroup,
    turretGroup,
    gunPivot,
    barrelGroup,
    cupolaGroup,
    hatchLidPivot,
    commanderGroup,
    fireGlow,
    spec,
    hullMat,
    turretMat,
    leftWheels,
    rightWheels,
    leftTrackMat,
    rightTrackMat,
    muzzleFlash,
    muzzleFlashTimer: 0,
    exhaustTimer: 0,
  };
}
