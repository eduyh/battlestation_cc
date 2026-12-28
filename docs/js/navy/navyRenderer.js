// Three.js renderer for BATTLE STATION : NAVY (WW2 Control Room + 270° Dome + Destroyer Bridge)
import * as THREE from 'three';
import {
  NAVY_DEPTH_LAYERS,
  NAVY_DOME_MAX_AZ_RAD,
  NAVY_ISLETS,
  NAVY_MAP_HALF,
  NAVY_THERMOCLINE_Y,
  forwardFromYaw,
} from '../../games/navy/NavyWorld.js';

const CONTROL_ORIGIN_Y = -420;
const DOME_COLS = 27;
const DOME_ROWS = 4; // 0: 頭上, 1: 近, 2: 中, 3: 遠
const ROW_LABELS = ['頭上', '近', '中', '遠'];
const TIER_TO_ROW = { near: 1, mid: 2, far: 3 };

function makeDestroyerMesh() {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x5c6d7a, roughness: 0.65, metalness: 0.25 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x3b4854, roughness: 0.8 });
  const superMat = new THREE.MeshStandardMaterial({ color: 0x768896, roughness: 0.6 });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.2, 54), hullMat);
  hull.position.y = 1.4;
  g.add(hull);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(4.8, 13, 4), hullMat);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.z = Math.PI / 4;
  bow.position.set(0, 1.4, -33.2);
  g.add(bow);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.5, 48), deckMat);
  deck.position.y = 4.1;
  g.add(deck);

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(5.2, 6.2, 11), superMat);
  bridge.position.set(0, 7.2, -7);
  g.add(bridge);

  const funnel1 = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, 6.2, 10), superMat);
  funnel1.position.set(0, 7.2, 4);
  g.add(funnel1);
  const funnel2 = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, 5.2, 10), superMat);
  funnel2.position.set(0, 6.6, 13);
  g.add(funnel2);

  for (const tz of [-19, 20]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 4.0), superMat);
    t.position.set(0, 5.3, tz);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 6.2, 6), hullMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(0, 5.5, tz + (tz < 0 ? -4.2 : 4.2));
    g.add(t, bar);
  }

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.38, 12, 6), superMat);
  mast.position.set(0, 12, -5.5);
  g.add(mast);
  const radar = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.7, 0.5), new THREE.MeshStandardMaterial({ color: 0xc2d4e2 }));
  radar.position.set(0, 17.8, -5.5);
  g.add(radar);

  return { group: g, radar, bridgeBlock: bridge };
}

function makeSubmarineMesh() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a333c, roughness: 0.55, metalness: 0.35 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x414e59, roughness: 0.6 });

  const hull = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 38, 12), bodyMat);
  hull.rotation.x = Math.PI / 2;
  g.add(hull);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(3.1, 12, 8), bodyMat);
  nose.scale.set(1, 0.85, 1.8);
  nose.position.z = -19;
  g.add(nose);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(3.1, 12, 10), bodyMat);
  tail.rotation.x = Math.PI / 2;
  tail.position.z = 24;
  g.add(tail);

  const sail = new THREE.Mesh(new THREE.BoxGeometry(2.8, 5.2, 10), trimMat);
  sail.position.set(0, 4.0, -2.5);
  g.add(sail);
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.5, 6), trimMat);
  scope.position.set(0, 7.6, -4.5);
  g.add(scope);

  const ringGeo = new THREE.RingGeometry(0.92, 1.0, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffd26b,
    transparent: true,
    opacity: 0.30,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const noiseRing = new THREE.Mesh(ringGeo, ringMat);
  noiseRing.position.y = 0.2;
  g.add(noiseRing);

  return { group: g, noiseRing, ringMat };
}

function makeFreighterMesh() {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x4b423c, roughness: 0.82 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x6b5c4d, roughness: 0.85 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xc2c8cc, roughness: 0.7 });
  const funnelMat = new THREE.MeshStandardMaterial({ color: 0x8a4732, roughness: 0.75 });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(12.2, 7.8, 64), hullMat);
  hull.position.y = 2.6;
  g.add(hull);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(8.0, 12.5, 4), hullMat);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.z = Math.PI / 4;
  bow.position.set(0, 2.6, -38);
  g.add(bow);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.8, 60), deckMat);
  deck.position.y = 6.7;
  g.add(deck);
  const house = new THREE.Mesh(new THREE.BoxGeometry(8.8, 7.6, 15), whiteMat);
  house.position.set(0, 10.6, 2);
  g.add(house);
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.3, 6.6, 10), funnelMat);
  funnel.position.set(0, 15.8, 4.5);
  g.add(funnel);
  for (const cz of [-17, 19]) {
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.6, 13), deckMat);
    cargo.position.set(0, 8.1, cz);
    g.add(cargo);
  }
  return g;
}

function makeBafflesTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(26, 14, 14, 0.72)';
  ctx.fillRect(0, 0, c.width, c.height);

  // Diagonal hatch warning stripes
  ctx.strokeStyle = 'rgba(210, 95, 70, 0.22)';
  ctx.lineWidth = 6;
  for (let i = -256; i < 768; i += 28) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 118, 92, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, c.width - 8, c.height - 8);

  ctx.fillStyle = 'rgba(255, 158, 128, 0.72)';
  ctx.font = '800 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('スクリュー死角', c.width * 0.5, c.height * 0.42);
  ctx.font = '700 20px monospace';
  ctx.fillStyle = 'rgba(255, 158, 128, 0.52)';
  ctx.fillText('聴音不可 (±45°)', c.width * 0.5, c.height * 0.60);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDomeCanvas(width = 1024, height = 384) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, tex };
}

function drawDomeTexture(bundle, contacts, {
  isSub = true,
  selfNoise = 0.2,
  elapsed = 0,
  title = '270° 聴音スクリーンドーム',
}) {
  const { canvas, ctx, tex } = bundle;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Subtle translucent dark-teal glass backdrop
  ctx.fillStyle = isSub ? 'rgba(6, 20, 24, 0.34)' : 'rgba(6, 18, 28, 0.40)';
  ctx.fillRect(0, 0, W, H);

  const padTop = 34;
  const padBot = 30;
  const gridH = H - padTop - padBot;
  const colW = W / DOME_COLS;
  const rowH = gridH / DOME_ROWS;

  // Faint self-noise static (clears completely when silent running!)
  if (selfNoise > 0.04) {
    const dots = Math.floor(selfNoise * 95);
    ctx.fillStyle = isSub
      ? `rgba(110, 215, 195, ${(selfNoise * 0.22).toFixed(3)})`
      : `rgba(130, 200, 240, ${(selfNoise * 0.22).toFixed(3)})`;
    for (let i = 0; i < dots; i++) {
      const s = Math.sin((elapsed * 19.3 + i * 12.9898) * 43.21) * 43758.5453;
      const sx = (s - Math.floor(s)) * W;
      const s2 = Math.sin((elapsed * 13.7 + i * 78.233) * 19.19) * 12456.1234;
      const sy = padTop + (s2 - Math.floor(s2)) * gridH;
      ctx.fillRect(sx, sy, 3 + (i % 4), 2);
    }
  }

  // Subtle grid lines
  ctx.strokeStyle = isSub ? 'rgba(92, 225, 198, 0.20)' : 'rgba(118, 204, 245, 0.22)';
  ctx.lineWidth = 1;
  for (let c = 0; c <= DOME_COLS; c++) {
    const x = c * colW;
    ctx.globalAlpha = c % 9 === 0 || Math.abs(c - DOME_COLS * 0.5) < 0.6 ? 1.0 : 0.45;
    ctx.beginPath();
    ctx.moveTo(x, padTop);
    ctx.lineTo(x, padTop + gridH);
    ctx.stroke();
  }
  ctx.globalAlpha = 1.0;
  for (let r = 0; r <= DOME_ROWS; r++) {
    const y = padTop + r * rowH;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Row labels on port/center/starboard edges
  ctx.font = '700 13px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isSub ? 'rgba(148, 242, 220, 0.62)' : 'rgba(165, 222, 250, 0.65)';
  for (let r = 0; r < DOME_ROWS; r++) {
    const cy = padTop + (r + 0.5) * rowH;
    ctx.textAlign = 'left';
    ctx.fillText(ROW_LABELS[r], 8, cy);
    ctx.textAlign = 'right';
    ctx.fillText(ROW_LABELS[r], W - 8, cy);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(200, 240, 235, 0.36)';
    ctx.fillText(ROW_LABELS[r], W * 0.5, cy);
    ctx.fillStyle = isSub ? 'rgba(148, 242, 220, 0.62)' : 'rgba(165, 222, 250, 0.65)';
  }

  // Title & azimuth labels
  ctx.font = '700 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = isSub ? 'rgba(155, 245, 224, 0.72)' : 'rgba(175, 225, 255, 0.75)';
  ctx.fillText(title, W * 0.5, 17);

  const azLabels = [
    { az: -135, text: '左舷後 -135°' },
    { az: -90, text: '左舷 -90°' },
    { az: -45, text: '-45°' },
    { az: 0, text: '艦首 0°' },
    { az: 45, text: '+45°' },
    { az: 90, text: '右舷 +90°' },
    { az: 135, text: '右舷後 +135°' },
  ];
  ctx.font = '700 12px monospace';
  for (const l of azLabels) {
    const u = (l.az + 135) / 270;
    const x = Math.max(46, Math.min(W - 46, u * W));
    ctx.fillStyle = l.az === 0 ? 'rgba(255, 235, 165, 0.85)' : 'rgba(180, 225, 230, 0.62)';
    ctx.fillText(l.text, x, H - 14);
  }

  // Highlight active contact cells (ONLY active sectors light up!)
  const maxAz = NAVY_DOME_MAX_AZ_RAD; // 135°
  const pulseFast = 0.65 + 0.35 * Math.sin(elapsed * 14);
  const pulseMed = 0.72 + 0.28 * Math.sin(elapsed * 7);

  const colorFor = (c) => {
    if (c.kind === 'echo' && typeof c.depthLayer === 'number') {
      return NAVY_DEPTH_LAYERS[c.depthLayer]?.color || '#5fd4ff';
    }
    switch (c.kind) {
      case 'convoy': return '#ffd166';
      case 'dd': return '#ff5a4a';
      case 'sub': return '#64f0c8';
      case 'decoy': return '#a2ffd8';
      case 'torpedo': return '#fff199';
      case 'charge': return '#ff8833';
      case 'blast': return '#e6faff';
      case 'ping': return '#ff5ea6';
      default: return '#8ef0dc';
    }
  };

  for (const c of contacts || []) {
    const u = (c.relAz + maxAz) / (2 * maxAz);
    const col = Math.max(0, Math.min(DOME_COLS - 1, Math.floor(u * DOME_COLS)));
    const baseRow = TIER_TO_ROW[c.tier] ?? 2;
    const color = colorFor(c);
    const alphaBase = Math.max(0.28, Math.min(1, c.strength || 0.6));
    const flicker = (c.kind === 'dd' || c.kind === 'charge' || c.kind === 'torpedo') ? pulseFast : pulseMed;

    const paintCell = (cc, rr, aScale = 1, label = null) => {
      if (cc < 0 || cc >= DOME_COLS || rr < 0 || rr >= DOME_ROWS) return;
      const x = cc * colW + 3;
      const y = padTop + rr * rowH + 3;
      const cw = colW - 6;
      const ch = rowH - 6;

      ctx.save();
      ctx.globalAlpha = Math.min(0.95, alphaBase * flicker * aScale);
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 16 * aScale;
      ctx.fillRect(x, y, cw, ch);
      ctx.shadowBlur = 0;

      // Crisp inner highlight border
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = Math.min(0.85, alphaBase * 0.72 * aScale);
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x + 1, y + 1, cw - 2, ch - 2);

      if (label) {
        ctx.globalAlpha = 0.96;
        ctx.fillStyle = '#071115';
        ctx.font = '800 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x + cw * 0.5, y + ch * 0.5);
      }
      ctx.restore();
    };

    const shortLabel = c.kind === 'echo' && typeof c.depthLayer === 'number'
      ? NAVY_DEPTH_LAYERS[c.depthLayer].short
      : (c.kind === 'convoy' ? '船'
        : c.kind === 'dd' ? '駆'
        : c.kind === 'torpedo' ? '雷'
        : c.kind === 'charge' ? '爆'
        : c.kind === 'ping' ? '波'
        : c.kind === 'blast' ? '衝'
        : '音');

    // Main sector glow + subtle bleed on strong contacts
    paintCell(col, baseRow, 1.0, shortLabel);
    if (c.strength > 0.65 && !c.overhead) {
      paintCell(col - 1, baseRow, 0.34);
      paintCell(col + 1, baseRow, 0.34);
    }
    if (c.overhead) {
      // Light up overhead row across nearby bow/center band
      paintCell(col, 0, 1.0, c.kind === 'charge' ? '爆' : '真上');
      paintCell(col - 1, 0, 0.45);
      paintCell(col + 1, 0, 0.45);
    }
  }

  // Outer frame border
  ctx.strokeStyle = isSub ? 'rgba(110, 236, 208, 0.52)' : 'rgba(130, 212, 250, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, padTop, W - 3, gridH);

  tex.needsUpdate = true;
}

function makeSubControlRoom() {
  const group = new THREE.Group();
  group.position.set(0, CONTROL_ORIGIN_Y, 0);

  const hullMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.72, metalness: 0.45, side: THREE.BackSide });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x383e45, roughness: 0.55, metalness: 0.62 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1b2025, roughness: 0.65, metalness: 0.55 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xb68b4c, roughness: 0.38, metalness: 0.75 });
  const redBulbMat = new THREE.MeshStandardMaterial({ color: 0xff4c38, emissive: 0xff2f1f, emissiveIntensity: 1.6 });

  // Riveted cylindrical pressure hull
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.45, 9.2, 24, 1, true), hullMat);
  hull.rotation.x = Math.PI / 2;
  group.add(hull);

  // End bulkheads with hatch rings
  for (const bz of [-4.5, 4.5]) {
    const wall = new THREE.Mesh(new THREE.CircleGeometry(3.5, 24), steelMat);
    wall.position.z = bz;
    wall.rotation.y = bz < 0 ? 0 : Math.PI;
    group.add(wall);
    const hatch = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.12, 8, 16), darkMetal);
    hatch.position.set(0, -0.1, bz + (bz < 0 ? 0.08 : -0.08));
    group.add(hatch);
  }

  // Structural pressure ribs
  for (const rz of [-3.4, -2.0, -0.6, 0.8, 2.2, 3.6]) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(3.32, 0.08, 8, 24), darkMetal);
    rib.position.z = rz;
    group.add(rib);
  }

  // Deck floor grating
  const floor = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.18, 9.2), new THREE.MeshStandardMaterial({ color: 0x1f2226, roughness: 0.85, metalness: 0.4 }));
  floor.position.y = -1.62;
  group.add(floor);

  // Overhead pipes (cool WW2 U-boat silhouette)
  for (const px of [-1.25, -0.85, 0.9, 1.32]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 8.8, 8), darkMetal);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(px, 2.18 + (Math.abs(px) > 1.1 ? -0.18 : 0.05), 0);
    group.add(pipe);
  }

  // Dim red combat lighting + flickering overhead bulb
  const ambient = new THREE.AmbientLight(0x281e24, 0.95);
  const redLight = new THREE.PointLight(0xff3e2c, 3.0, 12, 1.5);
  redLight.position.set(0, 2.0, -0.4);
  const fwdLight = new THREE.PointLight(0x6bdcc8, 0.85, 8, 1.8);
  fwdLight.position.set(0, 0.6, -2.1);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), redBulbMat);
  bulb.position.set(0, 2.38, -0.4);
  group.add(ambient, redLight, fwdLight, bulb);

  // Retractable periscope mast (slides up when periscopeReady!)
  const periGroup = new THREE.Group();
  const periTube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.8, 12), steelMat);
  const periCollar = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.05, 8, 16), brassMat);
  periCollar.rotation.x = Math.PI / 2;
  periCollar.position.y = -0.35;
  periGroup.add(periTube, periCollar);
  periGroup.position.set(0, 0.55, -2.85);
  group.add(periGroup);

  // Forward control console desk base
  const consoleBase = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.88, 0.72), darkMetal);
  consoleBase.position.set(0, -1.25, -2.05);
  group.add(consoleBase);

  // Engine telegraph lever (starboard forward) tracking throttleNotch (0..3)
  const telePivot = new THREE.Group();
  telePivot.position.set(1.18, -0.78, -2.02);
  const teleStem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.44, 8), brassMat);
  teleStem.position.y = 0.22;
  const teleKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.20, 10), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.4 }));
  teleKnob.rotation.z = Math.PI / 2;
  teleKnob.position.y = 0.44;
  telePivot.add(teleStem, teleKnob);
  const teleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.24, 0.14, 14), brassMat);
  teleBase.position.set(1.18, -0.79, -2.02);
  group.add(teleBase, telePivot);

  // Depth gauge & diving wheel (port forward) tracking depthY
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(-1.18, -0.68, -1.86);
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.035, 8, 18), brassMat);
  wheelGroup.add(wheelRim);
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.50, 6), brassMat);
    spoke.rotation.z = (i * Math.PI) / 4;
    wheelGroup.add(spoke);
  }
  group.add(wheelGroup);

  // Depth dial + needle
  const dialFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.26, 20),
    new THREE.MeshBasicMaterial({ color: 0x0c1c1e }),
  );
  dialFace.position.set(-0.62, -0.52, -2.06);
  const dialRing = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.025, 8, 20), brassMat);
  dialRing.position.copy(dialFace.position);
  const needlePivot = new THREE.Group();
  needlePivot.position.set(-0.62, -0.52, -2.04);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.21, 0.01), new THREE.MeshBasicMaterial({ color: 0x7dff9b }));
  needle.position.y = 0.09;
  needlePivot.add(needle);
  group.add(dialFace, dialRing, needlePivot);

  // Curved 270° transparent immersive screen-dome (NON-mirrored inward face)
  const domeCanvas = createDomeCanvas(1024, 384);
  const domeGeo = new THREE.CylinderGeometry(2.52, 2.52, 1.82, 48, 1, true, Math.PI * 0.25, Math.PI * 1.5);
  domeGeo.scale(-1, 1, 1);
  const domeMat = new THREE.MeshBasicMaterial({
    map: domeCanvas.tex,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.position.set(0, 0.34, 0);
  group.add(domeMesh);

  // Rear 90° stern baffles blind-spot arc
  const bafflesTex = makeBafflesTexture();
  const bafflesGeo = new THREE.CylinderGeometry(2.55, 2.55, 1.82, 16, 1, true, -Math.PI * 0.25, Math.PI * 0.5);
  bafflesGeo.scale(-1, 1, 1);
  const bafflesMat = new THREE.MeshBasicMaterial({
    map: bafflesTex,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const bafflesMesh = new THREE.Mesh(bafflesGeo, bafflesMat);
  bafflesMesh.position.set(0, 0.34, 0);
  group.add(bafflesMesh);

  // Steam burst puffs (visible when steamTimer > 0)
  const steamGroup = new THREE.Group();
  const steamPuffs = [];
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xe8eff5, transparent: true, opacity: 0.42, depthWrite: false });
  for (let i = 0; i < 14; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.18 + (i % 3) * 0.09, 8, 6), steamMat);
    steamPuffs.push({ mesh: puff, phase: i / 14, side: i % 2 === 0 ? -1 : 1 });
    steamGroup.add(puff);
  }
  steamGroup.visible = false;
  group.add(steamGroup);

  return {
    group,
    redLight,
    redBulbMat,
    periGroup,
    telePivot,
    wheelGroup,
    needlePivot,
    domeCanvas,
    steamGroup,
    steamPuffs,
  };
}

function makeDestroyerBridge() {
  const group = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4650, roughness: 0.65, metalness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x20272e, roughness: 0.72, metalness: 0.45 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xb68b4c, roughness: 0.4, metalness: 0.7 });

  // Lower bridge bulkhead apron (below eye line so bow turret & ocean are wide open!)
  const apronGeo = new THREE.CylinderGeometry(3.2, 3.2, 1.35, 24, 1, true, Math.PI * 0.35, Math.PI * 1.3);
  apronGeo.scale(-1, 1, 1);
  const apron = new THREE.Mesh(apronGeo, new THREE.MeshStandardMaterial({ color: 0x38434d, roughness: 0.75, side: THREE.DoubleSide }));
  apron.position.y = -1.25;
  group.add(apron);

  // Overhead armored visor roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.25, 3.8), darkMat);
  roof.position.set(0, 1.48, -1.2);
  group.add(roof);

  // Armored window mullions framing panoramic forward view
  for (const angleDeg of [-68, -34, 0, 34, 68]) {
    const rad = (angleDeg * Math.PI) / 180;
    const mx = Math.sin(rad) * 3.12;
    const mz = -Math.cos(rad) * 3.12;
    const post = new THREE.Mesh(new THREE.BoxGeometry(angleDeg === 0 ? 0.14 : 0.12, 2.25, 0.14), steelMat);
    post.position.set(mx, 0.42, mz);
    post.rotation.y = -rad;
    group.add(post);
  }

  // Forward console binnacle & brass telegraph lever
  const binnacle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.9, 12), brassMat);
  binnacle.position.set(0, -1.05, -1.75);
  group.add(binnacle);
  const telePivot = new THREE.Group();
  telePivot.position.set(1.15, -0.78, -1.55);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 8), brassMat);
  stem.position.y = 0.21;
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 8), darkMat);
  knob.rotation.z = Math.PI / 2;
  knob.position.y = 0.42;
  telePivot.add(stem, knob);
  group.add(telePivot);

  // Curved forward 270° translucent ASDIC / Hydrophone panel (low band to keep horizon crystal clear)
  const domeCanvas = createDomeCanvas(1024, 384);
  const domeGeo = new THREE.CylinderGeometry(2.65, 2.65, 0.96, 48, 1, true, Math.PI * 0.25, Math.PI * 1.5);
  domeGeo.scale(-1, 1, 1);
  const domeMat = new THREE.MeshBasicMaterial({
    map: domeCanvas.tex,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.position.set(0, -0.42, 0);
  group.add(domeMesh);

  return { group, telePivot, domeCanvas };
}

export class NavyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x526e84);
    this.scene.fog = new THREE.FogExp2(0x526e84, 0.00072);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / Math.max(1, window.innerHeight), 0.2, 3200);
    this._camPos = new THREE.Vector3(0, 80, 140);
    this._camLook = new THREE.Vector3(0, 0, 0);

    // Outdoor sky lighting
    const hemi = new THREE.HemisphereLight(0xb8d4e8, 0x162d3d, 0.95);
    const sun = new THREE.DirectionalLight(0xfff0d4, 1.35);
    sun.position.set(360, 520, 220);
    this.scene.add(hemi, sun);

    // Ocean surface
    this.oceanGeo = new THREE.PlaneGeometry(NAVY_MAP_HALF * 3.4, NAVY_MAP_HALF * 3.4, 36, 36);
    this.oceanGeo.rotateX(-Math.PI / 2);
    this.oceanMat = new THREE.MeshStandardMaterial({
      color: 0x1b4e6b,
      roughness: 0.34,
      metalness: 0.18,
      transparent: true,
      opacity: 0.90,
      side: THREE.DoubleSide,
    });
    this.oceanMesh = new THREE.Mesh(this.oceanGeo, this.oceanMat);
    this.scene.add(this.oceanMesh);

    // Thermocline plane (-48m)
    const thermoGeo = new THREE.PlaneGeometry(NAVY_MAP_HALF * 2.2, NAVY_MAP_HALF * 2.2);
    thermoGeo.rotateX(-Math.PI / 2);
    const thermo = new THREE.Mesh(
      thermoGeo,
      new THREE.MeshBasicMaterial({ color: 0x3b8fb8, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
    );
    thermo.position.y = NAVY_THERMOCLINE_Y;
    this.scene.add(thermo);

    // Sea floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(NAVY_MAP_HALF * 2.8, NAVY_MAP_HALF * 2.8).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x0a1c28, roughness: 1.0 }),
    );
    floor.position.y = -98;
    this.scene.add(floor);

    // Rocky islets
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x4b4f4a, roughness: 0.92 });
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x3d5438, roughness: 0.9 });
    for (const isle of NAVY_ISLETS) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(isle.r, isle.h + 24, 9), rockMat);
      m.position.set(isle.x, (isle.h - 24) * 0.5, isle.z);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(isle.r * 0.45, isle.r * 0.65, 5, 8), grassMat);
      cap.position.set(isle.x, isle.h * 0.35, isle.z);
      this.scene.add(m, cap);
    }

    // Ships
    this.ddRig = makeDestroyerMesh();
    this.scene.add(this.ddRig.group);
    this.subRig = makeSubmarineMesh();
    this.scene.add(this.subRig.group);
    this.convoyMeshes = new Map();

    // First-person interiors
    this.subControl = makeSubControlRoom();
    this.scene.add(this.subControl.group);
    this.ddBridge = makeDestroyerBridge();
    this.ddBridge.group.position.set(0, 11.4, -7.8);
    this.ddRig.group.add(this.ddBridge.group);

    // Dynamic FX
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);
    this._dynamicMeshes = [];
    this._tmpVec = new THREE.Vector3();
    this._surfaceBg = new THREE.Color(0x526e84);
    this._controlBg = new THREE.Color(0x0b0506);
  }

  resize(w, h) {
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
  }

  _clearDynamic() {
    for (const m of this._dynamicMeshes) {
      this.fxGroup.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    this._dynamicMeshes = [];
  }

  _addDynamic(mesh) {
    this.fxGroup.add(mesh);
    this._dynamicMeshes.push(mesh);
    return mesh;
  }

  _project(wx, wy, wz) {
    this._tmpVec.set(wx, wy, wz);
    this._tmpVec.project(this.camera);
    const inFront = this._tmpVec.z >= -1 && this._tmpVec.z <= 1;
    return {
      inFront,
      x: (this._tmpVec.x * 0.5 + 0.5) * this.canvas.clientWidth,
      y: (-this._tmpVec.y * 0.5 + 0.5) * this.canvas.clientHeight,
    };
  }

  render(snap, opts = {}, dt = 1 / 60) {
    const role = opts.role === 'dd' ? 'dd' : 'sub';
    const viewMode = opts.viewMode || (role === 'sub' ? 'control' : 'bridge');
    const lookYaw = opts.lookYaw ?? 0; // relative to bow in control/bridge; world yaw in periscope
    const lookPitch = opts.lookPitch ?? 0;
    const aimFocus = Boolean(opts.aimFocus);
    const t = snap.elapsed || 0;

    // Gentle ocean waves
    const posAttr = this.oceanGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const pz = posAttr.getZ(i);
      posAttr.setY(i, Math.sin(px * 0.01 + t * 0.9) * 1.15 + Math.cos(pz * 0.012 + t * 0.75) * 0.95);
    }
    posAttr.needsUpdate = true;

    // Update Destroyer
    this.ddRig.group.position.set(snap.dd.x, -snap.dd.sinkTimer * 2.2, snap.dd.z);
    this.ddRig.group.rotation.y = snap.dd.yaw;
    this.ddRig.group.rotation.z = snap.dd.alive ? Math.sin(t * 0.8) * 0.022 : 0.45;
    this.ddRig.radar.rotation.y = t * 2.2;
    this.ddBridge.group.visible = role === 'dd' && viewMode === 'bridge';
    this.ddRig.bridgeBlock.visible = !(role === 'dd' && viewMode === 'bridge');

    // Update Submarine
    this.subRig.group.position.set(snap.sub.x, snap.sub.depthY, snap.sub.z);
    this.subRig.group.rotation.y = snap.sub.yaw;
    this.subRig.group.rotation.x = snap.sub.alive ? Math.sin(t * 0.65) * 0.012 : -0.35;
    const showSubMesh = (role === 'sub' && viewMode === 'tactical') || snap.sub.periscopeReady || !snap.sub.alive;
    this.subRig.group.visible = showSubMesh && viewMode !== 'control' && viewMode !== 'periscope';

    this.subRig.noiseRing.visible = role === 'sub' && viewMode === 'tactical' && snap.sub.alive && snap.sub.noiseRadius > 2;
    if (this.subRig.noiseRing.visible) {
      const nr = snap.sub.noiseRadius;
      this.subRig.noiseRing.scale.set(nr, nr, nr);
      this.subRig.ringMat.opacity = 0.14 + Math.min(0.28, (nr / 480) * 0.28);
      this.subRig.ringMat.color.setHex(snap.sub.throttleNotch >= 3 ? 0xff7755 : 0xffd26b);
    }

    // Update Convoy freighters
    for (const c of snap.convoy) {
      let mesh = this.convoyMeshes.get(c.id);
      if (!mesh) {
        mesh = makeFreighterMesh();
        this.convoyMeshes.set(c.id, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = !c.escaped;
      mesh.position.set(c.x, -c.sinkTimer * 2.6, c.z);
      mesh.rotation.y = c.yaw;
      mesh.rotation.z = c.alive ? Math.sin(t * 0.55 + c.baseX) * 0.02 : 0.5;
    }

    // Dynamic FX
    this._clearDynamic();
    const drawWake = (pts, color) => {
      if (pts.length < 2) return;
      const arr = [];
      for (const p of pts) arr.push(p.x, 0.7, p.z);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.52 });
      this._addDynamic(new THREE.Line(geo, mat));
    };
    drawWake(snap.dd.wake, 0xd9edf7);
    if (role === 'sub' || snap.sub.periscopeReady) drawWake(snap.sub.wake, 0xc9e8f2);

    // Expanding sonar wave rings
    for (const w of snap.sonarWaves) {
      const geo = new THREE.RingGeometry(Math.max(1, w.radius - 7), w.radius, 56);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x56f0d8,
        transparent: true,
        opacity: Math.max(0.05, 0.65 * (1 - w.radius / w.maxRadius)),
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(w.x, 2.0, w.z);
      this._addDynamic(m);
    }

    // DD colored depth sonar echoes in 3D world
    if (role === 'dd') {
      for (const e of snap.sonarEchoes) {
        const layer = NAVY_DEPTH_LAYERS[e.depthLayer] || NAVY_DEPTH_LAYERS[1];
        const alpha = Math.max(0.18, e.timer / e.maxTimer);
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(14, 12, 8),
          new THREE.MeshBasicMaterial({ color: layer.color, transparent: true, opacity: alpha * 0.75 }),
        );
        orb.position.set(e.x, 4, e.z);
        this._addDynamic(orb);

        const pGeo = new THREE.RingGeometry(16, 23, 32);
        pGeo.rotateX(-Math.PI / 2);
        const ring = new THREE.Mesh(
          pGeo,
          new THREE.MeshBasicMaterial({ color: layer.color, transparent: true, opacity: alpha * 0.85, side: THREE.DoubleSide, depthWrite: false }),
        );
        ring.position.set(e.x, 1.2, e.z);
        this._addDynamic(ring);
      }
    }

    // Torpedoes + white bubble wakes
    for (const tp of snap.torpedoes) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(1.0, 1.0, 10, 6).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffd86b }),
      );
      m.position.set(tp.x, 0.5, tp.z);
      m.rotation.y = tp.yaw;
      this._addDynamic(m);
      drawWake(tp.trail, 0xffffff);
    }

    // Sinking depth charges
    for (const dc of snap.depthCharges) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.1, 2.8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff9b54 }),
      );
      m.position.set(dc.x, dc.y, dc.z);
      this._addDynamic(m);
    }

    // Smoke clouds
    for (const s of snap.smokes) {
      const alpha = Math.min(0.62, (s.timer / s.maxTimer) * 0.75);
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(s.radius * 0.85, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xd2dce4, transparent: true, opacity: alpha, depthWrite: false }),
      );
      m.scale.y = 0.42;
      m.position.set(s.x, 12, s.z);
      this._addDynamic(m);
    }

    // Towering water plumes
    for (const b of snap.blasts) {
      const frac = 1 - b.timer / b.maxTimer;
      const alpha = Math.max(0, 1 - frac * 0.95);
      const h = (b.kind === 'torpedo' ? 84 : 70) * Math.sin(Math.min(1, frac * 1.4) * Math.PI * 0.75);
      const r = b.radius * (0.45 + frac * 0.85);
      const plume = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.25, r * 0.72, Math.max(2, h), 10),
        new THREE.MeshBasicMaterial({ color: 0xeef8ff, transparent: true, opacity: alpha * 0.88, depthWrite: false }),
      );
      plume.position.set(b.x, h * 0.5, b.z);
      this._addDynamic(plume);
    }

    // Oil slicks
    for (const o of snap.oilSlicks) {
      const geo = new THREE.CircleGeometry(o.radius, 24);
      geo.rotateX(-Math.PI / 2);
      const slick = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x0c0e12, transparent: true, opacity: 0.65, depthWrite: false }));
      slick.position.set(o.x, 0.9, o.z);
      this._addDynamic(slick);
    }

    // --- Camera & Interior Updates ---
    this.subControl.group.visible = role === 'sub' && viewMode === 'control';
    let targetFov = 62;

    if (role === 'sub' && viewMode === 'control') {
      this.scene.background.copy(this._controlBg);
      this.scene.fog.color.copy(this._controlBg);
      this.scene.fog.density = 0.04;

      // Update Control Room instruments & damage feedback
      const sub = snap.sub;
      this.subControl.telePivot.rotation.x = -0.58 + sub.throttleNotch * 0.38;
      this.subControl.wheelGroup.rotation.z = -(sub.depthY / 65) * Math.PI * 2.2;
      const depthFrac = Math.max(0, Math.min(1, (-sub.depthY - 5.5) / 60));
      this.subControl.needlePivot.rotation.z = -Math.PI * 0.75 + depthFrac * Math.PI * 1.5;

      // Slide periscope mast up smoothly when ascending to shallow
      const periFrac = Math.max(0, Math.min(1, 1 - (-sub.depthY - 5.5) / 28));
      this.subControl.periGroup.position.y = -0.6 + periFrac * 1.55;

      // Flickering combat lamp on nearby depth-charge blast or active sonar hit
      let lampScale = 1.0;
      if (sub.lampFlicker > 0) {
        lampScale = Math.sin(t * 53) > 0.15 ? 0.25 : 1.35;
      }
      this.subControl.redLight.intensity = 3.0 * lampScale;
      this.subControl.redBulbMat.emissiveIntensity = 1.6 * lampScale;

      // Steam puffs from overhead pipes
      this.subControl.steamGroup.visible = sub.steamTimer > 0;
      if (sub.steamTimer > 0) {
        for (const p of this.subControl.steamPuffs) {
          const cyc = (t * 0.85 + p.phase) % 1;
          p.mesh.position.set(p.side * (1.05 + cyc * 0.5), 2.0 - cyc * 2.6, -1.6 + (p.phase - 0.5) * 2.4);
          p.mesh.scale.setScalar(0.6 + cyc * 1.8);
        }
      }

      // Refresh live 270° screen-dome texture
      drawDomeTexture(this.subControl.domeCanvas, snap.subDomeContacts, {
        isSub: true,
        selfNoise: sub.throttleNotch / 3,
        elapsed: t,
        title: `270° 聴音スクリーンドーム ｜ ${sub.throttleNotch === 0 ? '静寂聴音クリア' : '自艦スクリュー雑音'}`,
      });

      // Micro-shake on hull shockwave
      const shk = sub.shake || 0;
      const sx = shk > 0 ? Math.sin(t * 61.3) * shk * 0.10 : 0;
      const sy = shk > 0 ? Math.cos(t * 73.1) * shk * 0.08 : 0;
      this.camera.position.set(sx, CONTROL_ORIGIN_Y + 0.16 + sy, 0.28);
      const lookX = -Math.sin(lookYaw) * 2.8;
      const lookZ = -Math.cos(lookYaw) * 2.8;
      this.camera.lookAt(lookX, CONTROL_ORIGIN_Y + 0.22 + Math.sin(lookPitch) * 1.6, lookZ);
      targetFov = 70;
    } else if (role === 'sub' && viewMode === 'periscope') {
      this.scene.background.copy(this._surfaceBg);
      this.scene.fog.color.copy(this._surfaceBg);
      this.scene.fog.density = 0.00072;
      this.oceanMat.opacity = 0.90;

      const f = forwardFromYaw(lookYaw);
      this.camera.position.set(snap.sub.x, 4.6, snap.sub.z);
      this.camera.lookAt(snap.sub.x + f.x * 240, 4.6 + Math.sin(lookPitch) * 120, snap.sub.z + f.z * 240);
      targetFov = aimFocus ? 26 : 44;
    } else if (role === 'dd' && viewMode === 'bridge') {
      this.scene.background.copy(this._surfaceBg);
      this.scene.fog.color.copy(this._surfaceBg);
      this.scene.fog.density = 0.00072;
      this.oceanMat.opacity = 0.90;

      // Update DD bridge controls & 270° ASDIC panel
      this.ddBridge.telePivot.rotation.x = -0.58 + snap.dd.throttleNotch * 0.38;
      drawDomeTexture(this.ddBridge.domeCanvas, snap.ddDomeContacts, {
        isSub: false,
        selfNoise: snap.dd.selfNoise,
        elapsed: t,
        title: `270° ASDIC / 水中聴音パネル ｜ 自艦騒音 ${Math.round(snap.dd.selfNoise * 100)}%`,
      });

      this.ddRig.group.updateMatrixWorld(true);
      const bridgeWorldPos = new THREE.Vector3(0, 11.7, -7.8).applyMatrix4(this.ddRig.group.matrixWorld);
      const worldLookYaw = snap.dd.yaw + lookYaw;
      const f = forwardFromYaw(worldLookYaw);
      this.camera.position.copy(bridgeWorldPos);
      this.camera.lookAt(
        bridgeWorldPos.x + f.x * 200,
        bridgeWorldPos.y - 3.5 + Math.sin(lookPitch) * 130,
        bridgeWorldPos.z + f.z * 200,
      );
      targetFov = aimFocus ? 26 : 66;
    } else {
      // Tactical elevated overview
      const player = role === 'sub' ? snap.sub : snap.dd;
      this.scene.background.copy(this._surfaceBg);
      this.scene.fog.color.copy(this._surfaceBg);
      this.scene.fog.density = 0.00055;
      this.oceanMat.opacity = role === 'sub' ? 0.65 : 0.90;

      const goalPos = new THREE.Vector3(player.x, 480, player.z + 340);
      const goalLook = new THREE.Vector3(player.x, 0, player.z - 60);
      this._camPos.lerp(goalPos, 1 - Math.exp(-8 * dt));
      this._camLook.lerp(goalLook, 1 - Math.exp(-8 * dt));
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      targetFov = 54;
    }

    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 10);
    this.camera.updateProjectionMatrix();

    this.renderer.render(this.scene, this.camera);

    const projectedConvoy = snap.convoy
      .filter((c) => c.alive && !c.escaped)
      .map((c) => ({ ...c, screen: this._project(c.x, 8, c.z) }));
    const projectedDd = { ...snap.dd, screen: this._project(snap.dd.x, 10, snap.dd.z) };
    const projectedEchoes = snap.sonarEchoes.map((e) => ({ ...e, screen: this._project(e.x, 6, e.z) }));

    return { projectedConvoy, projectedDd, projectedEchoes, project: (x, y, z) => this._project(x, y, z) };
  }
}
