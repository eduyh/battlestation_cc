// Upgraded High-Detail 7.2-Head Tactical Airsofter 3D rig (full PBR normal/roughness maps,
// Crye-style combat shirt + camo BDU sleeves/pants, JPC plate carrier with MOLLE pouches & hydration tube,
// battle belt with holster & dump pouch, OPS-CORE FAST helmet / tactical cap, Peltor Comtac headset,
// clearcoat reflective curved ballistic goggles, hexagonal perforated steel-mesh lower mask,
// Mechanix knuckle gloves, Red/Yellow Velcro team armbands, contact shadow disc)
// plus high-detail 3rd-person & 1st-person airsoft replicas (M4 MK18 / MP5A5 / M870 / VSR-10).
import * as THREE from 'three';

function makePbrMat(color, roughness = 0.85, metalness = 0.04, slot = null, useAlbedo = true) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  if (slot) {
    if (useAlbedo && slot.map) mat.map = slot.map;
    if (slot.normalMap) {
      mat.normalMap = slot.normalMap;
      if (slot.normalScale) mat.normalScale.copy(slot.normalScale);
    }
    if (slot.roughnessMap) {
      mat.roughnessMap = slot.roughnessMap;
      mat.roughness = 1.0;
    }
  }
  return mat;
}

function makeGunMaterials(textures) {
  const metalSlot = textures?.gunmetal || null;
  const corduraSlot = textures?.cordura || null;

  const gunMetalMat = makePbrMat(metalSlot?.map ? 0xffffff : 0x26292c, 0.44, 0.72, metalSlot, true);
  if (metalSlot?.roughnessMap) gunMetalMat.roughness = 0.62;
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.34, metalness: 0.85 });
  const darkPolyMat = makePbrMat(0x222528, 0.72, 0.12, corduraSlot, false);
  if (darkPolyMat.normalScale) darkPolyMat.normalScale.set(0.28, 0.28);
  const fdePolyMat = makePbrMat(0x8a7858, 0.68, 0.08, corduraSlot, false);
  if (fdePolyMat.normalScale) fdePolyMat.normalScale.set(0.28, 0.28);
  const odPolyMat = makePbrMat(0x3a4334, 0.74, 0.08, corduraSlot, false);
  if (odPolyMat.normalScale) odPolyMat.normalScale.set(0.28, 0.28);
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x181a1b, roughness: 0.94, metalness: 0.04 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a44a, roughness: 0.28, metalness: 0.90 });
  const shellRedMat = new THREE.MeshStandardMaterial({ color: 0xa62020, roughness: 0.55, metalness: 0.06 });
  const opticGlass = new THREE.MeshPhysicalMaterial({
    color: 0x1b303c,
    roughness: 0.05,
    metalness: 0.15,
    transparent: true,
    opacity: 0.42,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const scopeLens = new THREE.MeshPhysicalMaterial({
    color: 0x0d2136,
    roughness: 0.06,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
  });
  const redDotMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
  const greenDotMat = new THREE.MeshBasicMaterial({ color: 0x38ff6c });
  return {
    gunMetalMat, steelMat, darkPolyMat, fdePolyMat, odPolyMat,
    rubberMat, brassMat, shellRedMat, opticGlass, scopeLens, redDotMat, greenDotMat,
  };
}

function buildGunReplica(weaponId = 'm4', textures = null) {
  const g = new THREE.Group();
  const m = makeGunMaterials(textures);

  if (weaponId === 'mp5') {
    // Stamped steel upper receiver + cocking tube & charging handle
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.052, 0.26), m.darkPolyMat);
    lower.position.set(0, 0.004, -0.02);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.050, 0.34), m.gunMetalMat);
    upper.position.set(0, 0.040, -0.05);
    const cockTube = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 10), m.gunMetalMat);
    cockTube.rotation.x = Math.PI / 2;
    cockTube.position.set(0, 0.052, -0.26);
    const cockHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.042, 8), m.steelMat);
    cockHandle.rotation.z = Math.PI / 2;
    cockHandle.position.set(-0.024, 0.058, -0.28);
    // Tri-rail forend + side tactical flashlight
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.058, 0.16), m.darkPolyMat);
    handguard.position.set(0, 0.016, -0.24);
    const lightBody = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.10, 10), m.gunMetalMat);
    lightBody.rotation.x = Math.PI / 2;
    lightBody.position.set(0.036, 0.018, -0.25);
    const lightLens = new THREE.Mesh(new THREE.CircleGeometry(0.011, 10), m.opticGlass);
    lightLens.position.set(0.036, 0.018, -0.301);
    lightLens.rotation.y = Math.PI;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.11, 10), m.steelMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.028, -0.36);
    const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.026, 8), m.gunMetalMat);
    lug.rotation.x = Math.PI / 2;
    lug.position.set(0, 0.028, -0.415);
    // Curved stamped steel mag
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.17, 0.042), m.gunMetalMat);
    mag.position.set(0, -0.095, -0.145);
    mag.rotation.x = 0.28;
    // Pistol grip
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.105, 0.044), m.darkPolyMat);
    grip.position.set(0, -0.058, 0.045);
    grip.rotation.x = -0.25;
    // Micro reflex red-dot optic
    const opticMount = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.026, 0.068), m.gunMetalMat);
    opticMount.position.set(0, 0.076, -0.04);
    const opticGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.026), m.opticGlass);
    opticGlass.position.set(0, 0.094, -0.062);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 6, 6), m.redDotMat);
    dot.position.set(0, 0.094, -0.052);
    // Collapsible A5 stock rails + buttpad
    for (const sx of [-0.022, 0.022]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.22, 6), m.steelMat);
      rod.rotation.x = Math.PI / 2;
      rod.position.set(sx, 0.030, 0.18);
      g.add(rod);
    }
    const butt = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.095, 0.024), m.rubberMat);
    butt.position.set(0, 0.015, 0.295);
    g.add(lower, upper, cockTube, cockHandle, handguard, lightBody, lightLens, barrel, lug, mag, grip, opticMount, opticGlass, dot, butt);
    return g;
  }

  if (weaponId === 'm870') {
    // Steel receiver + side shell saddle holding 4 red-and-brass shells!
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.080, 0.26), m.gunMetalMat);
    rec.position.set(0, 0.020, -0.02);
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.030, 0.085), m.steelMat);
    port.position.set(0.025, 0.030, -0.035);
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.058, 0.14), m.darkPolyMat);
    saddle.position.set(-0.028, 0.016, -0.02);
    for (let i = 0; i < 4; i++) {
      const sz = -0.072 + i * 0.034;
      const shellBody = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.052, 8), m.shellRedMat);
      shellBody.position.set(-0.038, 0.024, sz);
      const brassBase = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.016, 8), m.brassMat);
      brassBase.position.set(-0.038, -0.006, sz);
      g.add(shellBody, brassBase);
    }
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.56, 12), m.gunMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.034, -0.40);
    const ventRib = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.48), m.gunMetalMat);
    ventRib.position.set(0, 0.050, -0.37);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.46, 10), m.gunMetalMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.0, -0.35);
    const clampRing = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.062, 0.024), m.steelMat);
    clampRing.position.set(0, 0.018, -0.54);
    // Ribbed tactical pump forend
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.054, 0.16), m.fdePolyMat);
    pump.position.set(0, -0.008, -0.30);
    for (let i = -3; i <= 3; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.056, 0.008), m.rubberMat);
      rib.position.set(0, -0.008, -0.30 + i * 0.020);
      g.add(rib);
    }
    // Ghost-ring rear sight & blade front sight
    const rearSight = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.003, 6, 12), m.gunMetalMat);
    rearSight.position.set(0, 0.072, 0.04);
    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.022, 0.016), m.redDotMat);
    frontSight.position.set(0, 0.062, -0.64);
    // Stock + rubber recoil pad
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.090, 0.29), m.fdePolyMat);
    stock.position.set(0, -0.014, 0.24);
    stock.rotation.x = -0.14;
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.105, 0.026), m.rubberMat);
    pad.position.set(0, -0.034, 0.39);
    g.add(rec, port, saddle, barrel, ventRib, tube, clampRing, pump, rearSight, frontSight, stock, pad);
    return g;
  }

  if (weaponId === 'vsr10') {
    // Contoured OD/Black sniper chassis + raised cheek rest
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.068, 0.64), m.odPolyMat);
    chassis.position.set(0, 0.008, -0.04);
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.030, 0.16), m.rubberMat);
    cheek.position.set(0, 0.052, 0.19);
    const buttPad = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.105, 0.028), m.rubberMat);
    buttPad.position.set(0, -0.005, 0.30);
    // Fluted heavy barrel + knurled suppressor
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.56, 12), m.gunMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.042, -0.44);
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.21, 14), m.gunMetalMat);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.042, -0.78);
    const supCap = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.02, 12), m.steelMat);
    supCap.rotation.x = Math.PI / 2;
    supCap.position.set(0, 0.042, -0.89);
    // Curved bolt handle + oversized tactical knob
    const boltShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.068, 8), m.steelMat);
    boltShaft.rotation.z = Math.PI / 2.4;
    boltShaft.position.set(0.036, 0.034, 0.03);
    const boltKnob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), m.rubberMat);
    boltKnob.position.set(0.066, 0.016, 0.03);
    // Twin scope rings + 3-9x40 optical scope with tinted objective lens
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.014, 0.22), m.gunMetalMat);
    rail.position.set(0, 0.056, -0.09);
    for (const rz of [-0.14, -0.04]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 12), m.gunMetalMat);
      ring.position.set(0, 0.092, rz);
      g.add(ring);
    }
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.018, 0.26, 12), m.gunMetalMat);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.092, -0.09);
    const scopeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.020, 0.085, 14), m.gunMetalMat);
    scopeBell.rotation.x = Math.PI / 2;
    scopeBell.position.set(0, 0.092, -0.25);
    const objLens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 14), m.scopeLens);
    objLens.position.set(0, 0.092, -0.294);
    objLens.rotation.y = Math.PI;
    const ocLens = new THREE.Mesh(new THREE.CircleGeometry(0.017, 12), m.scopeLens);
    ocLens.position.set(0, 0.092, 0.042);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.048, 0.064), m.darkPolyMat);
    mag.position.set(0, -0.028, -0.14);
    // Compact folded bipod legs
    for (const sx of [-0.022, 0.022]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.16, 6), m.gunMetalMat);
      leg.rotation.x = Math.PI / 2;
      leg.position.set(sx, -0.024, -0.34);
      g.add(leg);
    }
    g.add(chassis, cheek, buttPad, barrel, suppressor, supCap, boltShaft, boltKnob, rail, scopeTube, scopeBell, objLens, ocLens, mag);
    return g;
  }

  // Default: Detailed M4A1 MK18 AEG (upper/lower receiver, quad rail, PEQ-15 laser box,
  // angled foregrip, EOTech/T2 optic housing, curved ribbed PMAG, buffer tube & crane stock)
  const lower = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.056, 0.25), m.gunMetalMat);
  lower.position.set(0, 0.006, -0.02);
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.052, 0.29), m.gunMetalMat);
  upper.position.set(0, 0.042, -0.045);
  const dustCover = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.022, 0.088), m.steelMat);
  dustCover.position.set(0.027, 0.042, -0.06);
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.012, 0.48), m.gunMetalMat);
  topRail.position.set(0, 0.072, -0.18);
  // M-LOK / Quad rail handguard + angled foregrip
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.054, 0.26), m.fdePolyMat);
  rail.position.set(0, 0.036, -0.30);
  const afg = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.038, 0.095), m.darkPolyMat);
  afg.position.set(0, -0.008, -0.28);
  afg.rotation.x = 0.22;
  // Top-mounted PEQ-15 tactical laser/illuminator box
  const peq = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.030, 0.088), m.fdePolyMat);
  peq.position.set(0, 0.088, -0.34);
  const peqLens = new THREE.Mesh(new THREE.CircleGeometry(0.007, 8), m.greenDotMat);
  peqLens.position.set(0.016, 0.088, -0.386);
  peqLens.rotation.y = Math.PI;
  // Free-float barrel + flip-up front sight + birdcage flash hider
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.012, 0.16, 10), m.steelMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.038, -0.49);
  const flashHider = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.048, 10), m.gunMetalMat);
  flashHider.rotation.x = Math.PI / 2;
  flashHider.position.set(0, 0.038, -0.585);
  const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.032, 0.024), m.gunMetalMat);
  frontSight.position.set(0, 0.092, -0.415);
  // Curved ribbed PMAG
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.155, 0.062), m.fdePolyMat);
  mag.position.set(0, -0.072, -0.105);
  mag.rotation.x = 0.20;
  // Pistol grip
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.105, 0.046), m.darkPolyMat);
  grip.position.set(0, -0.056, 0.062);
  grip.rotation.x = -0.24;
  // Buffer tube & crane stock with rubber buttpad
  const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.20, 10), m.gunMetalMat);
  bufferTube.rotation.x = Math.PI / 2;
  bufferTube.position.set(0, 0.036, 0.18);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.098, 0.16), m.fdePolyMat);
  stock.position.set(0, 0.020, 0.24);
  const buttPad = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.112, 0.022), m.rubberMat);
  buttPad.position.set(0, 0.020, 0.328);
  // EOTech/Holographic optic hood with clear glass & glowing red reticle dot
  const opticBase = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.018, 0.088), m.gunMetalMat);
  opticBase.position.set(0, 0.086, -0.04);
  for (const sx of [-0.019, 0.019]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.040, 0.072), m.gunMetalMat);
    side.position.set(sx, 0.112, -0.04);
    g.add(side);
  }
  const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.006, 0.072), m.gunMetalMat);
  hoodTop.position.set(0, 0.132, -0.04);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.032), m.opticGlass);
  glass.position.set(0, 0.112, -0.068);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 6, 6), m.redDotMat);
  dot.position.set(0, 0.112, -0.058);

  g.add(lower, upper, dustCover, topRail, rail, afg, peq, peqLens, barrel, flashHider, frontSight, mag, grip, bufferTube, stock, buttPad, opticBase, hoodTop, glass, dot);
  return g;
}

export function createAirsofterMesh(team = 'red', weaponId = 'm4', textures = null) {
  const isRed = team === 'red';
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const camoSlot = isRed ? textures?.camoRed : textures?.camoYellow;
  const corduraSlot = textures?.cordura || null;

  // Upgraded Full PBR Materials
  const uniformMat = makePbrMat(camoSlot?.map ? 0xffffff : (isRed ? 0x8d8262 : 0x45523b), 0.88, 0.03, camoSlot, true);
  const combatShirtMat = makePbrMat(isRed ? 0x6f664d : 0x30392c, 0.88, 0.03, corduraSlot, false);
  if (combatShirtMat.normalScale) combatShirtMat.normalScale.set(0.42, 0.42);
  const gearMat = makePbrMat(isRed ? 0xb59f7a : 0x525d50, 0.84, 0.05, corduraSlot, true);
  const darkMat = makePbrMat(0x1e2123, 0.78, 0.12, corduraSlot, false);
  if (darkMat.normalScale) darkMat.normalScale.set(0.32, 0.32);
  const bootMat = new THREE.MeshStandardMaterial({ color: isRed ? 0x6a553d : 0x242626, roughness: 0.86, metalness: 0.05 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x161818, roughness: 0.96, metalness: 0.02 });
  const buckleMat = new THREE.MeshStandardMaterial({ color: 0x303438, roughness: 0.38, metalness: 0.65 });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d1b24,
    metalness: 0.15,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 1.0,
  });
  const meshMaskSlot = textures?.meshMask || null;
  const meshGuardMat = makePbrMat(meshMaskSlot ? 0x8c928c : 0x2c302d, 0.65, 0.55, meshMaskSlot, true);
  const bandMat = makePbrMat(isRed ? 0xff2828 : 0xffe026, 0.82, 0.03, corduraSlot, false);
  if (bandMat.normalScale) bandMat.normalScale.set(0.35, 0.35);
  const hitRagMat = new THREE.MeshBasicMaterial({ color: 0xff4d00 });

  // Soft ground contact shadow disc
  if (textures?.contactShadow) {
    const cs = new THREE.Mesh(
      new THREE.PlaneGeometry(1.08, 1.08),
      new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, depthWrite: false, opacity: 0.72 }),
    );
    cs.rotation.x = -Math.PI / 2;
    cs.position.y = 0.018;
    root.add(cs);
  }

  // === Pelvis & Tactical Battle Belt ===
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.16, 0.20), uniformMat);
  hips.position.y = 0.91;
  hips.castShadow = true;
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.335, 0.062, 0.232), gearMat);
  belt.position.y = 0.955;
  belt.castShadow = true;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.054, 0.020), buckleMat);
  buckle.position.set(0, 0.955, -0.120);
  // Side pistol holster + visible sidearm grip
  const holster = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.16, 0.095), darkMat);
  holster.position.set(0.185, 0.85, -0.01);
  const pistolGrip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.075, 0.044), darkMat);
  pistolGrip.position.set(0.185, 0.95, 0.01);
  pistolGrip.rotation.x = -0.25;
  // Rear dump pouch
  const dumpPouch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.08), gearMat);
  dumpPouch.position.set(-0.08, 0.88, 0.14);
  bodyPivot.add(hips, belt, buckle, holster, pistolGrip, dumpPouch);

  // === Anatomical Legs & Sculpted Tactical Boots ===
  const makeLeg = (sx) => {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.106, 0.88, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.074, 0.29, 6, 12), uniformMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    const cargoPocket = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.15, 0.125), uniformMat);
    cargoPocket.position.set(sx * 0.074, -0.20, 0.01);
    cargoPocket.castShadow = true;

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);

    // Curved hardshell knee pad + elastic straps
    const kneeShell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.064, 0.105, 10, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
      darkMat,
    );
    kneeShell.rotation.y = Math.PI;
    kneeShell.position.set(0, -0.01, -0.012);
    const kneeStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.066, 0.030, 10), darkMat);
    kneeStrap.position.set(0, -0.01, 0);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.24, 6, 12), uniformMat);
    shin.position.y = -0.18;
    shin.castShadow = true;

    // Sculpted tactical boot (ankle collar, contoured vamp, rounded toe cap, thick rubber lug sole)
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.066, 0.11, 10), bootMat);
    collar.position.set(0, -0.355, 0);
    collar.castShadow = true;
    const vamp = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.085, 0.215), bootMat);
    vamp.position.set(0, -0.408, -0.040);
    vamp.castShadow = true;
    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), bootMat);
    toeCap.scale.set(0.96, 0.68, 1.0);
    toeCap.position.set(0, -0.415, -0.140);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.032, 0.275), soleMat);
    sole.position.set(0, -0.452, -0.052);

    knee.add(kneeShell, kneeStrap, shin, collar, vamp, toeCap, sole);
    hip.add(thigh, cargoPocket, knee);
    bodyPivot.add(hip);
    return { hip, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // === Upper Torso (Crye Combat Shirt + Detailed JPC Plate Carrier) ===
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.96;
  bodyPivot.add(torsoPivot);

  const torsoCore = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.155, 0.48, 12), combatShirtMat);
  torsoCore.scale.set(1.06, 1.0, 0.66);
  torsoCore.position.y = 0.24;
  torsoCore.castShadow = true;

  // Front & back contoured ballistic plates
  const plateFront = new THREE.Mesh(new THREE.BoxGeometry(0.295, 0.345, 0.056), gearMat);
  plateFront.position.set(0, 0.255, -0.112);
  plateFront.castShadow = true;
  const plateBib = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.08, 0.044), gearMat);
  plateBib.position.set(0, 0.425, -0.104);
  const plateBack = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.355, 0.062), gearMat);
  plateBack.position.set(0, 0.255, 0.118);
  plateBack.castShadow = true;

  // Side cummerbund bands
  for (const sx of [-1, 1]) {
    const cummer = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.13, 0.22), gearMat);
    cummer.position.set(sx * 0.168, 0.145, 0.0);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.044, 0.25), gearMat);
    strap.position.set(sx * 0.125, 0.465, 0.0);
    torsoPivot.add(cummer, strap);
  }

  // 3 STANAG mag pouches with visible exposed magazine tops & bungee cord
  for (const px of [-0.088, 0, 0.088]) {
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.135, 0.054), gearMat);
    pouch.position.set(px, 0.155, -0.152);
    const magTop = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.032, 0.026), darkMat);
    magTop.position.set(px, 0.232, -0.152);
    torsoPivot.add(pouch, magTop);
  }

  // Chest admin Velcro patch + subtle team ID flag patch
  const adminPatch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.068, 0.016), darkMat);
  adminPatch.position.set(0, 0.35, -0.142);
  const flagPatch = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.040, 0.010), bandMat);
  flagPatch.position.set(0, 0.35, -0.152);

  // PRC-152 tactical radio + whip antenna
  const radio = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.125, 0.046), darkMat);
  radio.position.set(-0.122, 0.30, -0.142);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.24, 6), darkMat);
  antenna.position.set(-0.122, 0.46, -0.142);

  // Rear hydration pack + shoulder drinking tube
  const hydPack = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.295, 0.088), gearMat);
  hydPack.position.set(0, 0.265, 0.172);
  hydPack.castShadow = true;
  const drinkTube = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.28, 6), darkMat);
  drinkTube.position.set(0.122, 0.38, -0.09);
  drinkTube.rotation.x = 0.28;

  torsoPivot.add(torsoCore, plateFront, plateBib, plateBack, adminPatch, flagPatch, radio, antenna, hydPack, drinkTube);

  // === Tactical Headgear (Balaclava + Neck Gaiter + Perforated Steel-Mesh Mask + Clearcoat Goggles + FAST Helmet/Cap + Comtac) ===
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.565, 0);

  const gaiter = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.096, 0.095, 12), darkMat);
  gaiter.position.y = -0.088;
  const balaclava = new THREE.Mesh(new THREE.SphereGeometry(0.112, 14, 12), darkMat);
  balaclava.scale.set(0.94, 1.12, 1.0);
  balaclava.castShadow = true;

  // Curved steel-mesh lower half-face mask mapped with hexagonal perforated mesh texture!
  const maskArc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.104, 0.088, 0.096, 16, 1, true, Math.PI * 0.62, Math.PI * 0.76),
    meshGuardMat,
  );
  maskArc.position.set(0, -0.044, -0.018);
  const cheekPadL = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.068, 0.062), gearMat);
  cheekPadL.position.set(-0.086, -0.044, -0.046);
  cheekPadL.rotation.y = 0.52;
  const cheekPadR = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.068, 0.062), gearMat);
  cheekPadR.position.set(0.086, -0.044, -0.046);
  cheekPadR.rotation.y = -0.52;

  // Wrap-around curved ballistic goggles with clearcoat reflective smoked polycarbonate lens
  const goggleFrame = new THREE.Mesh(
    new THREE.CylinderGeometry(0.116, 0.114, 0.072, 16, 1, true, Math.PI * 0.60, Math.PI * 0.80),
    darkMat,
  );
  goggleFrame.position.set(0, 0.026, -0.008);
  const goggleLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.120, 0.118, 0.052, 16, 1, true, Math.PI * 0.64, Math.PI * 0.72),
    lensMat,
  );
  goggleLens.position.set(0, 0.026, -0.010);
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.028, 16), darkMat);
  strap.position.set(0, 0.026, 0);

  headGroup.add(gaiter, balaclava, maskArc, cheekPadL, cheekPadR, goggleFrame, goggleLens, strap);

  if (weaponId === 'vsr10' || weaponId === 'mp5') {
    // Tactical operator cap with curved brim & front Velcro patch
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.116, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), gearMat);
    cap.position.set(0, 0.046, 0.0);
    cap.scale.set(0.98, 0.88, 1.05);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.014, 0.115), gearMat);
    brim.position.set(0, 0.056, -0.122);
    brim.rotation.x = 0.08;
    const capPatch = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.040, 0.010), bandMat);
    capPatch.position.set(0, 0.095, -0.106);
    headGroup.add(cap, brim, capPatch);
  } else {
    // OPS-CORE FAST high-cut ballistic helmet with Cordura cover, ARC rails, NVG shroud & counterweight
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.130, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), gearMat);
    helmet.position.set(0, 0.036, 0.008);
    helmet.scale.set(1.0, 0.96, 1.08);
    helmet.castShadow = true;
    const nvgMount = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.044, 0.028), buckleMat);
    nvgMount.position.set(0, 0.098, -0.128);
    const counterWeight = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.044, 0.036), darkMat);
    counterWeight.position.set(0, 0.048, 0.136);
    for (const sx of [-1, 1]) {
      const arcRail = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.14), darkMat);
      arcRail.position.set(sx * 0.126, 0.032, -0.01);
      headGroup.add(arcRail);
    }
    headGroup.add(helmet, nvgMount, counterWeight);
  }

  // Peltor Comtac headset + flexible boom mic
  for (const sx of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.044, 0.038, 12), darkMat);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(sx * 0.118, 0.0, 0.012);
    headGroup.add(cup);
  }
  const micBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.12, 6), darkMat);
  micBoom.rotation.z = Math.PI / 2.2;
  micBoom.rotation.y = 0.55;
  micBoom.position.set(-0.082, -0.034, -0.055);
  headGroup.add(micBoom);

  // Pulsing orange dead-rag / HIT marker shown only when eliminated
  const hitMarker = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.18), hitRagMat);
  hitMarker.position.set(0, 0.25, 0);
  hitMarker.visible = false;
  headGroup.add(hitMarker);
  torsoPivot.add(headGroup);

  // === Arms (Camo Sleeves, Velcro Red/Yellow Armbands w/ Black Strap, Elbow Pads, Knuckle Gloves) ===
  const makeArm = (sx) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * 0.228, 0.43, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.18, 6, 10), uniformMat);
    upper.position.y = -0.14;
    upper.castShadow = true;

    // Bright matte fabric Red / Yellow team armband with black Velcro strap buckle
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.060, 0.088, 12), bandMat);
    band.position.y = -0.12;
    const bandStrap = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.090, 0.020), buckleMat);
    bandStrap.position.set(sx * 0.058, -0.12, 0);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.28, 0);
    const elbowPad = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), darkMat);
    elbowPad.position.set(0, 0.0, 0.014);
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.043, 0.17, 6, 10), uniformMat);
    forearm.position.y = -0.13;
    forearm.castShadow = true;
    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.086, 0.064), darkMat);
    glove.position.y = -0.28;
    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.024, 0.022), buckleMat);
    knuckle.position.set(0, -0.26, -0.026);
    elbow.add(elbowPad, forearm, glove, knuckle);
    shoulder.add(upper, band, bandStrap, elbow);
    torsoPivot.add(shoulder);
    return { shoulder, elbow, glove };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  const gunMount = new THREE.Group();
  gunMount.position.set(0.02, -0.27, -0.05);
  const gun = buildGunReplica(weaponId, textures);
  gun.rotation.x = Math.PI / 2;
  gunMount.add(gun);
  armR.elbow.add(gunMount);

  return {
    root,
    bodyPivot,
    torsoPivot,
    headGroup,
    legL,
    legR,
    armL,
    armR,
    gunMount,
    hitMarker,
    weaponId,
    team,
  };
}

export function animateAirsofterRig(rig, p, dt = 1 / 60) {
  if (!rig || !p) return;
  const speed = Math.hypot(p.vx || 0, p.vz || 0);
  const walking = speed > 0.25;
  const phase = p.walkPhase || 0;
  const crouch = p.crouchBlend ?? (p.crouch ? 1 : 0);
  const lean = p.leanBlend ?? (p.lean || 0);
  const isHit = p.state === 'hit_exit' || p.state === 'out';

  rig.bodyPivot.position.y = -crouch * 0.34;
  rig.torsoPivot.rotation.z = -lean * 0.24;
  rig.headGroup.rotation.x = Math.max(-0.5, Math.min(0.5, -(p.pitch || 0) * 0.55));
  rig.hitMarker.visible = isHit;
  if (isHit) {
    rig.hitMarker.rotation.y += dt * 4.5;
  }

  const stride = walking ? Math.sin(phase) * (isHit ? 0.34 : 0.52) : 0;
  rig.legL.hip.rotation.x = stride - crouch * 0.55;
  rig.legL.knee.rotation.x = Math.max(0, -stride * 0.65) + crouch * 1.15;
  rig.legR.hip.rotation.x = -stride - crouch * 0.55;
  rig.legR.knee.rotation.x = Math.max(0, stride * 0.65) + crouch * 1.15;

  if (isHit) {
    rig.armL.shoulder.rotation.x = 2.72 + Math.sin(phase * 0.5) * 0.08;
    rig.armL.shoulder.rotation.z = 0.22;
    rig.armL.elbow.rotation.x = 0.12;
    rig.armR.shoulder.rotation.x = 2.68 - Math.sin(phase * 0.5) * 0.08;
    rig.armR.shoulder.rotation.z = -0.22;
    rig.armR.elbow.rotation.x = 0.18;
    rig.gunMount.rotation.x = -0.6;
    return;
  }

  const ads = p.adsBlend ?? (p.ads ? 1 : 0);
  const aimPitch = -(p.pitch || 0) * 0.85;
  if (p.sprinting) {
    rig.armR.shoulder.rotation.x = 0.85 + Math.sin(phase) * 0.18;
    rig.armR.shoulder.rotation.z = -0.22;
    rig.armR.elbow.rotation.x = 0.72;
    rig.armL.shoulder.rotation.x = 0.72 - Math.sin(phase) * 0.16;
    rig.armL.shoulder.rotation.z = 0.28;
    rig.armL.elbow.rotation.x = 0.82;
    rig.gunMount.rotation.x = 0;
  } else {
    rig.armR.shoulder.rotation.x = 1.25 + ads * 0.28 + aimPitch;
    rig.armR.shoulder.rotation.z = -0.05;
    rig.armR.elbow.rotation.x = 0.26 - ads * 0.16;
    rig.armL.shoulder.rotation.x = 1.18 + ads * 0.26 + aimPitch;
    rig.armL.shoulder.rotation.z = 0.42;
    rig.armL.elbow.rotation.x = 0.48 - ads * 0.18;
    rig.gunMount.rotation.x = -(p.recoilKick || 0) * 0.12;
  }
}

export function createFirstPersonAirsoftGun(weaponId = 'm4', textures = null) {
  const root = new THREE.Group();
  const gun = buildGunReplica(weaponId, textures);
  gun.scale.setScalar(1.32);
  gun.position.set(0, 0, -0.15);
  root.add(gun);

  const camoSlot = textures?.camoRed || null;
  const corduraSlot = textures?.cordura || null;
  const sleeveMat = makePbrMat(camoSlot?.map ? 0xffffff : 0x7b7155, 0.88, 0.03, camoSlot, true);
  const gloveMat = makePbrMat(0x1f2225, 0.76, 0.12, corduraSlot, false);
  const knuckleMat = new THREE.MeshStandardMaterial({ color: 0x303438, roughness: 0.40, metalness: 0.58 });

  const handL = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.072, 0.14), gloveMat);
  handL.position.set(-0.04, -0.05, -0.45);
  const knuckleL = new THREE.Mesh(new THREE.BoxGeometry(0.090, 0.022, 0.032), knuckleMat);
  knuckleL.position.set(-0.04, -0.022, -0.48);
  const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.26, 6, 10), sleeveMat);
  armL.rotation.x = Math.PI / 2;
  armL.rotation.z = -0.28;
  armL.position.set(-0.14, -0.10, -0.26);

  const handR = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.085, 0.11), gloveMat);
  handR.position.set(0.015, -0.09, -0.06);
  const knuckleR = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.024, 0.026), knuckleMat);
  knuckleR.position.set(0.015, -0.075, -0.11);

  root.add(handL, knuckleL, armL, handR, knuckleR);
  return root;
}
