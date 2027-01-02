// Detailed modern swept-wing fighter 3D meshes for BATTLE STATION : JET
// Distinct silhouettes for F-15C, F-16C, Su-27, and MiG-29 with glowing afterburner cones,
// gold/smoked reflective canopies, underwing missiles, and HUD combiner glass.
import * as THREE from 'three';
import { JET_TYPES } from '../../games/jet/jetTypes.js';

function makeWingGeo(span, rootChord, tipChord, sweepBack, thickness = 0.24) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(span, -sweepBack);
  shape.lineTo(span, -sweepBack - tipChord);
  shape.lineTo(0, -rootChord);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness * 0.5, 0);
  return geo;
}

export function createJetMesh(jetType = 'f15c', team = 'blue') {
  const spec = JET_TYPES[jetType] || JET_TYPES.f15c;
  const root = new THREE.Group();
  const isTwinTail = jetType !== 'f16c';
  const isTwinEngine = jetType !== 'f16c';
  const isFlanker = jetType === 'su27';

  const bodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.paint),
    roughness: 0.36,
    metalness: 0.52,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.55, metalness: 0.65 });
  const accentMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.accent), roughness: 0.42, metalness: 0.25 });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: jetType === 'f16c' ? 0x3b2c0c : 0x10202b,
    roughness: 0.06,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
  });
  const mslWhiteMat = new THREE.MeshStandardMaterial({ color: 0xeef2f5, roughness: 0.45, metalness: 0.15 });
  const abMat = new THREE.MeshBasicMaterial({ color: 0xffa838, transparent: true, opacity: 0.90 });
  const abCoreMat = new THREE.MeshBasicMaterial({ color: 0xdff6ff, transparent: true, opacity: 0.95 });

  // Scale slightly above 1:1 (1.35x) so distant modern jets read clearly in 36km air combat!
  const airframe = new THREE.Group();
  airframe.scale.setScalar(1.35);
  root.add(airframe);

  // Fuselage length & sleek nose radome
  const fuseLen = isFlanker ? 13.5 : (jetType === 'f15c' ? 12.2 : 10.6);
  const fuse = new THREE.Mesh(
    new THREE.BoxGeometry(isTwinEngine ? 2.6 : 1.85, 1.35, fuseLen),
    bodyMat,
  );
  fuse.position.set(0, 0, -0.4);
  airframe.add(fuse);

  const noseLen = isFlanker ? 5.6 : 4.4;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(isTwinEngine ? 1.15 : 0.92, noseLen, 10), darkMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, isFlanker ? -0.18 : 0.0, -fuseLen * 0.5 - noseLen * 0.42);
  airframe.add(nose);

  // Cockpit bubble canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.92, 12, 10), canopyMat);
  canopy.scale.set(0.76, 0.72, 2.35);
  canopy.position.set(0, 0.85, -fuseLen * 0.28);
  airframe.add(canopy);

  // Intakes
  if (jetType === 'f16c') {
    const chin = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.62, 3.2), darkMat);
    chin.position.set(0, -0.82, -2.5);
    airframe.add(chin);
  } else {
    for (const sx of [-1, 1]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 4.6), bodyMat);
      intake.position.set(sx * (isFlanker ? 1.55 : 1.48), isFlanker ? -0.35 : 0.05, -2.1);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.82, 0.4), darkMat);
      lip.position.set(sx * (isFlanker ? 1.55 : 1.48), isFlanker ? -0.35 : 0.05, -4.4);
      airframe.add(intake, lip);
    }
  }

  // Swept main wings (right + mirrored left)
  const wingSpan = isFlanker ? 6.6 : (jetType === 'f15c' ? 5.9 : 4.8);
  const rootChord = isFlanker ? 4.8 : 4.2;
  const tipChord = 1.15;
  const sweep = isFlanker ? 3.8 : (jetType === 'f16c' ? 2.6 : 3.2);
  const wGeoR = makeWingGeo(wingSpan, rootChord, tipChord, sweep, 0.24);
  const wingR = new THREE.Mesh(wGeoR, bodyMat);
  wingR.position.set(isTwinEngine ? 1.15 : 0.8, 0.0, -1.6);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  airframe.add(wingR, wingL);

  // Team accent wingtip bands
  for (const sx of [-1, 1]) {
    const tipStripe = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, tipChord * 0.95), accentMat);
    tipStripe.position.set(sx * (wingSpan + (isTwinEngine ? 0.8 : 0.45)), 0.0, -1.6 + sweep + tipChord * 0.5);
    airframe.add(tipStripe);

    // Underwing IR & BVR missiles
    for (const [mx, mz] of [[wingSpan * 0.52, -0.4], [wingSpan * 0.86, 1.1]]) {
      const msl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.8, 6), mslWhiteMat);
      msl.rotation.x = Math.PI / 2;
      msl.position.set(sx * mx, -0.38, mz);
      airframe.add(msl);
    }
  }

  // Horizontal stabilizers (tailplanes)
  const tailGeo = makeWingGeo(isFlanker ? 2.9 : 2.3, 2.2, 0.7, 1.6, 0.16);
  const stR = new THREE.Mesh(tailGeo, bodyMat);
  stR.position.set(isTwinEngine ? 1.2 : 0.7, -0.05, fuseLen * 0.30);
  const stL = stR.clone();
  stL.scale.x = -1;
  airframe.add(stR, stL);

  // Vertical stabilizers (twin canted tails vs single F-16 tail)
  if (isTwinTail) {
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, isFlanker ? 2.55 : 2.3, 2.55), bodyMat);
      fin.position.set(sx * (isFlanker ? 1.48 : 1.12), 1.35, fuseLen * 0.34);
      fin.rotation.z = sx * (isFlanker ? -0.14 : -0.05);
      const finTip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 2.1), accentMat);
      finTip.position.set(sx * (isFlanker ? 1.64 : 1.16), isFlanker ? 2.5 : 2.35, fuseLen * 0.36);
      airframe.add(fin, finTip);
    }
  } else {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.45, 2.4), bodyMat);
    fin.position.set(0, 1.42, fuseLen * 0.34);
    const finTip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 1.9), accentMat);
    finTip.position.set(0, 2.52, fuseLen * 0.36);
    airframe.add(fin, finTip);
  }

  // Engine nozzles + animated glowing afterburner cones
  const abFlames = [];
  const engOffsets = isTwinEngine ? [-0.88, 0.88] : [0];
  for (const ex of engOffsets) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.48, 1.2, 10), darkMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(ex, 0.0, fuseLen * 0.50);
    airframe.add(nozzle);

    const flameGroup = new THREE.Group();
    flameGroup.position.set(ex, 0.0, fuseLen * 0.56);
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.46, 4.4, 10), abMat);
    outer.rotation.x = Math.PI / 2;
    outer.position.z = 2.2;
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.24, 2.6, 8), abCoreMat);
    core.rotation.x = Math.PI / 2;
    core.position.z = 1.3;
    flameGroup.add(outer, core);
    airframe.add(flameGroup);
    abFlames.push(flameGroup);
  }

  return { root, abFlames, jetType, team };
}

export function createCockpitFrame() {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1a1d20, roughness: 0.65, metalness: 0.45 });
  const hudGlassMat = new THREE.MeshBasicMaterial({ color: 0x4cff88, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false });

  // Lower glareshield & subtle HUD combiner frame
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 0.45), frameMat);
  dash.position.set(0, -0.44, -0.92);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.30), hudGlassMat);
  glass.position.set(0, -0.14, -0.82);
  glass.rotation.x = -0.35;
  for (const sx of [-0.20, 0.20]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.34, 0.024), frameMat);
    strut.position.set(sx, -0.14, -0.82);
    strut.rotation.x = -0.35;
    g.add(strut);
  }
  g.add(dash, glass);
  return g;
}
