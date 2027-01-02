import * as THREE from 'three';
import { getAircraftSpec } from '../shared/aircraftTypes.js';
import { createCockpitInterior } from './cockpitPanel.js';

/**
 * Generate procedural panel-line & rivet skin texture tuned per aircraft preset.
 */
function createSkinTexture(baseHex, seedInit = 101) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const panels = [64, 128, 192, 256, 320, 384, 448];
  let seed = seedInit;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y += 64) {
    for (let x = 0; x < size; x += 64) {
      const shade = Math.floor((rand() - 0.5) * 18);
      ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 255})` : `rgba(0,0,0,${-shade / 255})`;
      ctx.fillRect(x, y, 64, 64);
    }
  }

  ctx.strokeStyle = 'rgba(20, 26, 28, 0.38)';
  ctx.lineWidth = 1.6;
  for (const p of panels) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (const p of panels) {
    for (let i = 6; i < size; i += 14) {
      ctx.fillRect(p + 3, i, 2, 2);
      ctx.fillRect(p - 5, i, 2, 2);
      ctx.fillRect(i, p + 3, 2, 2);
      ctx.fillRect(i, p - 5, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = 8;
  return tex;
}

let _cachedSkinBumpTex = null;

function getSkinBumpTexture() {
  if (_cachedSkinBumpTex) return _cachedSkinBumpTex;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // Faint brushed aluminum micro-grain streaks
  let seed = 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 18 + rand() * 64;
    const bright = rand() > 0.5;
    ctx.strokeStyle = bright ? 'rgba(155,155,155,0.14)' : 'rgba(100,100,100,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y);
    ctx.stroke();
  }

  // Recessed panel seams matching createSkinTexture grid
  const panels = [64, 128, 192, 256, 320, 384, 448];
  ctx.strokeStyle = 'rgba(36,36,36,0.9)';
  ctx.lineWidth = 1.6;
  for (const p of panels) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Raised rivet dots along panel borders
  ctx.fillStyle = 'rgba(225,225,225,0.65)';
  for (const p of panels) {
    for (let i = 6; i < size; i += 14) {
      ctx.fillRect(p + 3, i, 2, 2);
      ctx.fillRect(p - 5, i, 2, 2);
      ctx.fillRect(i, p + 3, 2, 2);
      ctx.fillRect(i, p - 5, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = 8;
  _cachedSkinBumpTex = tex;
  return tex;
}

function createPropBlurTexture(tipStyle = 'yellow', chordScale = 1.0) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);

  const bodyAlpha = Math.min(0.32, 0.14 * chordScale);
  const baseGrad = ctx.createRadialGradient(cx, cy, 42, cx, cy, 248);
  baseGrad.addColorStop(0.0, 'rgba(20,22,26,0.0)');
  baseGrad.addColorStop(0.18, `rgba(24,26,30,${(bodyAlpha * 1.15).toFixed(3)})`);
  baseGrad.addColorStop(0.55, `rgba(32,36,42,${bodyAlpha.toFixed(3)})`);
  baseGrad.addColorStop(0.84, `rgba(35,38,42,${(bodyAlpha * 1.05).toFixed(3)})`);
  if (tipStyle === 'red_double') {
    // IJN Zero: crisp red double warning rings
    baseGrad.addColorStop(0.865, 'rgba(210,44,44,0.52)');
    baseGrad.addColorStop(0.900, 'rgba(210,44,44,0.56)');
    baseGrad.addColorStop(0.915, 'rgba(30,34,38,0.12)');
    baseGrad.addColorStop(0.930, 'rgba(210,44,44,0.56)');
    baseGrad.addColorStop(0.968, 'rgba(210,44,44,0.54)');
    baseGrad.addColorStop(0.992, 'rgba(210,44,44,0.0)');
  } else if (tipStyle === 'white_yellow') {
    // Luftwaffe Fw 190: cream/white outer ring + warm yellow band
    baseGrad.addColorStop(0.870, 'rgba(245,204,70,0.52)');
    baseGrad.addColorStop(0.920, 'rgba(245,238,210,0.58)');
    baseGrad.addColorStop(0.968, 'rgba(245,238,210,0.52)');
    baseGrad.addColorStop(0.992, 'rgba(245,238,210,0.0)');
  } else if (tipStyle === 'wood_brass') {
    // Savoia S.21: warm lacquered wood disc + subtle brass leading rim
    baseGrad.addColorStop(0.875, 'rgba(182,126,64,0.44)');
    baseGrad.addColorStop(0.945, 'rgba(224,188,104,0.50)');
    baseGrad.addColorStop(0.985, 'rgba(224,188,104,0.10)');
  } else if (tipStyle === 'polished_metal') {
    // Curtiss R3C-0: bright spun-aluminum racing prop arc
    baseGrad.addColorStop(0.875, 'rgba(218,228,240,0.44)');
    baseGrad.addColorStop(0.955, 'rgba(240,245,250,0.52)');
    baseGrad.addColorStop(0.985, 'rgba(240,245,250,0.12)');
  } else {
    baseGrad.addColorStop(0.875, 'rgba(245,202,66,0.52)');
    baseGrad.addColorStop(0.955, 'rgba(250,214,82,0.56)');
    baseGrad.addColorStop(0.985, 'rgba(250,214,82,0.14)');
  }
  baseGrad.addColorStop(1.0, 'rgba(250,214,82,0.0)');
  ctx.fillStyle = baseGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 250, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 2; i++) {
    const baseAngle = i * Math.PI + 0.55;
    for (const half of [-0.42, 0.42]) {
      const a = baseAngle + half * 0.15;
      const g = ctx.createRadialGradient(cx, cy, 48, cx, cy, 225);
      g.addColorStop(0.0, 'rgba(235,242,250,0.0)');
      g.addColorStop(0.35, 'rgba(235,242,250,0.20)');
      g.addColorStop(0.75, 'rgba(235,242,250,0.08)');
      g.addColorStop(1.0, 'rgba(235,242,250,0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, 228, a - 0.18, a + 0.18);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPropStrobeTexture(bladeCount = 4, tipStyle = 'yellow', chordScale = 1.0) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);

  const widthMul = Math.min(1.5, Math.max(0.75, chordScale));
  const rgbTip = tipStyle === 'red_double'
    ? '220,52,48'
    : tipStyle === 'white_yellow'
      ? '242,232,190'
      : tipStyle === 'wood_brass'
        ? '216,178,96'
        : tipStyle === 'polished_metal'
          ? '232,240,248'
          : '248,210,72';

  for (let i = 0; i < bladeCount; i++) {
    const centerA = (i * Math.PI * 2) / bladeCount;
    const steps = 14;
    for (let s = -steps; s <= steps; s++) {
      const frac = 1 - Math.abs(s) / (steps + 1);
      const a0 = centerA + s * 0.024 * widthMul - 0.015 * widthMul;
      const a1 = centerA + s * 0.024 * widthMul + 0.015 * widthMul;
      const grad = ctx.createRadialGradient(cx, cy, 46, cx, cy, 248);
      grad.addColorStop(0, 'rgba(20,22,26,0)');
      grad.addColorStop(0.22, `rgba(22,24,28,${0.08 * widthMul * frac * frac})`);
      grad.addColorStop(0.84, `rgba(26,28,32,${0.06 * widthMul * frac * frac})`);
      grad.addColorStop(0.88, `rgba(${rgbTip},${0.20 * frac * frac})`);
      grad.addColorStop(0.96, `rgba(${rgbTip},${0.15 * frac * frac})`);
      grad.addColorStop(1, `rgba(${rgbTip},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, 248, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPropBladeTexture(tipStyle = 'yellow') {
  const w = 128;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (tipStyle === 'red_double') {
    // IJN metallic dark silver-grey blade + two crisp red warning bands
    ctx.fillStyle = '#31363b';
    ctx.fillRect(0, 0, w, h);
    const edgeGrad = ctx.createLinearGradient(0, 0, 32, 0);
    edgeGrad.addColorStop(0, 'rgba(210,218,226,0.62)');
    edgeGrad.addColorStop(1, 'rgba(210,218,226,0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 34, h);
    ctx.fillStyle = '#cc2828';
    ctx.fillRect(0, 14, w, 26);
    ctx.fillRect(0, 56, w, 26);
  } else if (tipStyle === 'white_yellow') {
    // Luftwaffe RLM 70 dark green-black blade + white/yellow tip stripes
    ctx.fillStyle = '#1c231e';
    ctx.fillRect(0, 0, w, h);
    const edgeGrad = ctx.createLinearGradient(0, 0, 22, 0);
    edgeGrad.addColorStop(0, 'rgba(175,186,180,0.38)');
    edgeGrad.addColorStop(1, 'rgba(175,186,180,0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 24, h);
    ctx.fillStyle = '#f2f0e4';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = '#f0c43a';
    ctx.fillRect(0, 34, w, 34);
  } else if (tipStyle === 'wood_brass') {
    // Lacquered walnut/mahogany propeller with brass tip sheathing
    const woodGrad = ctx.createLinearGradient(0, 0, w, 0);
    woodGrad.addColorStop(0, '#5a321c');
    woodGrad.addColorStop(0.5, '#8c5128');
    woodGrad.addColorStop(1, '#522c17');
    ctx.fillStyle = woodGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d4aa4f';
    ctx.fillRect(0, 0, w, 58);
    ctx.fillStyle = '#b48734';
    ctx.fillRect(0, 0, 14, 190);
  } else if (tipStyle === 'polished_metal') {
    // Bright polished silver-aluminum racing prop blade
    const metGrad = ctx.createLinearGradient(0, 0, w, 0);
    metGrad.addColorStop(0, '#9ba6b2');
    metGrad.addColorStop(0.45, '#e8eef5');
    metGrad.addColorStop(1, '#8c96a2');
    ctx.fillStyle = metGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#20262c';
    ctx.fillRect(0, h - 72, w, 72);
  } else {
    ctx.fillStyle = '#1b1e22';
    ctx.fillRect(0, 0, w, h);
    const edgeGrad = ctx.createLinearGradient(0, 0, 20, 0);
    edgeGrad.addColorStop(0, 'rgba(180,190,200,0.45)');
    edgeGrad.addColorStop(1, 'rgba(180,190,200,0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 22, h);
    ctx.fillStyle = '#f2c63d';
    ctx.fillRect(0, 0, w, 64);
    ctx.fillStyle = '#141619';
    ctx.fillRect(0, 64, w, 8);
    ctx.fillStyle = '#b93434';
    ctx.fillRect(10, 150, w - 20, 6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpiralSpinnerTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b1f23';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#f2f4f0';
  ctx.lineWidth = 44;
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = t * w * 1.15;
    const y = (1 - t) * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = t * w * 1.15 - w;
    const y = (1 - t) * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createPropBladeGeometry(propRadius = 1.60, chordScale = 1.0) {
  const baseStations = [
    [0.22, 0.088, 0.056, 46],
    [0.36, 0.125, 0.046, 42],
    [0.58, 0.195, 0.036, 36],
    [0.86, 0.218, 0.028, 30],
    [1.16, 0.205, 0.022, 25],
    [1.40, 0.158, 0.016, 21],
    [1.54, 0.095, 0.011, 18],
    [1.59, 0.030, 0.006, 17],
  ];
  const radialScale = (propRadius - 0.22) / (1.59 - 0.22);
  const stations = baseStations.map(([r, c, th, tw]) => [
    0.22 + (r - 0.22) * radialScale,
    c * chordScale,
    th * (0.65 + 0.35 * chordScale),
    tw,
  ]);
  const profSegs = 12;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < stations.length; i++) {
    const [r, chord, thick, twistDeg] = stations[i];
    const twist = (twistDeg * Math.PI) / 180;
    const cosT = Math.cos(twist);
    const sinT = Math.sin(twist);
    const v = 1 - (r - 0.22) / (propRadius - 0.22);

    for (let j = 0; j <= profSegs; j++) {
      const a = (j / profSegs) * Math.PI * 2;
      const lx = Math.cos(a) * chord * 0.5;
      const lz = Math.sin(a) * thick * 0.5;
      const wx = lx * cosT + lz * sinT;
      const wz = -lx * sinT + lz * cosT;
      positions.push(wx, r, wz);
      uvs.push(Math.cos(a) * 0.5 + 0.5, v);
    }
  }

  const stride = profSegs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < profSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createBoatHullGeometry(stations, segs = 24, cockpitCutout = null, topHex = 0xc62323, bottomHex = 0xf2ecdc, chineSin = -0.22) {
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  const cTop = new THREE.Color(topHex);
  const cBot = new THREE.Color(bottomHex);

  for (let i = 0; i < stations.length; i++) {
    const [z, rx, ryTop, ryBot, yOff] = stations[i];
    const v = i / (stations.length - 1);
    for (let j = 0; j <= segs; j++) {
      const u = j / segs;
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      let x;
      let y;
      if (s >= 0) {
        x = c * rx;
        y = s * ryTop + yOff;
      } else {
        const k = -s; // 0 at chine .. 1 at V-keel
        x = Math.sign(c) * Math.pow(Math.abs(c), 0.72) * rx;
        y = -Math.pow(k, 0.78) * ryBot + yOff;
      }
      positions.push(x, y, z);
      const col = s >= chineSin ? cTop : cBot;
      colors.push(col.r, col.g, col.b);
      uvs.push(u * 2, v * 2.4);
    }
  }

  const rowStride = segs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    const z0 = stations[i][0];
    const z1 = stations[i + 1][0];
    const inCockpitZ = cockpitCutout && z0 >= cockpitCutout.zMin && z1 <= cockpitCutout.zMax;
    for (let j = 0; j < segs; j++) {
      if (inCockpitZ) {
        const midTheta = ((j + 0.5) / segs) * Math.PI * 2;
        if (Math.sin(midTheta) > (cockpitCutout.sinMin ?? 0.22)) continue;
      }
      const a = i * rowStride + j;
      const b = (i + 1) * rowStride + j;
      const c = (i + 1) * rowStride + (j + 1);
      const d = i * rowStride + (j + 1);
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createLoftedStations(stations, segs = 22, cockpitCutout = null) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < stations.length; i++) {
    const [z, rx, ryTop, ryBot, yOff] = stations[i];
    const v = i / (stations.length - 1);
    for (let j = 0; j <= segs; j++) {
      const u = j / segs;
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const ry = s >= 0 ? ryTop : ryBot;
      positions.push(c * rx, s * ry + yOff, z);
      uvs.push(u * 2, v * 2.4);
    }
  }

  const rowStride = segs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    const z0 = stations[i][0];
    const z1 = stations[i + 1][0];
    const inCockpitZ = cockpitCutout && z0 >= cockpitCutout.zMin && z1 <= cockpitCutout.zMax;
    for (let j = 0; j < segs; j++) {
      if (inCockpitZ) {
        const midTheta = ((j + 0.5) / segs) * Math.PI * 2;
        if (Math.sin(midTheta) > (cockpitCutout.sinMin ?? 0.22)) continue;
      }
      const a = i * rowStride + j;
      const b = (i + 1) * rowStride + j;
      const c = (i + 1) * rowStride + (j + 1);
      const d = i * rowStride + (j + 1);
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createLoftedFuselage(noseStyle = 'inline') {
  const isRadial = noseStyle === 'radial';
  const stations = isRadial
    ? [
        [-2.78, 0.56, 0.56, 0.56, -0.01], // blunt radial cowling opening lip
        [-2.50, 0.68, 0.68, 0.68, 0.00],
        [-1.95, 0.72, 0.71, 0.71, 0.00],
        [-1.25, 0.70, 0.69, 0.68, 0.01],
        [-0.65, 0.64, 0.62, 0.60, 0.02],
        [0.05, 0.62, 0.54, 0.56, 0.01],
        [0.75, 0.58, 0.50, 0.53, 0.02],
        [1.45, 0.52, 0.52, 0.48, 0.05],
        [2.25, 0.43, 0.48, 0.40, 0.09],
        [3.15, 0.33, 0.40, 0.30, 0.13],
        [4.05, 0.22, 0.30, 0.20, 0.17],
        [4.75, 0.11, 0.19, 0.10, 0.20],
        [4.96, 0.03, 0.06, 0.03, 0.21],
      ]
    : [
        [-3.05, 0.36, 0.36, 0.36, -0.02],
        [-2.65, 0.48, 0.47, 0.45, -0.01],
        [-2.05, 0.56, 0.54, 0.52, 0.00],
        [-1.35, 0.61, 0.59, 0.56, 0.01],
        [-0.65, 0.63, 0.61, 0.58, 0.02],
        [0.05, 0.62, 0.54, 0.56, 0.01],
        [0.75, 0.58, 0.50, 0.53, 0.02],
        [1.45, 0.52, 0.52, 0.48, 0.05],
        [2.25, 0.43, 0.48, 0.40, 0.09],
        [3.15, 0.33, 0.40, 0.30, 0.13],
        [4.05, 0.22, 0.30, 0.20, 0.17],
        [4.75, 0.11, 0.19, 0.10, 0.20],
        [4.96, 0.03, 0.06, 0.03, 0.21],
      ];
  return createLoftedStations(stations, 22, { zMin: -0.66, zMax: 0.76, sinMin: 0.22 });
}

function buildPropellerAssembly({
  vis,
  isBlue,
  matNose,
  matDark,
  propBlurTex,
  propStrobeTex,
  propBladeTex,
  reverseSpin = false,
  faceAft = false,
}) {
  const propRadius = vis.propRadius || 1.60;
  const chordScale = vis.bladeChordScale || 1.0;
  const spinnerStyle = vis.spinnerStyle || 'long_pointed';
  const spinnerLen = vis.spinnerLen || (vis.noseStyle === 'radial' ? 0.62 : 0.86);
  const spinnerRadius = vis.spinnerRadius || 0.36;

  const group = new THREE.Group();
  if (faceAft) {
    group.rotation.y = Math.PI;
  }

  const backplateGeo = new THREE.CylinderGeometry(spinnerRadius * 1.01, spinnerRadius * 1.01, 0.06, 24);
  backplateGeo.rotateX(Math.PI / 2);
  const backplate = new THREE.Mesh(backplateGeo, new THREE.MeshStandardMaterial({ color: 0xadb6bf, roughness: 0.32, metalness: 0.82 }));
  backplate.position.z = -0.02;
  group.add(backplate);

  // Iconic Fw 190 12-blade radial cooling fan inside cowling lip
  if (spinnerStyle === 'spiral') {
    const fanBladeGeo = new THREE.BoxGeometry(0.065, 0.38, 0.018);
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI * 2) / 12;
      const fb = new THREE.Mesh(fanBladeGeo, matDark);
      fb.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0.09);
      fb.rotation.z = a - Math.PI / 2;
      fb.rotation.x = 0.35;
      group.add(fb);
    }
  }

  const spinnerPower = spinnerStyle === 'compact_round' ? 0.42 : spinnerStyle === 'pointed_cone' || spinnerStyle === 'rear_pusher_cone' ? 0.68 : 0.54;
  const spinnerPts = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const r = Math.pow(t, spinnerPower) * spinnerRadius;
    spinnerPts.push(new THREE.Vector2(Math.max(0.004, r), (1 - t) * spinnerLen));
  }
  const spinnerGeo = new THREE.LatheGeometry(spinnerPts, 24);
  spinnerGeo.rotateX(-Math.PI / 2);
  const isSpiralSpinner = spinnerStyle === 'spiral' || spinnerStyle === 'bf109_spiral';
  const spinnerMat = isSpiralSpinner
    ? new THREE.MeshStandardMaterial({ map: createSpiralSpinnerTexture(), roughness: 0.38, metalness: 0.25 })
    : matNose;
  const spinner = new THREE.Mesh(spinnerGeo, spinnerMat);
  spinner.position.z = -0.04;
  group.add(spinner);

  // Signature Bf 109 K-4 central motor-cannon bore through spinner tip
  if (spinnerStyle === 'bf109_spiral') {
    const boreGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.08, 12);
    boreGeo.rotateX(Math.PI / 2);
    const bore = new THREE.Mesh(boreGeo, matDark);
    bore.position.z = -spinnerLen - 0.01;
    group.add(bore);
  }

  if (!isSpiralSpinner) {
    const spinnerBandGeo = new THREE.CylinderGeometry(spinnerRadius * 0.90, spinnerRadius * 0.995, spinnerLen * 0.17, 24, 1, true);
    spinnerBandGeo.rotateX(Math.PI / 2);
    const spinnerBand = new THREE.Mesh(
      spinnerBandGeo,
      new THREE.MeshStandardMaterial({
        color: isBlue ? vis.spinnerBandBlue : vis.spinnerBandRed,
        roughness: 0.35,
        metalness: 0.3,
      })
    );
    spinnerBand.position.z = -0.14;
    group.add(spinnerBand);
  }

  const bladeGeo = createPropBladeGeometry(propRadius, chordScale);
  const bladeMat = new THREE.MeshStandardMaterial({
    map: propBladeTex,
    roughness: 0.42,
    metalness: 0.35,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide,
  });
  const cuffGeo = new THREE.CylinderGeometry(0.052, 0.064, 0.14, 10);
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0x252a30, roughness: 0.5, metalness: 0.6, transparent: true, opacity: 0.45 });
  const bladeHubGroup = new THREE.Group();
  bladeHubGroup.position.z = -0.22;
  for (let i = 0; i < vis.propBlades; i++) {
    const bladeWrap = new THREE.Group();
    bladeWrap.rotation.z = (i * Math.PI * 2) / vis.propBlades;
    const cuff = new THREE.Mesh(cuffGeo, cuffMat);
    cuff.position.y = 0.26;
    bladeWrap.add(cuff);
    bladeWrap.add(new THREE.Mesh(bladeGeo, bladeMat));
    bladeHubGroup.add(bladeWrap);
  }
  group.add(bladeHubGroup);

  const blurDisc = new THREE.Mesh(
    new THREE.CircleGeometry(propRadius, 40),
    new THREE.MeshBasicMaterial({ map: propBlurTex, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
  );
  blurDisc.position.z = -0.21;
  blurDisc.renderOrder = 2;
  group.add(blurDisc);

  const strobeDisc = new THREE.Mesh(
    new THREE.CircleGeometry(propRadius, 40),
    new THREE.MeshBasicMaterial({ map: propStrobeTex, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })
  );
  strobeDisc.position.z = -0.24;
  strobeDisc.renderOrder = 2;
  group.add(strobeDisc);

  return { group, bladeMat, cuffMat, blurDisc, strobeDisc, spinDir: reverseSpin ? -1 : 1 };
}

function buildExteriorCanopy(canopyStyle, matCanopy, matDark) {
  const exteriorCanopyGroup = new THREE.Group();
  const isOpenCockpit = canopyStyle === 'open_savoia' || canopyStyle === 'open_curtiss';
  if (isOpenCockpit) {
    // Compact low open-cockpit windscreen + pilot + flowing vintage scarf
    const screenMat = matCanopy.clone();
    screenMat.opacity = 0.34;
    const screen = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.36, 0.24, 14, 1, true, Math.PI * 0.65, Math.PI * 0.70),
      screenMat
    );
    screen.position.set(0, 0.72, -0.34);
    screen.rotation.x = -0.32;
    exteriorCanopyGroup.add(screen);

    const rimMat = new THREE.MeshStandardMaterial({
      color: canopyStyle === 'open_savoia' ? 0xc8a44c : 0x262c34,
      roughness: 0.38,
      metalness: 0.72,
    });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.015, 6, 16, Math.PI), rimMat);
    rim.position.set(0, 0.72, -0.34);
    rim.rotation.x = -0.32;
    exteriorCanopyGroup.add(rim);

    const pilotHead = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 10), new THREE.MeshStandardMaterial({ color: 0x4b3526, roughness: 0.7 }));
    pilotHead.position.set(0, 0.75, 0.06);
    exteriorCanopyGroup.add(pilotHead);
    const pilotShoulders = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.20, 0.22), new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.8 }));
    pilotShoulders.position.set(0, 0.56, 0.08);
    exteriorCanopyGroup.add(pilotShoulders);
    const scarf = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.04, 0.55),
      new THREE.MeshStandardMaterial({ color: canopyStyle === 'open_savoia' ? 0xf5f2e6 : 0xe6c34d, roughness: 0.85 })
    );
    scarf.position.set(0.08, 0.68, 0.36);
    scarf.rotation.y = 0.14;
    exteriorCanopyGroup.add(scarf);
    return exteriorCanopyGroup;
  }

  const canopyRadius = canopyStyle === 'malcolm' ? 0.425 : canopyStyle === 'lightning' ? 0.42 : 0.415;
  const canopyLenScale = canopyStyle === 'greenhouse' ? 2.32
    : canopyStyle === 'angular' ? 2.02
      : canopyStyle === 'erla_haube' ? 2.06
        : canopyStyle === 'shinden' ? 2.28
          : canopyStyle === 'lightning' ? 2.18
            : canopyStyle === 'komet_bubble' ? 2.10
              : 2.15;
  const canopyHeightScale = canopyStyle === 'malcolm' ? 1.06
    : canopyStyle === 'angular' ? 0.90
      : canopyStyle === 'erla_haube' ? 0.93
        : canopyStyle === 'shinden' ? 0.92
          : canopyStyle === 'komet_bubble' ? 0.88
            : 0.98;
  const canopyGeo = new THREE.SphereGeometry(canopyRadius, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54);
  canopyGeo.scale(0.94, canopyHeightScale, canopyLenScale);
  const canopy = new THREE.Mesh(canopyGeo, matCanopy);
  canopy.position.set(0, 0.59, canopyStyle === 'greenhouse' ? 0.20 : canopyStyle === 'shinden' ? 0.18 : 0.14);
  canopy.renderOrder = 3;
  exteriorCanopyGroup.add(canopy);

  if (canopyStyle === 'greenhouse') {
    const extRibMat = new THREE.MeshStandardMaterial({ color: 0x263226, roughness: 0.65, metalness: 0.25 });
    for (const rz of [-0.28, 0.14, 0.56]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.015, 6, 18, Math.PI), extRibMat);
      rib.position.set(0, 0.59, rz);
      exteriorCanopyGroup.add(rib);
    }
  } else if (canopyStyle === 'malcolm') {
    const extRibMat = new THREE.MeshStandardMaterial({ color: 0x2d352d, roughness: 0.6, metalness: 0.3 });
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.018, 6, 18, Math.PI), extRibMat);
    bow.position.set(0, 0.61, -0.26);
    exteriorCanopyGroup.add(bow);
  } else if (canopyStyle === 'angular') {
    const extRibMat = new THREE.MeshStandardMaterial({ color: 0x242b33, roughness: 0.55, metalness: 0.4 });
    const rearFrame = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.024, 6, 16, Math.PI), extRibMat);
    rearFrame.position.set(0, 0.58, 0.46);
    rearFrame.rotation.x = -0.24;
    exteriorCanopyGroup.add(rearFrame);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.08), matDark);
    slab.position.set(0, 0.72, 0.34);
    exteriorCanopyGroup.add(slab);
  } else if (canopyStyle === 'erla_haube') {
    // Bf 109 K-4 Erla Haube: minimal clear-view hood + angled Galland-Panzer armor headrest
    const extRibMat = new THREE.MeshStandardMaterial({ color: 0x242b33, roughness: 0.55, metalness: 0.38 });
    const frontBow = new THREE.Mesh(new THREE.TorusGeometry(0.375, 0.015, 6, 16, Math.PI), extRibMat);
    frontBow.position.set(0, 0.59, -0.28);
    exteriorCanopyGroup.add(frontBow);
    const rearBow = new THREE.Mesh(new THREE.TorusGeometry(0.375, 0.018, 6, 16, Math.PI), extRibMat);
    rearBow.position.set(0, 0.58, 0.44);
    rearBow.rotation.x = -0.22;
    exteriorCanopyGroup.add(rearBow);
    const armorHeadrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.05), matDark);
    armorHeadrest.position.set(0, 0.73, 0.33);
    armorHeadrest.rotation.x = -0.18;
    exteriorCanopyGroup.add(armorHeadrest);
  } else if (canopyStyle === 'lightning') {
    const extRibMat = new THREE.MeshStandardMaterial({ color: 0x263029, roughness: 0.58, metalness: 0.35 });
    for (const rz of [-0.30, 0.22]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.385, 0.019, 6, 18, Math.PI), extRibMat);
      rib.position.set(0, 0.60, rz);
      exteriorCanopyGroup.add(rib);
    }
    const turtle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.36), matDark);
    turtle.position.set(0, 0.72, 0.48);
    exteriorCanopyGroup.add(turtle);
  } else if (canopyStyle === 'shinden') {
    const extRibMat = new THREE.MeshStandardMaterial({ color: 0x253027, roughness: 0.6, metalness: 0.3 });
    for (const rz of [-0.28, 0.18, 0.62]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.375, 0.014, 6, 18, Math.PI), extRibMat);
      rib.position.set(0, 0.59, rz);
      exteriorCanopyGroup.add(rib);
    }
  }

  const pilotHead = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 10), new THREE.MeshStandardMaterial({ color: 0x3a2d22, roughness: 0.7 }));
  pilotHead.position.set(0, 0.72, 0.06);
  exteriorCanopyGroup.add(pilotHead);
  const pilotShoulders = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.2), new THREE.MeshStandardMaterial({ color: 0x564633, roughness: 0.8 }));
  pilotShoulders.position.set(0, 0.56, 0.08);
  exteriorCanopyGroup.add(pilotShoulders);
  return exteriorCanopyGroup;
}

function sampleAirfoil(samplesHalf = 9) {
  const pts = [];
  for (let i = 0; i <= samplesHalf; i++) {
    const xc = 1 - i / samplesHalf;
    const yt = 0.14 * 5 * (0.2969 * Math.sqrt(Math.max(0, xc)) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ** 3 - 0.1036 * xc ** 4);
    const yc = 0.02 * (1 - (2 * xc - 1) ** 2);
    pts.push({ z: xc - 0.38, y: yc + yt });
  }
  for (let i = 1; i <= samplesHalf; i++) {
    const xc = i / samplesHalf;
    const yt = 0.14 * 5 * (0.2969 * Math.sqrt(Math.max(0, xc)) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ** 3 - 0.1036 * xc ** 4);
    const yc = 0.02 * (1 - (2 * xc - 1) ** 2);
    pts.push({ z: xc - 0.38, y: yc - yt * 0.72 });
  }
  return pts;
}

function createAirfoilWing(sections, mirrorX = false) {
  const profile = sampleAirfoil(9);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < sections.length; i++) {
    const { x, y, z, chord, thick } = sections[i];
    const u = i / (sections.length - 1);
    for (let j = 0; j < profile.length; j++) {
      const p = profile[j];
      positions.push(mirrorX ? -x : x, y + p.y * chord * thick, z + p.z * chord);
      uvs.push(u * 1.8, j / (profile.length - 1));
    }
  }

  const stride = profile.length;
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < stride - 1; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      if (mirrorX) {
        indices.push(a, d, b);
        indices.push(b, d, c);
      } else {
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a realistic WW2 single-engine piston fighter mesh matching `aircraftType` preset.
 * Includes retractable landing gear + doors, trailing-edge flaps, sculpted prop, and 3D cockpit.
 */
export function createAircraftMesh(colorScheme = 'blue', aircraftType = 'mustang') {
  const root = new THREE.Group();
  const isBlue = colorScheme === 'blue';
  const spec = getAircraftSpec(aircraftType);
  const vis = spec.visual;
  const layout = vis.airframeLayout || 'conventional';
  const isRadial = vis.noseStyle === 'radial';
  const isElliptical = vis.wingStyle === 'elliptical';

  const chordScale = vis.bladeChordScale || 1.0;
  const tipStyle = vis.propTipStyle || 'yellow';
  const canopyStyle = vis.canopyStyle || 'bubble';

  const skinTex = createSkinTexture(vis.paintBase, isBlue ? 101 : 202);
  skinTex.anisotropy = 8;
  const skinBumpTex = getSkinBumpTexture();
  const propBlurTex = createPropBlurTexture(tipStyle, chordScale);
  const propStrobeTex = createPropStrobeTexture(vis.propBlades, tipStyle, chordScale);
  const propBladeTex = createPropBladeTexture(tipStyle);

  const matBody = new THREE.MeshStandardMaterial({
    map: skinTex,
    bumpMap: skinBumpTex,
    bumpScale: 0.018,
    roughness: vis.paintRoughness,
    metalness: vis.paintMetalness,
    side: THREE.DoubleSide,
  });
  const matNose = new THREE.MeshStandardMaterial({
    color: isBlue ? 0x1e5cb3 : 0xb82424,
    roughness: 0.34,
    metalness: 0.38,
  });
  const matStripe = new THREE.MeshStandardMaterial({
    color: isBlue ? 0x2d8cff : 0xd93232,
    roughness: 0.42,
    metalness: 0.2,
  });
  const matControl = new THREE.MeshStandardMaterial({
    color: new THREE.Color(vis.paintBase).offsetHSL(0, 0, -0.08),
    roughness: 0.52,
    metalness: vis.paintMetalness * 0.85,
  });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.65, metalness: 0.5 });
  const matTire = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9, metalness: 0.05 });
  const matStrut = new THREE.MeshStandardMaterial({ color: 0x9aa4ad, roughness: 0.32, metalness: 0.8 });
  const matExhaust = new THREE.MeshStandardMaterial({ color: 0x3b2c26, roughness: 0.75, metalness: 0.55 });
  const matAntiGlare = new THREE.MeshStandardMaterial({ color: 0x20241e, roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide });
  const matCanopy = new THREE.MeshPhysicalMaterial({
    color: 0xbfe2f5,
    transparent: true,
    opacity: 0.28,
    roughness: 0.06,
    metalness: 0.14,
    reflectivity: 0.92,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    depthWrite: false,
  });
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd26a, transparent: true, opacity: 0.92 });

  const propAssemblies = [];
  const muzzleFlashes = [];
  const flapPivots = [];
  const elevators = [];
  const rudders = [];
  let aileronL = null;
  let aileronR = null;
  let updateGear = () => {};
  let updateRocket = () => {};
  let updateElevons = null;

  if (layout === 'twin_boom') {
    // ========== P-38L LIGHTNING: Twin-Boom Heavy Fighter ==========
    const podStations = [
      [-3.15, 0.14, 0.12, 0.13, -0.04],
      [-2.75, 0.36, 0.30, 0.31, -0.02],
      [-2.15, 0.51, 0.44, 0.44, -0.01],
      [-1.35, 0.59, 0.53, 0.52, 0.01],
      [-0.65, 0.62, 0.58, 0.56, 0.02],
      [0.05, 0.61, 0.54, 0.55, 0.01],
      [0.75, 0.57, 0.51, 0.52, 0.02],
      [1.30, 0.44, 0.44, 0.40, 0.05],
      [1.70, 0.24, 0.28, 0.24, 0.08],
      [1.86, 0.06, 0.10, 0.08, 0.10],
    ];
    root.add(new THREE.Mesh(createLoftedStations(podStations, 22, { zMin: -0.66, zMax: 0.76, sinMin: 0.22 }), matBody));

    // Painted nose cap & anti-glare strip
    const podNoseCap = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.72, 20), matNose);
    podNoseCap.rotation.x = -Math.PI / 2;
    podNoseCap.position.set(0, -0.02, -2.92);
    root.add(podNoseCap);
    const podGlare = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 1.55), matAntiGlare);
    podGlare.position.set(0, 0.53, -1.42);
    podGlare.rotation.x = 0.09;
    root.add(podGlare);

    // Nose gun bay: central 20mm + 4x 12.7mm clustered
    const noseGunCoords = [
      [0.0, 0.08, -3.26, 0.036, 0.62],
      [-0.14, 0.02, -3.24, 0.024, 0.56],
      [0.14, 0.02, -3.24, 0.024, 0.56],
      [-0.24, -0.06, -3.18, 0.024, 0.52],
      [0.24, -0.06, -3.18, 0.024, 0.52],
    ];
    for (const [gx, gy, gz, gr, gl] of noseGunCoords) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(gr, gr * 1.12, gl, 8), matDark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(gx, gy, gz);
      root.add(barrel);
    }
    for (const [fx, fy] of [[-0.14, 0.02], [0.14, 0.02], [-0.24, -0.06], [0.24, -0.06]]) {
      const flash = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 6), flashMat);
      flash.rotation.x = -Math.PI / 2;
      flash.position.set(fx, fy, -3.72);
      flash.visible = false;
      root.add(flash);
      muzzleFlashes.push(flash);
    }

    // Twin engine booms (left x=-2.35, right x=+2.35)
    const boomStations = [
      [-2.48, 0.34, 0.34, 0.34, 0.02],
      [-2.05, 0.44, 0.43, 0.44, 0.02],
      [-1.30, 0.49, 0.48, 0.49, 0.03],
      [-0.20, 0.50, 0.49, 0.46, 0.04],
      [0.95, 0.44, 0.42, 0.40, 0.07],
      [2.15, 0.36, 0.36, 0.34, 0.14],
      [3.35, 0.28, 0.30, 0.27, 0.22],
      [4.35, 0.20, 0.24, 0.20, 0.29],
      [4.85, 0.08, 0.12, 0.09, 0.32],
    ];
    const boomGeo = createLoftedStations(boomStations, 18, null);
    for (const side of [-1, 1]) {
      const bx = side * 2.35;
      const boom = new THREE.Mesh(boomGeo, matBody);
      boom.position.x = bx;
      root.add(boom);

      const chin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.78), matDark);
      chin.position.set(bx, -0.44, -1.72);
      root.add(chin);

      const supercharger = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.74), matExhaust);
      supercharger.position.set(bx, 0.48, 0.85);
      root.add(supercharger);

      // Lateral boom radiator fairings
      for (const rs of [-1, 1]) {
        const rad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.88), matBody);
        rad.position.set(bx + rs * 0.42, 0.18, 1.85);
        root.add(rad);
        const radInlet = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.20, 0.08), matDark);
        radInlet.position.set(bx + rs * 0.42, 0.18, 1.40);
        root.add(radInlet);
      }

      // Theater ID band on rear boom
      const bandGeo = new THREE.CylinderGeometry(0.31, 0.26, 0.62, 18, 1, true);
      bandGeo.rotateX(Math.PI / 2);
      const band = new THREE.Mesh(bandGeo, matStripe);
      band.position.set(bx, 0.21, 3.15);
      root.add(band);

      // Boom oval vertical fin + animated rudder
      const finShape = new THREE.Shape();
      finShape.moveTo(0, -0.42);
      finShape.lineTo(1.28, -0.42);
      finShape.quadraticCurveTo(1.42, 0.35, 1.08, 1.25);
      finShape.quadraticCurveTo(0.75, 1.56, 0.40, 1.32);
      finShape.quadraticCurveTo(0.06, 0.78, 0.0, -0.42);
      const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
      finGeo.rotateY(-Math.PI / 2);
      const fin = new THREE.Mesh(finGeo, matBody);
      fin.position.set(bx + 0.04, 0.30, 3.92);
      root.add(fin);

      const rudShape = new THREE.Shape();
      rudShape.moveTo(0, -0.40);
      rudShape.lineTo(0.38, -0.34);
      rudShape.quadraticCurveTo(0.46, 0.40, 0.26, 1.20);
      rudShape.lineTo(0, 1.24);
      rudShape.closePath();
      const rudGeo = new THREE.ExtrudeGeometry(rudShape, { depth: 0.068, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
      rudGeo.rotateY(-Math.PI / 2);
      const rud = new THREE.Mesh(rudGeo, matStripe);
      rud.position.set(bx + 0.034, 0.30, 4.78);
      root.add(rud);
      rudders.push(rud);

      // Counter-rotating twin 3-blade propellers (left +1, right -1)
      const prop = buildPropellerAssembly({
        vis,
        isBlue,
        matNose,
        matDark,
        propBlurTex,
        propStrobeTex,
        propBladeTex,
        reverseSpin: side > 0,
        faceAft: false,
      });
      prop.group.position.set(bx, 0.02, -2.50);
      root.add(prop.group);
      propAssemblies.push(prop);
    }

    // Wide high-aspect main wing
    const p38WingSections = [
      { x: 0.44, y: -0.18, z: -0.36, chord: 2.52, thick: 1.06 },
      { x: 2.35, y: -0.04, z: -0.30, chord: 2.24, thick: 0.96 },
      { x: 4.55, y: 0.14, z: -0.18, chord: 1.62, thick: 0.80 },
      { x: 6.20, y: 0.27, z: -0.09, chord: 1.02, thick: 0.62 },
      { x: 6.75, y: 0.32, z: -0.06, chord: 0.42, thick: 0.42 },
    ];
    root.add(new THREE.Mesh(createAirfoilWing(p38WingSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(p38WingSections, true), matBody));

    // Nav lights
    const navL = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
    navL.position.set(-6.72, 0.33, -0.06);
    root.add(navL);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
    navR.position.set(6.72, 0.33, -0.06);
    root.add(navR);
    const navTail = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    navTail.position.set(2.35, 0.34, 4.92);
    root.add(navTail);

    // Outer ailerons & inner Fowler flaps
    const ailGeo = new THREE.BoxGeometry(2.15, 0.085, 0.34);
    aileronR = new THREE.Mesh(ailGeo, matControl);
    aileronR.position.set(4.95, 0.17, 0.68);
    aileronR.rotation.z = 0.08;
    root.add(aileronR);
    aileronL = new THREE.Mesh(ailGeo, matControl);
    aileronL.position.set(-4.95, 0.17, 0.68);
    aileronL.rotation.z = -0.08;
    root.add(aileronL);

    const innerFlapGeo = new THREE.BoxGeometry(1.48, 0.08, 0.42);
    innerFlapGeo.translate(0, 0, 0.21);
    const outerFlapGeo = new THREE.BoxGeometry(1.40, 0.08, 0.38);
    outerFlapGeo.translate(0, 0, 0.19);
    for (const side of [-1, 1]) {
      const p1 = new THREE.Group();
      p1.position.set(side * 1.25, -0.10, 0.80);
      p1.add(new THREE.Mesh(innerFlapGeo, matControl));
      root.add(p1);
      flapPivots.push(p1);

      const p2 = new THREE.Group();
      p2.position.set(side * 3.55, 0.06, 0.72);
      p2.add(new THREE.Mesh(outerFlapGeo, matControl));
      root.add(p2);
      flapPivots.push(p2);
    }

    // Horizontal stabilizer bridging the twin booms + central elevator
    const hBridge = new THREE.Mesh(new THREE.BoxGeometry(4.70, 0.12, 1.02), matBody);
    hBridge.position.set(0, 0.34, 4.35);
    root.add(hBridge);
    const centralElev = new THREE.Mesh(new THREE.BoxGeometry(4.42, 0.085, 0.34), matStripe);
    centralElev.position.set(0, 0.34, 4.92);
    root.add(centralElev);
    elevators.push(centralElev);

    // Retractable Tricycle Landing Gear (nose leg under pod + main legs under booms)
    const nosePivot = new THREE.Group();
    nosePivot.position.set(0, -0.32, -2.10);
    const noseLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.038, 1.44, 8), matStrut);
    noseLeg.position.y = -0.72;
    nosePivot.add(noseLeg);
    const noseWheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 14);
    noseWheelGeo.rotateZ(Math.PI / 2);
    const noseWheel = new THREE.Mesh(noseWheelGeo, matTire);
    noseWheel.position.y = -1.42;
    nosePivot.add(noseWheel);
    root.add(nosePivot);

    const boomGearPivots = [];
    for (const side of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(side * 2.35, -0.22, 0.35);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.044, 1.54, 8), matStrut);
      leg.position.y = -0.77;
      piv.add(leg);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.38, 0.04), matBody);
      door.position.set(side * 0.12, -0.68, 0);
      door.rotation.y = Math.PI / 2;
      piv.add(door);
      const wGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.18, 16);
      wGeo.rotateZ(Math.PI / 2);
      const w = new THREE.Mesh(wGeo, matTire);
      w.position.set(0, -1.52, 0);
      piv.add(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.19, 12), matStrut);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(0, -1.52, 0);
      piv.add(hub);
      root.add(piv);
      boomGearPivots.push(piv);
    }

    updateGear = (gPos) => {
      const showLegs = gPos > 0.03;
      const retract = -(1 - gPos) * (Math.PI * 0.50);
      nosePivot.rotation.x = retract;
      nosePivot.visible = showLegs;
      for (const piv of boomGearPivots) {
        piv.rotation.x = retract;
        piv.visible = showLegs;
      }
    };
  } else if (layout === 'canard_pusher') {
    // ========== J7W1 SHINDEN (震電): Canard Rear-Pusher Interceptor ==========
    const shindenStations = [
      [-3.65, 0.06, 0.06, 0.06, -0.10],
      [-3.20, 0.24, 0.22, 0.23, -0.07],
      [-2.50, 0.42, 0.38, 0.38, -0.04],
      [-1.55, 0.54, 0.49, 0.48, -0.01],
      [-0.65, 0.61, 0.56, 0.54, 0.01],
      [0.05, 0.63, 0.54, 0.55, 0.01],
      [0.75, 0.66, 0.57, 0.57, 0.02],
      [1.45, 0.72, 0.65, 0.64, 0.04],
      [2.20, 0.71, 0.66, 0.65, 0.05],
      [2.78, 0.62, 0.59, 0.58, 0.05],
      [3.08, 0.42, 0.42, 0.42, 0.05],
    ];
    root.add(new THREE.Mesh(createLoftedStations(shindenStations, 22, { zMin: -0.66, zMax: 0.76, sinMin: 0.22 }), matBody));

    // Painted nose cone & anti-glare strip
    const sNoseCap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.62, 20), matNose);
    sNoseCap.rotation.x = -Math.PI / 2;
    sNoseCap.position.set(0, -0.07, -3.45);
    root.add(sNoseCap);
    const sGlare = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.045, 1.65), matAntiGlare);
    sGlare.position.set(0, 0.50, -1.52);
    sGlare.rotation.x = 0.08;
    root.add(sGlare);

    // Theater ID band on rear engine bay
    const rearBandGeo = new THREE.CylinderGeometry(0.715, 0.695, 0.58, 22, 1, true);
    rearBandGeo.rotateX(Math.PI / 2);
    const rearBand = new THREE.Mesh(rearBandGeo, matStripe);
    rearBand.position.set(0, 0.05, 2.05);
    root.add(rearBand);

    // Twin diagonal side air intake ducts for rear Ha-43 radial engine
    for (const side of [-1, 1]) {
      const duct = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.42, 1.24), matBody);
      duct.position.set(side * 0.68, 0.08, 1.05);
      duct.rotation.y = side * -0.10;
      root.add(duct);
      const inlet = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.34, 0.08), matDark);
      inlet.position.set(side * 0.65, 0.08, 0.42);
      root.add(inlet);
    }

    // Rear radial engine cooling ring lip
    const rearLip = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 10, 22), matDark);
    rearLip.position.set(0, 0.05, 3.04);
    root.add(rearLip);

    // Nose-concentrated 30mm ×4 cannons + muzzle flashes
    const gun30Coords = [
      [-0.15, 0.04, -3.25],
      [0.15, 0.04, -3.25],
      [-0.25, -0.08, -3.10],
      [0.25, -0.08, -3.10],
    ];
    for (const [gx, gy, gz] of gun30Coords) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.66, 8), matDark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(gx, gy, gz);
      root.add(barrel);

      const flash = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.98, 6), flashMat);
      flash.rotation.x = -Math.PI / 2;
      flash.position.set(gx, gy, gz - 0.56);
      flash.visible = false;
      root.add(flash);
      muzzleFlashes.push(flash);
    }

    // Forward canard foreplanes + animated left/right elevators
    const canardSections = [
      { x: 0.30, y: -0.06, z: -2.65, chord: 0.88, thick: 0.72 },
      { x: 1.15, y: -0.02, z: -2.56, chord: 0.68, thick: 0.62 },
      { x: 1.72, y: 0.02, z: -2.48, chord: 0.34, thick: 0.45 },
    ];
    root.add(new THREE.Mesh(createAirfoilWing(canardSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(canardSections, true), matBody));

    for (const side of [-1, 1]) {
      const cElev = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.055, 0.24), matStripe);
      cElev.position.set(side * 1.00, -0.02, -2.24);
      cElev.rotation.y = side * -0.10;
      root.add(cElev);
      elevators.push(cElev);
    }

    // Swept aft main wing
    const shindenWingSections = [
      { x: 0.56, y: -0.18, z: 0.65, chord: 2.55, thick: 1.04 },
      { x: 2.15, y: -0.06, z: 1.02, chord: 2.08, thick: 0.90 },
      { x: 3.85, y: 0.08, z: 1.44, chord: 1.46, thick: 0.74 },
      { x: 5.15, y: 0.19, z: 1.74, chord: 0.88, thick: 0.56 },
      { x: 5.55, y: 0.22, z: 1.85, chord: 0.42, thick: 0.40 },
    ];
    root.add(new THREE.Mesh(createAirfoilWing(shindenWingSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(shindenWingSections, true), matBody));

    // Nav lights
    const navL = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
    navL.position.set(-5.52, 0.23, 1.90);
    root.add(navL);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
    navR.position.set(5.52, 0.23, 1.90);
    root.add(navR);
    const navTail = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    navTail.position.set(2.55, 1.24, 2.75);
    root.add(navTail);

    // Swept outer ailerons & inner flaps
    const sAilGeo = new THREE.BoxGeometry(1.75, 0.08, 0.30);
    aileronR = new THREE.Mesh(sAilGeo, matControl);
    aileronR.position.set(4.15, 0.12, 2.08);
    aileronR.rotation.y = -0.23;
    aileronR.rotation.z = 0.08;
    root.add(aileronR);
    aileronL = new THREE.Mesh(sAilGeo, matControl);
    aileronL.position.set(-4.15, 0.12, 2.08);
    aileronL.rotation.y = 0.23;
    aileronL.rotation.z = -0.08;
    root.add(aileronL);

    const sFlapGeo = new THREE.BoxGeometry(1.65, 0.075, 0.38);
    sFlapGeo.translate(0, 0, 0.19);
    for (const side of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(side * 1.56, -0.09, 1.86);
      piv.rotation.y = side * -0.23;
      piv.add(new THREE.Mesh(sFlapGeo, matControl));
      root.add(piv);
      flapPivots.push(piv);
    }

    // Twin wing-mounted vertical fins, ventral finlets & animated rudders
    for (const side of [-1, 1]) {
      const fx = side * 2.55;
      const finShape = new THREE.Shape();
      finShape.moveTo(0, -0.25);
      finShape.lineTo(1.22, -0.18);
      finShape.quadraticCurveTo(1.16, 0.92, 0.62, 1.38);
      finShape.quadraticCurveTo(0.28, 1.36, 0.05, 0.35);
      finShape.closePath();
      const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.075, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
      finGeo.rotateY(-Math.PI / 2);
      const fin = new THREE.Mesh(finGeo, matBody);
      fin.position.set(fx + 0.037, 0.04, 1.35);
      root.add(fin);

      // Ventral under-wing finlet + bumper wheel
      const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.88), matBody);
      vFin.position.set(fx, -0.28, 1.82);
      root.add(vFin);
      const bumperWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 10), matTire);
      bumperWheel.rotation.z = Math.PI / 2;
      bumperWheel.position.set(fx, -0.52, 2.18);
      root.add(bumperWheel);

      const rudShape = new THREE.Shape();
      rudShape.moveTo(0, -0.18);
      rudShape.lineTo(0.32, -0.14);
      rudShape.quadraticCurveTo(0.42, 0.56, 0.24, 1.24);
      rudShape.lineTo(0, 1.26);
      rudShape.closePath();
      const rudGeo = new THREE.ExtrudeGeometry(rudShape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
      rudGeo.rotateY(-Math.PI / 2);
      const rud = new THREE.Mesh(rudGeo, matStripe);
      rud.position.set(fx + 0.03, 0.04, 2.52);
      root.add(rud);
      rudders.push(rud);
    }

    // 6-Blade Rear Pusher Propeller (spinner pointing aft +Z!)
    const pusherProp = buildPropellerAssembly({
      vis,
      isBlue,
      matNose,
      matDark,
      propBlurTex,
      propStrobeTex,
      propBladeTex,
      reverseSpin: true,
      faceAft: true,
    });
    pusherProp.group.position.set(0, 0.05, 3.16);
    root.add(pusherProp.group);
    propAssemblies.push(pusherProp);

    // Tall retractable tricycle landing gear
    const nosePivot = new THREE.Group();
    nosePivot.position.set(0, -0.22, -2.35);
    const noseLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 1.62, 8), matStrut);
    noseLeg.position.y = -0.81;
    nosePivot.add(noseLeg);
    const nWheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.13, 14);
    nWheelGeo.rotateZ(Math.PI / 2);
    const nWheel = new THREE.Mesh(nWheelGeo, matTire);
    nWheel.position.y = -1.60;
    nosePivot.add(nWheel);
    root.add(nosePivot);

    const gearLeftPivot = new THREE.Group();
    gearLeftPivot.position.set(-1.85, -0.14, 1.05);
    const gearRightPivot = new THREE.Group();
    gearRightPivot.position.set(1.85, -0.14, 1.05);
    for (const [piv, side] of [[gearLeftPivot, -1], [gearRightPivot, 1]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.040, 1.66, 8), matStrut);
      leg.position.y = -0.83;
      piv.add(leg);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.48, 0.04), matBody);
      door.position.set(side * 0.09, -0.74, 0);
      door.rotation.y = Math.PI / 2;
      piv.add(door);
      const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.16, 16);
      wGeo.rotateZ(Math.PI / 2);
      const w = new THREE.Mesh(wGeo, matTire);
      w.position.set(side * 0.10, -1.64, 0);
      piv.add(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.17, 12), matStrut);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * 0.10, -1.64, 0);
      piv.add(hub);
      root.add(piv);
    }

    updateGear = (gPos) => {
      const showLegs = gPos > 0.03;
      nosePivot.rotation.x = -(1 - gPos) * (Math.PI * 0.50);
      nosePivot.visible = showLegs;
      const retractRad = (1 - gPos) * (Math.PI * 0.51);
      gearLeftPivot.rotation.z = retractRad;
      gearRightPivot.rotation.z = -retractRad;
      gearLeftPivot.visible = showLegs;
      gearRightPivot.visible = showLegs;
    };
  } else if (layout === 'flying_boat') {
    // ========== SAVOIA S.21: Sleek Porco-Rosso Crimson Flying Boat ==========
    const matBrass = new THREE.MeshStandardMaterial({ color: 0xc89f44, roughness: 0.34, metalness: 0.82 });
    const matNacelle = new THREE.MeshStandardMaterial({ color: 0xaa1d1d, roughness: 0.34, metalness: 0.24 });
    const matHull = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.18,
      side: THREE.DoubleSide,
    });

    // Sleek V-bottom flying-boat hull (NO boxy keel/dolly slabs!)
    const hullStations = [
      [-3.45, 0.08, 0.12, 0.10, 0.18],
      [-3.05, 0.28, 0.22, 0.42, 0.12],
      [-2.40, 0.46, 0.32, 0.72, 0.04],
      [-1.72, 0.56, 0.42, 0.94, 0.00],
      [-1.05, 0.62, 0.50, 1.06, -0.02],
      [-0.65, 0.64, 0.56, 1.08, -0.02],
      [0.05, 0.63, 0.54, 1.08, -0.02],
      [0.26, 0.61, 0.52, 1.04, -0.02], // crisp planing step transition
      [0.75, 0.56, 0.49, 0.78, 0.02],
      [1.70, 0.44, 0.46, 0.54, 0.09],
      [2.75, 0.31, 0.39, 0.35, 0.18],
      [3.80, 0.19, 0.30, 0.20, 0.26],
      [4.55, 0.09, 0.18, 0.10, 0.32],
      [4.68, 0.03, 0.08, 0.05, 0.34],
    ];
    root.add(new THREE.Mesh(
      createBoatHullGeometry(hullStations, 24, { zMin: -0.66, zMax: 0.76, sinMin: 0.22 }, 0xc62323, 0xe8ddc6, -0.26),
      matHull
    ));

    // Team ID accent band on rear fuselage
    const bandGeo = new THREE.CylinderGeometry(0.36, 0.28, 0.56, 20, 1, true);
    bandGeo.rotateX(Math.PI / 2);
    const band = new THREE.Mesh(bandGeo, matStripe);
    band.position.set(0, 0.17, 2.75);
    root.add(band);

    // Subtle dark cockpit bow coaming strip ahead of windscreen
    const bowCap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.035, 0.92), matAntiGlare);
    bowCap.position.set(0, 0.48, -1.16);
    bowCap.rotation.x = 0.12;
    root.add(bowCap);

    // Shoulder-mounted cantilever monoplane wing (below pilot sightline y=0.80, NO stilt cabane legs!)
    const wingSections = [
      { x: 0.40, y: 0.44, z: -0.68, chord: 2.05, thick: 1.02 },
      { x: 1.65, y: 0.47, z: -0.64, chord: 1.88, thick: 0.94 },
      { x: 3.15, y: 0.51, z: -0.58, chord: 1.54, thick: 0.80 },
      { x: 4.35, y: 0.55, z: -0.52, chord: 1.08, thick: 0.62 },
      { x: 5.02, y: 0.57, z: -0.48, chord: 0.64, thick: 0.46 },
      { x: 5.25, y: 0.58, z: -0.46, chord: 0.34, thick: 0.32 },
    ];
    root.add(new THREE.Mesh(createAirfoilWing(wingSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(wingSections, true), matBody));

    // Bold lofted overhead Folgore V12 engine nacelle pod (y = 1.82, 3.24m long)
    const nacStations = [
      [-1.96, 0.34, 0.34, 0.33, 1.82],
      [-1.68, 0.43, 0.44, 0.41, 1.82],
      [-1.05, 0.47, 0.48, 0.44, 1.82],
      [-0.25, 0.46, 0.47, 0.43, 1.82],
      [0.45, 0.34, 0.36, 0.32, 1.82],
      [0.92, 0.18, 0.21, 0.18, 1.82],
      [1.28, 0.05, 0.07, 0.06, 1.82],
    ];
    root.add(new THREE.Mesh(createLoftedStations(nacStations, 22, null), matNacelle));

    // Twin angled top cylinder-bank fairings on V12 nacelle
    for (const side of [-1, 1]) {
      const bank = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.18, 1.35), matNacelle);
      bank.position.set(side * 0.22, 2.18, -0.95);
      bank.rotation.z = side * -0.45;
      root.add(bank);
    }

    // Iconic under-nacelle brass chin radiator box + recessed honeycomb core
    const radBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.72), matBrass);
    radBox.position.set(0, 1.32, -1.42);
    root.add(radBox);
    const radCore = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.06), matDark);
    radCore.position.set(0, 1.32, -1.78);
    root.add(radCore);

    // 6-stack exhaust stubs along both sides + beefier angled N-struts
    const exhGeo = new THREE.CylinderGeometry(0.038, 0.034, 0.18, 8);
    exhGeo.rotateZ(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const stub = new THREE.Mesh(exhGeo, matExhaust);
        stub.position.set(side * 0.48, 1.88, -1.42 + k * 0.22);
        stub.rotation.y = side * -0.42;
        root.add(stub);
      }

      // Angled N-struts connecting enlarged nacelle down to shoulder wing roots
      const pts = [
        [new THREE.Vector3(side * 0.34, 1.44, -1.24), new THREE.Vector3(side * 0.64, 0.48, -1.16)],
        [new THREE.Vector3(side * 0.34, 1.44, -0.22), new THREE.Vector3(side * 0.64, 0.48, -0.18)],
        [new THREE.Vector3(side * 0.34, 1.44, -1.24), new THREE.Vector3(side * 0.64, 0.48, -0.18)],
      ];
      for (const [pTop, pBot] of pts) {
        const diff = new THREE.Vector3().subVectors(pTop, pBot);
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, diff.length(), 8), matDark);
        st.position.addVectors(pTop, pBot).multiplyScalar(0.5);
        st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
        root.add(st);
      }
    }

    // 4-blade lacquered wood/brass tractor propeller (propRadius = 1.26 -> bottom tip y=0.56 clears nose!)
    const sProp = buildPropellerAssembly({
      vis,
      isBlue,
      matNose: matBrass,
      matDark,
      propBlurTex,
      propStrobeTex,
      propBladeTex,
      reverseSpin: false,
      faceAft: false,
    });
    sProp.group.position.set(0, 1.82, -2.02);
    root.add(sProp.group);
    propAssemblies.push(sProp);

    // Compact sculpted teardrop wingtip stabilizing floats (length 1.12m!)
    const tipFloatStations = [
      [-0.56, 0.04, 0.05, 0.05, -0.34],
      [-0.36, 0.14, 0.13, 0.16, -0.34],
      [-0.08, 0.17, 0.15, 0.19, -0.34],
      [0.24, 0.13, 0.12, 0.14, -0.34],
      [0.56, 0.03, 0.04, 0.04, -0.34],
    ];
    const tipFloatGeo = createBoatHullGeometry(tipFloatStations, 16, null, 0xc62323, 0xe8ddc6, -0.25);
    for (const side of [-1, 1]) {
      const fx = side * 3.15;
      const flt = new THREE.Mesh(tipFloatGeo, matHull);
      flt.position.set(fx, 0, -0.62);
      root.add(flt);

      // Slim streamlined V-struts from float deck up to wing underside
      for (const sz of [-0.88, -0.36]) {
        const pBot = new THREE.Vector3(fx, -0.22, sz);
        const pTop = new THREE.Vector3(fx - side * 0.08, 0.48, sz);
        const diff = new THREE.Vector3().subVectors(pTop, pBot);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, diff.length(), 8), matDark);
        leg.position.addVectors(pBot, pTop).multiplyScalar(0.5);
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
        root.add(leg);
      }
    }

    // Outer ailerons & inner flaps on shoulder wing
    const sAilGeo = new THREE.BoxGeometry(1.42, 0.068, 0.26);
    aileronR = new THREE.Mesh(sAilGeo, matControl);
    aileronR.position.set(3.85, 0.54, 0.34);
    aileronR.rotation.z = 0.03;
    root.add(aileronR);
    aileronL = new THREE.Mesh(sAilGeo, matControl);
    aileronL.position.set(-3.85, 0.54, 0.34);
    aileronL.rotation.z = -0.03;
    root.add(aileronL);
    const sFlapGeo = new THREE.BoxGeometry(1.56, 0.068, 0.32);
    sFlapGeo.translate(0, 0, 0.16);
    for (const side of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(side * 1.48, 0.46, 0.42);
      piv.add(new THREE.Mesh(sFlapGeo, matControl));
      root.add(piv);
      flapPivots.push(piv);
    }

    // Nav lights
    const navL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
    navL.position.set(-5.22, 0.58, -0.46);
    root.add(navL);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
    navR.position.set(5.22, 0.58, -0.46);
    root.add(navR);

    // Twin nose 7.92mm guns tucked cleanly in hull foredeck
    for (const gx of [-0.22, 0.22]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.027, 0.52, 8), matDark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(gx, 0.36, -2.18);
      root.add(barrel);
      const flash = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.72, 6), flashMat);
      flash.rotation.x = -Math.PI / 2;
      flash.position.set(gx, 0.36, -2.68);
      flash.visible = false;
      root.add(flash);
      muzzleFlashes.push(flash);
    }

    // Airfoil cruciform high tailplane + underside diagonal bracing struts
    const sTailSections = [
      { x: 0.08, y: 0.96, z: 4.15, chord: 0.96, thick: 0.70 },
      { x: 1.15, y: 0.96, z: 4.20, chord: 0.76, thick: 0.58 },
      { x: 1.66, y: 0.96, z: 4.24, chord: 0.36, thick: 0.42 },
    ];
    root.add(new THREE.Mesh(createAirfoilWing(sTailSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(sTailSections, true), matBody));
    for (const side of [-1, 1]) {
      const pBot = new THREE.Vector3(side * 0.14, 0.34, 4.15);
      const pTop = new THREE.Vector3(side * 0.92, 0.95, 4.18);
      const diff = new THREE.Vector3().subVectors(pTop, pBot);
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, diff.length(), 6), matDark);
      br.position.addVectors(pBot, pTop).multiplyScalar(0.5);
      br.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
      root.add(br);
    }

    const elev = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.065, 0.25), matStripe);
    elev.position.set(0, 0.96, 4.66);
    root.add(elev);
    elevators.push(elev);

    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.38, 0);
    finShape.lineTo(1.24, 0.65);
    finShape.quadraticCurveTo(1.02, 1.56, 0.48, 1.62);
    finShape.quadraticCurveTo(0.20, 1.52, 0.12, 0.80);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    finGeo.rotateY(-Math.PI / 2);
    const fin = new THREE.Mesh(finGeo, matBody);
    fin.position.set(0.04, 0.30, 3.68);
    root.add(fin);

    const rudShape = new THREE.Shape();
    rudShape.moveTo(0, 0);
    rudShape.lineTo(0.46, 0);
    rudShape.quadraticCurveTo(0.56, 0.82, 0.30, 1.56);
    rudShape.lineTo(0, 1.58);
    rudShape.closePath();
    const rudGeo = new THREE.ExtrudeGeometry(rudShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1 });
    rudGeo.rotateY(-Math.PI / 2);
    const rud = new THREE.Mesh(rudGeo, matStripe);
    rud.position.set(0.035, 0.30, 4.54);
    root.add(rud);
    rudders.push(rud);
  } else if (layout === 'float_biplane') {
    // ========== CURTISS R3C-0: Navy & Gold Float Biplane Racer ==========
    const matGold = new THREE.MeshStandardMaterial({ color: 0xe5b93c, roughness: 0.38, metalness: 0.32 });
    const matCream = new THREE.MeshStandardMaterial({ color: 0xeee8d2, roughness: 0.48, metalness: 0.12 });

    const cStations = [
      [-3.05, 0.30, 0.30, 0.30, -0.01],
      [-2.55, 0.42, 0.40, 0.40, -0.01],
      [-1.80, 0.50, 0.46, 0.46, 0.00],
      [-1.10, 0.54, 0.50, 0.48, 0.01],
      [-0.65, 0.54, 0.50, 0.48, 0.01],
      [0.05, 0.52, 0.48, 0.46, 0.01],
      [0.75, 0.48, 0.46, 0.44, 0.02],
      [1.75, 0.40, 0.42, 0.38, 0.06],
      [2.85, 0.30, 0.34, 0.28, 0.10],
      [3.95, 0.18, 0.24, 0.18, 0.14],
      [4.70, 0.05, 0.08, 0.06, 0.16],
    ];
    root.add(new THREE.Mesh(createLoftedStations(cStations, 20, { zMin: -0.66, zMax: 0.76, sinMin: 0.22 }), matBody));

    // Golden-yellow nose ring & racing side stripes
    const noseRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 10, 20), matGold);
    noseRing.position.set(0, -0.01, -2.96);
    root.add(noseRing);
    for (const side of [-1, 1]) {
      const rStripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.10, 5.8), matGold);
      rStripe.position.set(side * 0.44, 0.10, 0.15);
      root.add(rStripe);
    }

    // Team ID accent band on rear fuselage
    const bandGeo = new THREE.CylinderGeometry(0.33, 0.27, 0.62, 18, 1, true);
    bandGeo.rotateX(Math.PI / 2);
    const band = new THREE.Mesh(bandGeo, matStripe);
    band.position.set(0, 0.10, 2.65);
    root.add(band);

    // Exhaust stubs
    for (const side of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.18, 8), matExhaust);
        stub.rotation.z = Math.PI / 2;
        stub.position.set(side * 0.50, 0.08, -2.25 + k * 0.24);
        root.add(stub);
      }
    }

    // Lower biplane wing
    const lowerWingSections = [
      { x: 0.42, y: -0.34, z: -0.26, chord: 1.52, thick: 0.90 },
      { x: 2.35, y: -0.27, z: -0.22, chord: 1.44, thick: 0.84 },
      { x: 4.15, y: -0.20, z: -0.16, chord: 1.18, thick: 0.72 },
      { x: 4.65, y: -0.18, z: -0.14, chord: 0.72, thick: 0.52 },
    ];
    root.add(new THREE.Mesh(createAirfoilWing(lowerWingSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(lowerWingSections, true), matBody));

    // Upper biplane wing cleanly ABOVE pilot head (y = 1.28..1.34)
    const upperWingSections = [
      { x: 0.0, y: 1.34, z: -0.42, chord: 1.66, thick: 0.92 },
      { x: 2.15, y: 1.32, z: -0.38, chord: 1.56, thick: 0.86 },
      { x: 4.15, y: 1.29, z: -0.32, chord: 1.24, thick: 0.72 },
      { x: 4.75, y: 1.28, z: -0.28, chord: 0.74, thick: 0.50 },
    ];
    root.add(new THREE.Mesh(createAirfoilWing(upperWingSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(upperWingSections, true), matBody));

    // Golden-yellow center panel stripe on upper wing
    const goldCenter = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 1.58), matGold);
    goldCenter.position.set(0, 1.46, -0.34);
    root.add(goldCenter);

    // Cabane struts & outer I-struts connecting lower/upper wings
    for (const side of [-1, 1]) {
      for (const sz of [-0.62, 0.16]) {
        const cab = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.92, 0.10), matDark);
        cab.position.set(side * 0.46, 0.90, sz);
        cab.rotation.z = side * -0.14;
        root.add(cab);
      }
      const iStrut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.56, 0.34), matGold);
      iStrut.position.set(side * 3.20, 0.54, -0.26);
      root.add(iStrut);
    }

    // Twin sleek lofted teardrop racing pontoons / floats (NO boxy underside slabs!)
    const pontoonStations = [
      [-2.35, 0.04, 0.05, 0.06, -1.62],
      [-1.85, 0.21, 0.19, 0.24, -1.62],
      [-1.05, 0.27, 0.24, 0.28, -1.62],
      [-0.10, 0.26, 0.24, 0.27, -1.62],
      [0.85, 0.20, 0.19, 0.22, -1.62],
      [1.65, 0.04, 0.05, 0.05, -1.62],
    ];
    const pontoonGeo = createBoatHullGeometry(pontoonStations, 18, null, 0x1e3358, 0xeee8d2, -0.25);
    const matPontoon = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.24,
      side: THREE.DoubleSide,
    });
    for (const side of [-1, 1]) {
      const fx = side * 1.18;
      const pontoon = new THREE.Mesh(pontoonGeo, matPontoon);
      pontoon.position.x = fx;
      root.add(pontoon);

      // Angled N-struts from fuselage to pontoon
      for (const sz of [-1.05, 0.38]) {
        const pTop = new THREE.Vector3(side * 0.44, -0.30, sz);
        const pBot = new THREE.Vector3(fx, -1.46, sz);
        const diff = new THREE.Vector3().subVectors(pBot, pTop);
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, diff.length(), 0.10), matDark);
        leg.position.addVectors(pTop, pBot).multiplyScalar(0.5);
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
        root.add(leg);
      }
    }
    for (const sz of [-1.05, 0.38]) {
      const spreader = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.06, 0.10), matDark);
      spreader.position.set(0, -1.46, sz);
      root.add(spreader);
    }

    // Lower-wing ailerons & flaps
    const cAilGeo = new THREE.BoxGeometry(1.42, 0.07, 0.24);
    aileronR = new THREE.Mesh(cAilGeo, matControl);
    aileronR.position.set(3.55, -0.22, 0.48);
    root.add(aileronR);
    aileronL = new THREE.Mesh(cAilGeo, matControl);
    aileronL.position.set(-3.55, -0.22, 0.48);
    root.add(aileronL);
    const cFlapGeo = new THREE.BoxGeometry(1.42, 0.07, 0.28);
    cFlapGeo.translate(0, 0, 0.14);
    for (const side of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(side * 1.45, -0.30, 0.50);
      piv.add(new THREE.Mesh(cFlapGeo, matControl));
      root.add(piv);
      flapPivots.push(piv);
    }

    // Nav lights
    const navL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
    navL.position.set(-4.72, 1.29, -0.28);
    root.add(navL);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
    navR.position.set(4.72, 1.29, -0.28);
    root.add(navR);

    // Twin nose 7.7mm guns ahead of cockpit
    for (const gx of [-0.20, 0.20]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.027, 0.54, 8), matDark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(gx, 0.36, -2.25);
      root.add(barrel);
      const flash = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.68, 6), flashMat);
      flash.rotation.x = -Math.PI / 2;
      flash.position.set(gx, 0.36, -2.74);
      flash.visible = false;
      root.add(flash);
      muzzleFlashes.push(flash);
    }

    // Nose 2-blade polished-metal propeller + pointed bullet spinner
    const cProp = buildPropellerAssembly({
      vis,
      isBlue,
      matNose: matGold,
      matDark,
      propBlurTex,
      propStrobeTex,
      propBladeTex,
      reverseSpin: false,
      faceAft: false,
    });
    cProp.group.position.set(0, -0.01, -3.08);
    root.add(cProp.group);
    propAssemblies.push(cProp);

    // Tailplane, elevator, rounded Curtiss fin & team-accented rudder
    const hTail = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.08, 0.86), matBody);
    hTail.position.set(0, 0.22, 4.18);
    root.add(hTail);
    const elev = new THREE.Mesh(new THREE.BoxGeometry(2.76, 0.07, 0.26), matStripe);
    elev.position.set(0, 0.22, 4.66);
    root.add(elev);
    elevators.push(elev);

    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.25, 0);
    finShape.lineTo(1.12, 0.60);
    finShape.quadraticCurveTo(0.86, 1.38, 0.42, 1.40);
    finShape.quadraticCurveTo(0.14, 1.24, 0.06, 0.65);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.075, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    finGeo.rotateY(-Math.PI / 2);
    const fin = new THREE.Mesh(finGeo, matBody);
    fin.position.set(0.037, 0.16, 3.74);
    root.add(fin);

    const rudShape = new THREE.Shape();
    rudShape.moveTo(0, 0);
    rudShape.lineTo(0.42, 0);
    rudShape.quadraticCurveTo(0.54, 0.72, 0.26, 1.34);
    rudShape.lineTo(0, 1.36);
    rudShape.closePath();
    const rudGeo = new THREE.ExtrudeGeometry(rudShape, { depth: 0.065, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
    rudGeo.rotateY(-Math.PI / 2);
    const rud = new THREE.Mesh(rudGeo, matStripe);
    rud.position.set(0.032, 0.16, 4.58);
    root.add(rud);
    rudders.push(rud);
  } else if (layout === 'tailless_rocket') {
    // ========== MESSERSCHMITT ME 263 V1: Tailless Swept-Wing Rocket Interceptor ==========
    const matNozzle = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.45, metalness: 0.78 });
    const rocketStations = [
      [-2.95, 0.08, 0.08, 0.08, -0.02],
      [-2.62, 0.28, 0.26, 0.27, -0.02],
      [-2.05, 0.49, 0.46, 0.48, -0.01],
      [-1.30, 0.63, 0.57, 0.59, 0.01],
      [-0.65, 0.67, 0.60, 0.63, 0.01],
      [0.05, 0.67, 0.57, 0.64, 0.01],
      [0.75, 0.63, 0.55, 0.60, 0.02],
      [1.55, 0.52, 0.50, 0.48, 0.03],
      [2.35, 0.37, 0.38, 0.35, 0.04],
      [2.95, 0.23, 0.24, 0.22, 0.04],
    ];
    root.add(new THREE.Mesh(createLoftedStations(rocketStations, 24, { zMin: -0.66, zMax: 0.76, sinMin: 0.22 }), matBody));

    // Subtle dark anti-glare top strip + Luftwaffe theater band
    const rGlare = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.04, 1.38), matAntiGlare);
    rGlare.position.set(0, 0.54, -1.36);
    rGlare.rotation.x = 0.08;
    root.add(rGlare);
    const rBandGeo = new THREE.CylinderGeometry(0.45, 0.34, 0.56, 22, 1, true);
    rBandGeo.rotateX(Math.PI / 2);
    const rBand = new THREE.Mesh(rBandGeo, matStripe);
    rBand.position.set(0, 0.035, 1.98);
    root.add(rBand);

    // Tiny nose ram-air windmill generator (2 silver blades)
    const windmill = buildPropellerAssembly({
      vis,
      isBlue,
      matNose: matNozzle,
      matDark,
      propBlurTex,
      propStrobeTex,
      propBladeTex,
      reverseSpin: false,
      faceAft: false,
    });
    windmill.group.position.set(0, -0.02, -3.02);
    root.add(windmill.group);
    propAssemblies.push(windmill);

    // Swept-back tailless main wing (NO horizontal tailplane!)
    const meWingSections = [
      { x: 0.52, y: -0.10, z: -0.82, chord: 2.38, thick: 1.04 },
      { x: 1.85, y: -0.02, z: -0.18, chord: 1.88, thick: 0.88 },
      { x: 3.35, y: 0.07, z: 0.62, chord: 1.30, thick: 0.70 },
      { x: 4.48, y: 0.14, z: 1.22, chord: 0.78, thick: 0.50 },
      { x: 4.85, y: 0.16, z: 1.42, chord: 0.36, thick: 0.34 },
    ];
    root.add(new THREE.Mesh(createAirfoilWing(meWingSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(meWingSections, true), matBody));

    // Nav lights
    const navL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
    navL.position.set(-4.82, 0.17, 1.45);
    root.add(navL);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
    navR.position.set(4.82, 0.17, 1.45);
    root.add(navR);

    // Wing-root 30mm MK 108 cannon barrels & flashes
    for (const gx of [-0.95, 0.95]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.52, 8), matDark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(gx, -0.04, -1.25);
      root.add(barrel);
      const flash = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.96, 6), flashMat);
      flash.rotation.x = -Math.PI / 2;
      flash.position.set(gx, -0.04, -1.82);
      flash.visible = false;
      root.add(flash);
      muzzleFlashes.push(flash);
    }

    // Swept outer elevons (mix roll + pitch) & inner flaps
    const elGeo = new THREE.BoxGeometry(1.78, 0.075, 0.30);
    const elevonR = new THREE.Mesh(elGeo, matControl);
    elevonR.position.set(3.52, 0.09, 1.42);
    elevonR.rotation.y = -0.46;
    root.add(elevonR);
    const elevonL = new THREE.Mesh(elGeo, matControl);
    elevonL.position.set(-3.52, 0.09, 1.42);
    elevonL.rotation.y = 0.46;
    root.add(elevonL);
    updateElevons = (state) => {
      elevonR.rotation.x = state.aileron * 0.40 + state.elevator * 0.35;
      elevonL.rotation.x = -state.aileron * 0.40 + state.elevator * 0.35;
    };

    const rFlapGeo = new THREE.BoxGeometry(1.42, 0.07, 0.34);
    rFlapGeo.translate(0, 0, 0.17);
    for (const side of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(side * 1.42, -0.04, 0.56);
      piv.rotation.y = side * -0.44;
      piv.add(new THREE.Mesh(rFlapGeo, matControl));
      root.add(piv);
      flapPivots.push(piv);
    }

    // Tall swept Luftwaffe vertical fin & animated rudder
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.52, 0);
    finShape.lineTo(1.78, 0.92);
    finShape.lineTo(1.42, 1.88);
    finShape.quadraticCurveTo(0.95, 1.96, 0.58, 1.25);
    finShape.lineTo(0, 0);
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    finGeo.rotateY(-Math.PI / 2);
    const fin = new THREE.Mesh(finGeo, matBody);
    fin.position.set(0.045, 0.24, 1.65);
    root.add(fin);

    const rudShape = new THREE.Shape();
    rudShape.moveTo(0, 0);
    rudShape.lineTo(0.38, 0);
    rudShape.lineTo(0.46, 0.96);
    rudShape.lineTo(0.28, 1.76);
    rudShape.lineTo(0, 1.82);
    rudShape.closePath();
    const rudGeo = new THREE.ExtrudeGeometry(rudShape, { depth: 0.072, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1 });
    rudGeo.rotateY(-Math.PI / 2);
    const rud = new THREE.Mesh(rudGeo, matStripe);
    rud.position.set(0.036, 0.24, 3.16);
    root.add(rud);
    rudders.push(rud);

    // Tail rocket exhaust nozzle + dynamic glowing flame plume
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.16, 0.36, 18), matNozzle);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 0.04, 3.02);
    root.add(nozzle);

    const plumeOuterGeo = new THREE.ConeGeometry(0.14, 0.95, 12);
    plumeOuterGeo.rotateX(Math.PI / 2);
    plumeOuterGeo.translate(0, 0, 0.475);
    const plumeOuter = new THREE.Mesh(
      plumeOuterGeo,
      new THREE.MeshBasicMaterial({ color: 0xffa855, transparent: true, opacity: 0.20, depthWrite: false })
    );
    plumeOuter.position.set(0, 0.04, 3.14);
    plumeOuter.visible = false;
    root.add(plumeOuter);

    const plumeInnerGeo = new THREE.ConeGeometry(0.075, 0.50, 10);
    plumeInnerGeo.rotateX(Math.PI / 2);
    plumeInnerGeo.translate(0, 0, 0.25);
    const plumeInner = new THREE.Mesh(
      plumeInnerGeo,
      new THREE.MeshBasicMaterial({ color: 0xe6f7ff, transparent: true, opacity: 0.28, depthWrite: false })
    );
    plumeInner.position.set(0, 0.04, 3.14);
    plumeInner.visible = false;
    root.add(plumeInner);

    updateRocket = (state) => {
      const firing = Boolean(state.alive && state.isRocket && !state.rocketFuelEmpty && (state.throttle || 0) > 0.03);
      plumeOuter.visible = firing;
      plumeInner.visible = firing;
      if (firing) {
        const thr = Math.min(1.35, state.throttle || 0);
        const flicker = 0.92 + Math.random() * 0.16;
        plumeOuter.scale.set(0.75 + thr * 0.18, 0.75 + thr * 0.18, (0.40 + thr * 0.55) * flicker);
        plumeInner.scale.set(0.70 + thr * 0.16, 0.70 + thr * 0.16, (0.38 + thr * 0.50) * flicker);
        plumeOuter.material.opacity = (0.06 + thr * 0.12) * flicker;
        plumeInner.material.opacity = (0.08 + thr * 0.16) * flicker;
      }
    };

    // Retractable tricycle landing gear (nose + wing-root mains)
    const nosePivot = new THREE.Group();
    nosePivot.position.set(0, -0.34, -1.95);
    const noseLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.034, 1.44, 8), matStrut);
    noseLeg.position.y = -0.72;
    nosePivot.add(noseLeg);
    const nwGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.13, 14);
    nwGeo.rotateZ(Math.PI / 2);
    const nw = new THREE.Mesh(nwGeo, matTire);
    nw.position.y = -1.42;
    nosePivot.add(nw);
    root.add(nosePivot);

    const gearLeftPivot = new THREE.Group();
    gearLeftPivot.position.set(-1.35, -0.26, 0.25);
    const gearRightPivot = new THREE.Group();
    gearRightPivot.position.set(1.35, -0.26, 0.25);
    for (const [piv, side] of [[gearLeftPivot, -1], [gearRightPivot, 1]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.038, 1.48, 8), matStrut);
      leg.position.y = -0.74;
      piv.add(leg);
      const wGeo = new THREE.CylinderGeometry(0.30, 0.30, 0.16, 16);
      wGeo.rotateZ(Math.PI / 2);
      const w = new THREE.Mesh(wGeo, matTire);
      w.position.set(side * 0.10, -1.46, 0);
      piv.add(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.17, 12), matStrut);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * 0.10, -1.46, 0);
      piv.add(hub);
      root.add(piv);
    }

    updateGear = (gPos) => {
      const showLegs = gPos > 0.03;
      nosePivot.rotation.x = -(1 - gPos) * (Math.PI * 0.50);
      nosePivot.visible = showLegs;
      const retractRad = (1 - gPos) * (Math.PI * 0.51);
      gearLeftPivot.rotation.z = retractRad;
      gearRightPivot.rotation.z = -retractRad;
      gearLeftPivot.visible = showLegs;
      gearRightPivot.visible = showLegs;
    };
  } else {
    // ========== CONVENTIONAL SINGLE-ENGINE LAYOUT (Mustang / Zero / Spitfire / Fw 190) ==========
    // --- 1. Streamlined Lofted Fuselage (inline or radial cowling) ---
    root.add(new THREE.Mesh(createLoftedFuselage(vis.noseStyle), matBody));

    // Theater ID band on rear fuselage
    const idBandGeo = new THREE.CylinderGeometry(0.39, 0.31, 0.68, 22, 1, true);
    idBandGeo.rotateX(Math.PI / 2);
    const idBand = new THREE.Mesh(idBandGeo, matStripe);
    idBand.position.set(0, 0.12, 2.75);
    root.add(idBand);

    if (isRadial) {
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.08, 12, 24), matNose);
      lip.position.set(0, -0.01, -2.74);
      root.add(lip);

      const engineBacking = new THREE.Mesh(new THREE.CircleGeometry(0.52, 20), matDark);
      engineBacking.rotation.y = Math.PI;
      engineBacking.position.set(0, -0.01, -2.56);
      root.add(engineBacking);

      for (let k = 0; k < 9; k++) {
        const a = (k * Math.PI * 2) / 9;
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.34, 8), matExhaust);
        cyl.position.set(Math.cos(a) * 0.30, Math.sin(a) * 0.30 - 0.01, -2.62);
        cyl.rotation.z = a - Math.PI / 2;
        root.add(cyl);
      }
      const oilScoop = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.65), matDark);
      oilScoop.position.set(0, -0.68, -2.0);
      root.add(oilScoop);
    } else {
      const collarGeo = new THREE.CylinderGeometry(0.49, 0.565, 0.72, 22, 1, true);
      collarGeo.rotateX(Math.PI / 2);
      const collar = new THREE.Mesh(collarGeo, matNose);
      collar.position.set(0, -0.005, -2.35);
      root.add(collar);

      const antiGlareGeo = new THREE.CylinderGeometry(0.49, 0.622, 1.98, 16, 1, true, -0.42, 0.84);
      antiGlareGeo.rotateX(Math.PI / 2);
      const antiGlare = new THREE.Mesh(antiGlareGeo, matAntiGlare);
      antiGlare.rotation.z = Math.PI;
      antiGlare.position.set(0, 0.025, -1.67);
      root.add(antiGlare);

      const chinScoop = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.92), matDark);
      chinScoop.position.set(0, -0.52, -2.15);
      root.add(chinScoop);

      const stubGeo = new THREE.CylinderGeometry(0.045, 0.04, 0.18, 8);
      stubGeo.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        for (let k = 0; k < 6; k++) {
          const stub = new THREE.Mesh(stubGeo, matExhaust);
          stub.position.set(side * 0.56, 0.05, -2.35 + k * 0.21);
          stub.rotation.y = side * -0.45;
          root.add(stub);
        }
      }
    }

    if (vis.hasBellyScoop) {
      const radBody = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.36, 1.55), matBody);
      radBody.position.set(0, -0.55, 0.85);
      root.add(radBody);
      const radInlet = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.12), matDark);
      radInlet.position.set(0, -0.55, 0.06);
      root.add(radInlet);
    }

    if (vis.hasBf109Details) {
      // Port-side DB 605 supercharger intake scoop
      const scoop = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.82, 10), matBody);
      scoop.rotation.x = Math.PI / 2;
      scoop.position.set(-0.54, -0.05, -1.78);
      root.add(scoop);
      const scoopMouth = new THREE.Mesh(new THREE.CircleGeometry(0.105, 10), matDark);
      scoopMouth.rotation.y = Math.PI;
      scoopMouth.position.set(-0.54, -0.05, -2.20);
      root.add(scoopMouth);

      // Slim twin underwing radiators
      for (const side of [-1, 1]) {
        const rad = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 1.02), matBody);
        rad.position.set(side * 1.48, -0.22, 0.14);
        root.add(rad);
        const inlet = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.08), matDark);
        inlet.position.set(side * 1.48, -0.22, -0.38);
        root.add(inlet);
      }
    }

    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.58, 0.12), matDark);
    mast.position.set(0, 0.72, 1.38);
    mast.rotation.x = -0.22;
    root.add(mast);

    const wingSections = isElliptical
      ? [
          { x: 0.42, y: -0.22, z: -0.28, chord: 2.48, thick: 1.08 },
          { x: 1.45, y: -0.12, z: -0.26, chord: 2.38, thick: 1.02 },
          { x: 2.75, y: 0.01, z: -0.22, chord: 2.08, thick: 0.90 },
          { x: 4.05, y: 0.14, z: -0.16, chord: 1.62, thick: 0.78 },
          { x: 5.10, y: 0.24, z: -0.11, chord: 1.05, thick: 0.62 },
          { x: 5.66, y: 0.30, z: -0.08, chord: 0.46, thick: 0.44 },
          { x: 5.84, y: 0.32, z: -0.07, chord: 0.16, thick: 0.30 },
        ]
      : [
          { x: 0.42, y: -0.22, z: -0.32, chord: 2.35, thick: 1.08 },
          { x: 1.9, y: -0.09, z: -0.28, chord: 2.02, thick: 0.98 },
          { x: 3.6, y: 0.07, z: -0.22, chord: 1.62, thick: 0.85 },
          { x: 5.05, y: 0.21, z: -0.16, chord: 1.16, thick: 0.70 },
          { x: 5.55, y: 0.26, z: -0.12, chord: 0.68, thick: 0.52 },
          { x: 5.72, y: 0.28, z: -0.10, chord: 0.28, thick: 0.38 },
        ];
    root.add(new THREE.Mesh(createAirfoilWing(wingSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(wingSections, true), matBody));

    const navL = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
    navL.position.set(-5.7, 0.29, -0.1);
    root.add(navL);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
    navR.position.set(5.7, 0.29, -0.1);
    root.add(navR);
    const navTail = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    navTail.position.set(0, 0.24, 5.02);
    root.add(navTail);

    if (vis.hasBf109Details) {
      // Centerline spinner motor-cannon flash + twin upper-cowling MG 131 troughs
      const noseFlash = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.05, 7), flashMat);
      noseFlash.rotation.x = -Math.PI / 2;
      noseFlash.position.set(0, -0.02, -3.98);
      noseFlash.visible = false;
      root.add(noseFlash);
      muzzleFlashes.push(noseFlash);

      for (const bx of [-0.18, 0.18]) {
        const cowlBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.42, 8), matDark);
        cowlBarrel.rotation.x = Math.PI / 2;
        cowlBarrel.position.set(bx, 0.25, -2.50);
        root.add(cowlBarrel);

        const flash = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.68, 6), flashMat);
        flash.rotation.x = -Math.PI / 2;
        flash.position.set(bx, 0.25, -3.02);
        flash.visible = false;
        root.add(flash);
        muzzleFlashes.push(flash);
      }
    } else {
      const barrelPositions = [-2.25, 2.25, -2.85, 2.85];
      for (const bx of barrelPositions) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.55, 8), matDark);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(bx, -0.04, -1.16);
        root.add(barrel);

        const flash = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.85, 6), flashMat);
        flash.rotation.x = -Math.PI / 2;
        flash.position.set(bx, -0.04, -1.7);
        flash.visible = false;
        root.add(flash);
        muzzleFlashes.push(flash);
      }
    }

    const aileronGeo = new THREE.BoxGeometry(1.78, 0.085, 0.34);
    aileronR = new THREE.Mesh(aileronGeo, matControl);
    aileronR.position.set(3.95, 0.12, 0.62);
    aileronR.rotation.z = 0.088;
    root.add(aileronR);
    aileronL = new THREE.Mesh(aileronGeo, matControl);
    aileronL.position.set(-3.95, 0.12, 0.62);
    aileronL.rotation.z = -0.088;
    root.add(aileronL);

    const flapGeo = new THREE.BoxGeometry(1.85, 0.08, 0.44);
    flapGeo.translate(0, 0, 0.22);
    for (const side of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(side * 1.55, -0.09, 0.68);
      piv.rotation.z = side * 0.08;
      piv.add(new THREE.Mesh(flapGeo, matControl));
      root.add(piv);
      flapPivots.push(piv);
    }

    const gearX = vis.hasBf109Details ? 1.04 : 1.62;
    const gearLeftPivot = new THREE.Group();
    gearLeftPivot.position.set(-gearX, -0.18, -0.58);
    const gearRightPivot = new THREE.Group();
    gearRightPivot.position.set(gearX, -0.18, -0.58);
    function buildMainLeg(pivot, side) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.04, 1.48, 8), matStrut);
      leg.position.y = -0.74;
      pivot.add(leg);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.38, 0.04), matBody);
      door.position.set(side * 0.08, -0.70, -0.02);
      door.rotation.y = Math.PI / 2;
      pivot.add(door);
      const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.17, 16);
      wheelGeo.rotateZ(Math.PI / 2);
      const wheel = new THREE.Mesh(wheelGeo, matTire);
      wheel.position.set(side * 0.12, -1.46, 0);
      pivot.add(wheel);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.18, 12), matStrut);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * 0.12, -1.46, 0);
      pivot.add(hub);
    }
    buildMainLeg(gearLeftPivot, -1);
    buildMainLeg(gearRightPivot, 1);
    root.add(gearLeftPivot);
    root.add(gearRightPivot);

    const tailGearPivot = new THREE.Group();
    tailGearPivot.position.set(0, -0.05, 3.85);
    const tailStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.022, 0.48, 6), matStrut);
    tailStrut.position.y = -0.24;
    tailGearPivot.add(tailStrut);
    const tailWheelGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.07, 12);
    tailWheelGeo.rotateZ(Math.PI / 2);
    const tailWheel = new THREE.Mesh(tailWheelGeo, matTire);
    tailWheel.position.y = -0.46;
    tailGearPivot.add(tailWheel);
    root.add(tailGearPivot);

    updateGear = (gPos) => {
      if (vis.hasBf109Details) {
        // Bf 109 narrow splayed stance (±0.14 rad extended) folding cleanly outward into wings
        const retractRad = (1 - gPos) * (Math.PI * 0.44);
        gearLeftPivot.rotation.z = -0.14 - retractRad;
        gearRightPivot.rotation.z = 0.14 + retractRad;
      } else {
        const retractRad = (1 - gPos) * (Math.PI * 0.51);
        gearLeftPivot.rotation.z = retractRad;
        gearRightPivot.rotation.z = -retractRad;
      }
      const showLegs = gPos > 0.03;
      gearLeftPivot.visible = showLegs;
      gearRightPivot.visible = showLegs;
      tailGearPivot.rotation.x = -(1 - gPos) * (Math.PI * 0.46);
      tailGearPivot.visible = showLegs;
    };

    const hStabSections = isElliptical
      ? [
          { x: 0.12, y: 0.24, z: 4.18, chord: 1.08, thick: 0.72 },
          { x: 1.25, y: 0.24, z: 4.24, chord: 0.88, thick: 0.62 },
          { x: 1.88, y: 0.24, z: 4.28, chord: 0.34, thick: 0.42 },
        ]
      : [
          { x: 0.12, y: 0.24, z: 4.18, chord: 1.05, thick: 0.72 },
          { x: 1.38, y: 0.24, z: 4.26, chord: 0.76, thick: 0.62 },
          { x: 1.92, y: 0.24, z: 4.30, chord: 0.38, thick: 0.45 },
        ];
    root.add(new THREE.Mesh(createAirfoilWing(hStabSections, false), matBody));
    root.add(new THREE.Mesh(createAirfoilWing(hStabSections, true), matBody));

    const elevator = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.075, 0.28), matStripe);
    elevator.position.set(0, 0.24, 4.78);
    root.add(elevator);
    elevators.push(elevator);

    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.55, 0);
    finShape.lineTo(1.38, 0.55);
    finShape.quadraticCurveTo(1.15, 1.55, 0.58, 1.62);
    finShape.quadraticCurveTo(0.28, 1.58, 0.18, 0.9);
    finShape.lineTo(0, 0);
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2 });
    finGeo.rotateY(-Math.PI / 2);
    const fin = new THREE.Mesh(finGeo, matBody);
    fin.position.set(0.045, 0.20, 4.02);
    root.add(fin);

    const rudderShape = new THREE.Shape();
    rudderShape.moveTo(0, 0);
    rudderShape.lineTo(0.46, 0);
    rudderShape.quadraticCurveTo(0.56, 0.78, 0.34, 1.48);
    rudderShape.lineTo(0.0, 1.52);
    rudderShape.closePath();
    const rudderGeo = new THREE.ExtrudeGeometry(rudderShape, { depth: 0.075, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1 });
    rudderGeo.rotateY(-Math.PI / 2);
    const rudder = new THREE.Mesh(rudderGeo, matStripe);
    rudder.position.set(0.037, 0.20, 4.92);
    root.add(rudder);
    rudders.push(rudder);

    const singleProp = buildPropellerAssembly({
      vis,
      isBlue,
      matNose,
      matDark,
      propBlurTex,
      propStrobeTex,
      propBladeTex,
      reverseSpin: false,
      faceAft: false,
    });
    singleProp.group.position.set(0, -0.015, isRadial ? -2.76 : -3.05);
    root.add(singleProp.group);
    propAssemblies.push(singleProp);
  }

  // --- Shared Exterior Canopy & 3D Cockpit Interior ---
  const exteriorCanopyGroup = buildExteriorCanopy(canopyStyle, matCanopy, matDark);
  root.add(exteriorCanopyGroup);

  const cockpitInterior = createCockpitInterior(spec.id);
  cockpitInterior.group.visible = true;
  root.add(cockpitInterior.group);

  const primaryProp = propAssemblies[0];

  // Snapshot original materials for gleaming 24K gold King Hunt skin toggling
  const origBody = { map: matBody.map, color: matBody.color.clone(), emissive: matBody.emissive.clone(), emissiveIntensity: matBody.emissiveIntensity, metalness: matBody.metalness, roughness: matBody.roughness };
  const origNose = { color: matNose.color.clone(), emissive: matNose.emissive.clone(), emissiveIntensity: matNose.emissiveIntensity, metalness: matNose.metalness, roughness: matNose.roughness };
  const origStripe = { color: matStripe.color.clone(), emissive: matStripe.emissive.clone(), emissiveIntensity: matStripe.emissiveIntensity, metalness: matStripe.metalness, roughness: matStripe.roughness };
  const origControl = { color: matControl.color.clone(), emissive: matControl.emissive.clone(), emissiveIntensity: matControl.emissiveIntensity, metalness: matControl.metalness, roughness: matControl.roughness };

  let tipLeft = null;
  let tipRight = null;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m?.isMeshBasicMaterial && m.color) {
        const hex = m.color.getHex();
        if (hex === 0xff3333 && !tipLeft) tipLeft = obj.position.clone();
        else if (hex === 0x33ff66 && !tipRight) tipRight = obj.position.clone();
      }
    }
    const skipShadow = mats.some((m) => !m || m.transparent || m.isMeshBasicMaterial);
    if (!skipShadow) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  const wingTips = [
    tipLeft || new THREE.Vector3(-5.7, 0.29, -0.1),
    tipRight || new THREE.Vector3(5.7, 0.29, -0.1),
  ];

  let isKingGold = false;

  return {
    root,
    wingTips,
    propellerGroup: primaryProp.group,
    propAssemblies,
    blurDisc: primaryProp.blurDisc,
    strobeDisc: primaryProp.strobeDisc,
    aileronL,
    aileronR,
    elevator: elevators[0],
    elevators,
    rudder: rudders[0],
    rudders,
    muzzleFlashes,
    exteriorCanopyGroup,
    cockpitInterior,
    setCockpitView(isCockpit) {
      exteriorCanopyGroup.visible = !isCockpit;
    },
    setKingGold(enabled) {
      const want = Boolean(enabled);
      if (want === isKingGold) return;
      isKingGold = want;
      if (want) {
        matBody.map = null;
        matBody.color.setHex(0xffd24a);
        matBody.emissive.setHex(0x7a4e00);
        matBody.emissiveIntensity = 0.48;
        matBody.metalness = 0.92;
        matBody.roughness = 0.16;
        matNose.color.setHex(0xffe885);
        matNose.emissive.setHex(0x996600);
        matNose.emissiveIntensity = 0.45;
        matNose.metalness = 0.95;
        matNose.roughness = 0.14;
        matStripe.color.setHex(0xffaa00);
        matStripe.emissive.setHex(0x663800);
        matStripe.emissiveIntensity = 0.42;
        matStripe.metalness = 0.92;
        matStripe.roughness = 0.16;
        matControl.color.setHex(0xf0b828);
        matControl.emissive.setHex(0x664000);
        matControl.emissiveIntensity = 0.40;
        matControl.metalness = 0.90;
        matControl.roughness = 0.18;
      } else {
        matBody.map = origBody.map;
        matBody.color.copy(origBody.color);
        matBody.emissive.copy(origBody.emissive);
        matBody.emissiveIntensity = origBody.emissiveIntensity;
        matBody.metalness = origBody.metalness;
        matBody.roughness = origBody.roughness;
        matNose.color.copy(origNose.color);
        matNose.emissive.copy(origNose.emissive);
        matNose.emissiveIntensity = origNose.emissiveIntensity;
        matNose.metalness = origNose.metalness;
        matNose.roughness = origNose.roughness;
        matStripe.color.copy(origStripe.color);
        matStripe.emissive.copy(origStripe.emissive);
        matStripe.emissiveIntensity = origStripe.emissiveIntensity;
        matStripe.metalness = origStripe.metalness;
        matStripe.roughness = origStripe.roughness;
        matControl.color.copy(origControl.color);
        matControl.emissive.copy(origControl.emissive);
        matControl.emissiveIntensity = origControl.emissiveIntensity;
        matControl.metalness = origControl.metalness;
        matControl.roughness = origControl.roughness;
      }
      matBody.needsUpdate = true;
    },
    updateVisuals(state, dt, isSelfCockpit = false) {
      const ang = state.propAngle || 0;
      const rpm = state.rpm || 1200;
      const rpmNorm = Math.min(1, Math.max(0, (rpm - 550) / 1900));
      const bladeAlpha = Math.max(0.14, 0.96 - rpmNorm * 0.80);

      for (const p of propAssemblies) {
        const sAng = ang * p.spinDir;
        p.group.rotation.z = sAng;
        p.bladeMat.opacity = bladeAlpha;
        p.cuffMat.opacity = Math.max(0.32, bladeAlpha);
        p.blurDisc.material.opacity = 0.14 + rpmNorm * 0.72;
        p.blurDisc.rotation.z = sAng * 0.35;
        p.strobeDisc.material.opacity = 0.10 + rpmNorm * 0.62;
        p.strobeDisc.rotation.z = -sAng * 0.72 + Math.sin(performance.now() * 0.017) * 0.25;
      }

      if (updateElevons) {
        updateElevons(state);
      } else {
        if (aileronR) aileronR.rotation.x = state.aileron * 0.45;
        if (aileronL) aileronL.rotation.x = -state.aileron * 0.45;
        for (const e of elevators) {
          e.rotation.x = state.elevator * 0.45;
        }
      }
      for (const r of rudders) {
        r.rotation.y = -state.rudder * 0.48;
      }

      updateGear(state.gearPos ?? 0);
      updateRocket(state);

      const fPos = state.flapPos ?? 0;
      for (const piv of flapPivots) {
        piv.rotation.x = fPos * 0.62;
      }

      const showFlash = Boolean(state.firing && state.alive);
      for (const f of muzzleFlashes) {
        f.visible = showFlash && Math.random() > 0.25;
        if (f.visible) {
          const s = 0.75 + Math.random() * 0.65;
          f.scale.set(s, s, s);
        }
      }

      if (isSelfCockpit) {
        cockpitInterior.update(state, dt, true);
      }
      root.visible = Boolean(state.alive);
    },
  };
}
