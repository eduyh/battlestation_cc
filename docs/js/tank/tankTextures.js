// Lightweight procedural CanvasTexture library for BATTLE STATION : TANK
// Zero external image downloads; all textures are small (256x256 / 512x256) & cached.
import * as THREE from 'three';

function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function hexToRgb(hex) {
  const n = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function finalizeTexture(canvas, { repeatX = 1, repeatY = 1, isColor = true, wrap = THREE.RepeatWrapping } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildGroundDetailTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  // Bright neutral base so terrain vertex colors control overall hue cleanly
  ctx.fillStyle = '#e8e8e4';
  ctx.fillRect(0, 0, size, size);

  // Broad soft soil/grass patches
  for (let i = 0; i < 65; i++) {
    const x = hash2(i, 1) * size;
    const y = hash2(i, 2) * size;
    const r = 10 + hash2(i, 3) * 28;
    const dark = hash2(i, 4) < 0.52;
    const alpha = 0.05 + hash2(i, 5) * 0.08;
    ctx.fillStyle = dark ? `rgba(55,62,40,${alpha})` : `rgba(255,252,235,${alpha})`;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Fine blade & grit speckles
  for (let i = 0; i < 1600; i++) {
    const x = Math.floor(hash2(i, 11) * size);
    const y = Math.floor(hash2(i, 12) * size);
    const sz = hash2(i, 13) < 0.8 ? 1 : 2;
    const v = 165 + Math.floor(hash2(i, 14) * 85);
    const a = 0.14 + hash2(i, 15) * 0.16;
    ctx.fillStyle = `rgba(${v},${clampByte(v + 4)},${clampByte(v - 8)},${a})`;
    ctx.fillRect(x, y, sz, sz);
  }
  return finalizeTexture(c, { repeatX: 96, repeatY: 96, isColor: true });
}

function buildRoadTexture() {
  const w = 256;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8b7b62';
  ctx.fillRect(0, 0, w, h);

  // Soft grassy shoulders along left/right edges
  const leftEdge = ctx.createLinearGradient(0, 0, 42, 0);
  leftEdge.addColorStop(0, 'rgba(66,78,44,0.85)');
  leftEdge.addColorStop(1, 'rgba(66,78,44,0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, 42, h);

  const rightEdge = ctx.createLinearGradient(w, 0, w - 42, 0);
  rightEdge.addColorStop(0, 'rgba(66,78,44,0.85)');
  rightEdge.addColorStop(1, 'rgba(66,78,44,0)');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(w - 42, 0, 42, h);

  // Dual compacted wheel/tank ruts running vertically (V axis along road)
  for (const cx of [w * 0.30, w * 0.70]) {
    const grad = ctx.createLinearGradient(cx - 26, 0, cx + 26, 0);
    grad.addColorStop(0, 'rgba(68,57,42,0)');
    grad.addColorStop(0.5, 'rgba(62,50,36,0.45)');
    grad.addColorStop(1, 'rgba(68,57,42,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - 26, 0, 52, h);
  }

  // Scattered gravel & track tread impressions
  for (let i = 0; i < 950; i++) {
    const x = Math.floor(hash2(i, 21) * w);
    const y = Math.floor(hash2(i, 22) * h);
    const dark = hash2(i, 23) < 0.5;
    ctx.fillStyle = dark ? 'rgba(54,44,32,0.22)' : 'rgba(205,190,162,0.18)';
    ctx.fillRect(x, y, 2, 2);
  }
  return finalizeTexture(c, { repeatX: 1, repeatY: 28, isColor: true });
}

function buildPlazaTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#575046';
  ctx.fillRect(0, 0, size, size);

  const rows = 16;
  const cols = 12;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const shade = 112 + Math.floor((hash2(col + 10, r) - 0.5) * 44);
      const warm = Math.floor((hash2(col + 30, r + 5) - 0.5) * 14);
      ctx.fillStyle = `rgb(${clampByte(shade + warm)},${clampByte(shade + 2)},${clampByte(shade - 6)})`;
      ctx.fillRect(col * cw + off + 1.5, r * rh + 1.5, cw - 3, rh - 3);
    }
  }
  return finalizeTexture(c, { repeatX: 16, repeatY: 16, isColor: true });
}

function buildBrickCanvas(hex, bumpOnly = false) {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const { r: br, g: bg, b: bb } = hexToRgb(hex);

  // Mortar bed
  ctx.fillStyle = bumpOnly ? '#2c2c2c' : '#8b8072';
  ctx.fillRect(0, 0, size, size);

  const rows = 16;
  const cols = 8;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const v = (hash2(col + 17, r + 3) - 0.5) * 34;
      if (bumpOnly) {
        const lum = clampByte(196 + v);
        ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
      } else {
        ctx.fillStyle = `rgb(${clampByte(br + v)},${clampByte(bg + v * 0.72)},${clampByte(bb + v * 0.62)})`;
      }
      ctx.fillRect(col * cw + off + 1.2, r * rh + 1.2, cw - 2.4, rh - 2.4);
    }
  }

  // Subtle lower damp weathering & vertical grime streaks (diffuse only)
  if (!bumpOnly) {
    const damp = ctx.createLinearGradient(0, size * 0.68, 0, size);
    damp.addColorStop(0, 'rgba(30,24,18,0)');
    damp.addColorStop(1, 'rgba(28,22,16,0.28)');
    ctx.fillStyle = damp;
    ctx.fillRect(0, size * 0.68, size, size * 0.32);
  }
  return c;
}

function buildPlasterCanvas(hex, bumpOnly = false) {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const { r: br, g: bg, b: bb } = hexToRgb(hex);

  ctx.fillStyle = bumpOnly ? '#808080' : `rgb(${br},${bg},${bb})`;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 85; i++) {
    const x = hash2(i, 41) * size;
    const y = hash2(i, 42) * size;
    const rad = 8 + hash2(i, 43) * 28;
    const dark = hash2(i, 44) < 0.55;
    const a = bumpOnly ? 0.14 : (0.06 + hash2(i, 45) * 0.09);
    ctx.fillStyle = dark ? `rgba(40,34,26,${a})` : `rgba(255,248,230,${a})`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!bumpOnly) {
    // Rain streaks from eaves
    for (let i = 0; i < 24; i++) {
      const sx = hash2(i, 51) * size;
      const sh = 40 + hash2(i, 52) * 140;
      const g = ctx.createLinearGradient(0, 0, 0, sh);
      g.addColorStop(0, 'rgba(42,36,28,0.18)');
      g.addColorStop(1, 'rgba(42,36,28,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, 0, 4 + hash2(i, 53) * 8, sh);
    }
    // Lower damp ground splash
    const damp = ctx.createLinearGradient(0, size * 0.72, 0, size);
    damp.addColorStop(0, 'rgba(35,30,24,0)');
    damp.addColorStop(1, 'rgba(35,30,24,0.28)');
    ctx.fillStyle = damp;
    ctx.fillRect(0, size * 0.72, size, size * 0.28);
  }
  return c;
}

function buildRoofCanvas(hex, bumpOnly = false) {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const { r: br, g: bg, b: bb } = hexToRgb(hex);

  ctx.fillStyle = bumpOnly ? '#222222' : `rgb(${clampByte(br * 0.52)},${clampByte(bg * 0.52)},${clampByte(bb * 0.52)})`;
  ctx.fillRect(0, 0, size, size);

  const rows = 14;
  const cols = 12;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + off;
      const y = r * rh;
      const v = (hash2(col + 9, r + 23) - 0.5) * 32;
      if (bumpOnly) {
        const g = ctx.createLinearGradient(0, y, 0, y + rh);
        g.addColorStop(0, '#555555');
        g.addColorStop(1, '#ececec');
        ctx.fillStyle = g;
      } else {
        const g = ctx.createLinearGradient(0, y, 0, y + rh);
        g.addColorStop(0, `rgb(${clampByte(br + v + 14)},${clampByte(bg + v * 0.8 + 10)},${clampByte(bb + v * 0.7 + 8)})`);
        g.addColorStop(1, `rgb(${clampByte(br + v - 22)},${clampByte(bg + v * 0.7 - 16)},${clampByte(bb + v * 0.6 - 14)})`);
        ctx.fillStyle = g;
      }
      ctx.fillRect(x + 1, y + 0.8, cw - 2, rh - 1.4);
    }
  }
  return c;
}

function buildStoneCanvas(bumpOnly = false) {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bumpOnly ? '#2e2e2e' : '#5e5850';
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const v = (hash2(col + 5, r + 19) - 0.5) * 38;
      if (bumpOnly) {
        const lum = clampByte(192 + v);
        ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
      } else {
        ctx.fillStyle = `rgb(${clampByte(126 + v)},${clampByte(120 + v)},${clampByte(110 + v)})`;
      }
      ctx.fillRect(col * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  return c;
}

function buildSandbagTexture() {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9b8a6b';
  ctx.fillRect(0, 0, size, size);

  // Subtle burlap weave
  for (let y = 0; y < size; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(60,48,32,0.16)' : 'rgba(220,205,172,0.12)';
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 6) {
    ctx.fillStyle = 'rgba(55,44,28,0.12)';
    ctx.fillRect(x, 0, 1, size);
  }
  // Center seam crease
  ctx.strokeStyle = 'rgba(52,40,24,0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.5);
  ctx.lineTo(size, size * 0.5);
  ctx.stroke();
  return finalizeTexture(c, { repeatX: 1, repeatY: 1, isColor: true });
}

function buildShadowTexture() {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.49);
  g.addColorStop(0.0, 'rgba(12,16,12,0.46)');
  g.addColorStop(0.55, 'rgba(12,16,12,0.28)');
  g.addColorStop(1.0, 'rgba(12,16,12,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return finalizeTexture(c, { repeatX: 1, repeatY: 1, isColor: true, wrap: THREE.ClampToEdgeWrapping });
}

function buildSkyTexture() {
  const w = 512;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  // Sunlit European late-afternoon sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.00, '#4476a8');
  grad.addColorStop(0.32, '#73a3cc');
  grad.addColorStop(0.49, '#c7d8e2');
  grad.addColorStop(0.54, '#e6d8c0');
  grad.addColorStop(0.62, '#a7b8c0');
  grad.addColorStop(1.00, '#62737c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft sunlit clouds along upper horizon band
  for (let i = 0; i < 42; i++) {
    const cx = hash2(i, 71) * w;
    const cy = h * (0.24 + hash2(i, 72) * 0.22);
    const rx = 20 + hash2(i, 73) * 58;
    const ry = 6 + hash2(i, 74) * 14;
    const alpha = 0.08 + hash2(i, 75) * 0.16;
    ctx.fillStyle = `rgba(255,248,236,${alpha})`;
    for (const ox of [-w, 0, w]) {
      ctx.beginPath();
      ctx.ellipse(cx + ox, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return finalizeTexture(c, { repeatX: 1, repeatY: 1, isColor: true, wrap: THREE.RepeatWrapping });
}

function buildBeamTexture() {
  const c = makeCanvas(32, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0.0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.12)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 128);
  return finalizeTexture(c, { repeatX: 1, repeatY: 1, isColor: false, wrap: THREE.ClampToEdgeWrapping });
}

function buildCapBadgeTexture(id) {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Bold white diamond shield (tinted dynamically via sprite material color!)
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = 46;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fillStyle = 'rgba(14, 20, 26, 0.88)';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.font = '900 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(id || ''), cx, cy + 3);
  return finalizeTexture(c, { repeatX: 1, repeatY: 1, isColor: true, wrap: THREE.ClampToEdgeWrapping });
}

export function createBattlefieldTextures() {
  const brickCache = new Map();
  const plasterCache = new Map();
  const roofCache = new Map();
  const badgeCache = new Map();

  const brickBump = finalizeTexture(buildBrickCanvas(0x888888, true), { repeatX: 2, repeatY: 2, isColor: false });
  const plasterBump = finalizeTexture(buildPlasterCanvas(0x888888, true), { repeatX: 1.5, repeatY: 1.5, isColor: false });
  const roofBump = finalizeTexture(buildRoofCanvas(0x888888, true), { repeatX: 2, repeatY: 2, isColor: false });
  const stoneTex = finalizeTexture(buildStoneCanvas(false), { repeatX: 2, repeatY: 1.5, isColor: true });
  const stoneBump = finalizeTexture(buildStoneCanvas(true), { repeatX: 2, repeatY: 1.5, isColor: false });

  return {
    groundTex: buildGroundDetailTexture(),
    roadTex: buildRoadTexture(),
    plazaTex: buildPlazaTexture(),
    sandbagTex: buildSandbagTexture(),
    shadowTex: buildShadowTexture(),
    skyTex: buildSkyTexture(),
    beamTex: buildBeamTexture(),
    brickBump,
    plasterBump,
    roofBump,
    stoneTex,
    stoneBump,
    makeBrickTex(hex) {
      if (!brickCache.has(hex)) {
        brickCache.set(hex, finalizeTexture(buildBrickCanvas(hex, false), { repeatX: 2, repeatY: 2, isColor: true }));
      }
      return brickCache.get(hex);
    },
    makePlasterTex(hex) {
      if (!plasterCache.has(hex)) {
        plasterCache.set(hex, finalizeTexture(buildPlasterCanvas(hex, false), { repeatX: 1.5, repeatY: 1.5, isColor: true }));
      }
      return plasterCache.get(hex);
    },
    makeRoofTex(hex) {
      if (!roofCache.has(hex)) {
        roofCache.set(hex, finalizeTexture(buildRoofCanvas(hex, false), { repeatX: 2, repeatY: 2, isColor: true }));
      }
      return roofCache.get(hex);
    },
    makeCapBadgeTex(id) {
      if (!badgeCache.has(id)) {
        badgeCache.set(id, buildCapBadgeTexture(id));
      }
      return badgeCache.get(id);
    },
  };
}
