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
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeBumpFromCanvas(srcCanvas, { repeatX = 1, repeatY = 1, wrap = THREE.RepeatWrapping } = {}) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const bc = makeCanvas(w, h);
  const bctx = bc.getContext('2d');
  const sctx = srcCanvas.getContext('2d');
  const src = sctx.getImageData(0, 0, w, h);
  const dst = bctx.createImageData(w, h);
  const sd = src.data;
  const dd = dst.data;
  for (let i = 0; i < sd.length; i += 4) {
    const lum = clampByte(sd[i] * 0.299 + sd[i + 1] * 0.587 + sd[i + 2] * 0.114);
    dd[i] = lum;
    dd[i + 1] = lum;
    dd[i + 2] = lum;
    dd[i + 3] = 255;
  }
  bctx.putImageData(dst, 0, 0);
  return finalizeTexture(bc, { repeatX, repeatY, isColor: false, wrap });
}

function buildGroundDetailTexture() {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  // Bright neutral base so terrain vertex colors control overall biome hue cleanly
  ctx.fillStyle = '#e6e6e0';
  ctx.fillRect(0, 0, size, size);

  // Broad multi-scale soil / grass / dry-earth blotches (seamless toroidal wrap)
  for (let i = 0; i < 120; i++) {
    const x = hash2(i, 1) * size;
    const y = hash2(i, 2) * size;
    const r = 16 + hash2(i, 3) * 48;
    const roll = hash2(i, 4);
    const alpha = 0.05 + hash2(i, 5) * 0.09;
    ctx.fillStyle = roll < 0.42
      ? `rgba(54,60,36,${alpha})`
      : roll < 0.72
        ? `rgba(116,96,62,${alpha * 0.85})`
        : `rgba(255,250,224,${alpha})`;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Subtle organic furrow/track streaks
  for (let i = 0; i < 38; i++) {
    const y = hash2(i, 7) * size;
    const h = 3 + hash2(i, 8) * 7;
    ctx.fillStyle = `rgba(68,62,42,${0.03 + hash2(i, 9) * 0.04})`;
    ctx.fillRect(0, y, size, h);
  }

  // Fine grass tufts, grit & pebbles
  for (let i = 0; i < 3600; i++) {
    const x = Math.floor(hash2(i, 11) * size);
    const y = Math.floor(hash2(i, 12) * size);
    const sz = hash2(i, 13) < 0.76 ? 1 : (hash2(i, 16) < 0.8 ? 2 : 3);
    const v = 148 + Math.floor(hash2(i, 14) * 98);
    const a = 0.14 + hash2(i, 15) * 0.18;
    ctx.fillStyle = `rgba(${v},${clampByte(v + 4)},${clampByte(v - 10)},${a})`;
    ctx.fillRect(x, y, sz, sz);
  }
  return finalizeTexture(c, { repeatX: 54, repeatY: 54, isColor: true });
}

function buildGroundBumpTexture() {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 160; i++) {
    const x = hash2(i, 61) * size;
    const y = hash2(i, 62) * size;
    const r = 10 + hash2(i, 63) * 32;
    const bright = hash2(i, 64) < 0.5;
    ctx.fillStyle = bright ? 'rgba(220,220,220,0.16)' : 'rgba(38,38,38,0.16)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  for (let i = 0; i < 2800; i++) {
    const x = Math.floor(hash2(i, 71) * size);
    const y = Math.floor(hash2(i, 72) * size);
    const lum = 70 + Math.floor(hash2(i, 73) * 145);
    ctx.fillStyle = `rgba(${lum},${lum},${lum},0.30)`;
    ctx.fillRect(x, y, 2, 2);
  }
  return finalizeTexture(c, { repeatX: 54, repeatY: 54, isColor: false });
}

function buildUrbanGroundTexture() {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cbc6be';
  ctx.fillRect(0, 0, size, size);

  // Subtle European stone slab grid
  const step = 64;
  ctx.strokeStyle = 'rgba(72,66,58,0.22)';
  ctx.lineWidth = 2;
  for (let p = 0; p < size; p += step) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }
  // Slightly varied paving slab tones
  for (let gx = 0; gx < size / step; gx++) {
    for (let gy = 0; gy < size / step; gy++) {
      const delta = (hash2(gx + 13, gy + 7) - 0.5) * 32;
      const v = clampByte(200 + delta);
      ctx.fillStyle = `rgba(${v},${clampByte(v - 4)},${clampByte(v - 10)},0.25)`;
      ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);
    }
  }
  // Soot & plaster dust blotches
  for (let i = 0; i < 85; i++) {
    const x = hash2(i, 81) * size;
    const y = hash2(i, 82) * size;
    const r = 14 + hash2(i, 83) * 42;
    const soot = hash2(i, 84) < 0.55;
    ctx.fillStyle = soot ? 'rgba(42,38,34,0.12)' : 'rgba(220,210,192,0.13)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Scattered pebble & brick rubble grit
  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(hash2(i, 91) * size);
    const y = Math.floor(hash2(i, 92) * size);
    const roll = hash2(i, 93);
    ctx.fillStyle = roll < 0.14 ? 'rgba(138,76,60,0.28)' : roll < 0.5 ? 'rgba(72,66,60,0.24)' : 'rgba(230,224,212,0.24)';
    ctx.fillRect(x, y, 2, 2);
  }
  return finalizeTexture(c, { repeatX: 62, repeatY: 62, isColor: true });
}

function buildCraterTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Soft outer blasted dirt rim
  const rim = ctx.createRadialGradient(cx, cy, 42, cx, cy, 122);
  rim.addColorStop(0.0, 'rgba(26, 22, 18, 0.92)');
  rim.addColorStop(0.42, 'rgba(54, 44, 34, 0.85)');
  rim.addColorStop(0.68, 'rgba(104, 86, 62, 0.55)');
  rim.addColorStop(0.86, 'rgba(84, 70, 50, 0.22)');
  rim.addColorStop(1.0, 'rgba(60, 50, 38, 0)');
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(cx, cy, 124, 0, Math.PI * 2);
  ctx.fill();

  // Scattered radial ejecta dirt clods
  for (let i = 0; i < 90; i++) {
    const ang = hash2(i, 101) * Math.PI * 2;
    const rad = 28 + hash2(i, 102) * 86;
    const sz = 2 + hash2(i, 103) * 5;
    ctx.fillStyle = hash2(i, 104) < 0.5 ? 'rgba(32,26,20,0.62)' : 'rgba(122,102,74,0.45)';
    ctx.fillRect(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, sz, sz);
  }
  return finalizeTexture(c, { repeatX: 1, repeatY: 1, isColor: true, wrap: THREE.ClampToEdgeWrapping });
}

function buildMudPatchTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Multi-lobe irregular organic patch (tinted dynamically by material color!)
  for (let i = 0; i < 14; i++) {
    const ox = (hash2(i, 111) - 0.5) * 86;
    const oy = (hash2(i, 112) - 0.5) * 86;
    const rad = 36 + hash2(i, 113) * 44;
    const g = ctx.createRadialGradient(cx + ox, cy + oy, rad * 0.15, cx + ox, cy + oy, rad);
    g.addColorStop(0.0, 'rgba(255,255,255,0.46)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.22)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(c, { repeatX: 1, repeatY: 1, isColor: true, wrap: THREE.ClampToEdgeWrapping });
}

function buildRoadTextures() {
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
  for (let i = 0; i < 1200; i++) {
    const x = Math.floor(hash2(i, 21) * w);
    const y = Math.floor(hash2(i, 22) * h);
    const dark = hash2(i, 23) < 0.5;
    ctx.fillStyle = dark ? 'rgba(54,44,32,0.24)' : 'rgba(205,190,162,0.20)';
    ctx.fillRect(x, y, 2, 2);
  }
  return {
    roadTex: finalizeTexture(c, { repeatX: 1, repeatY: 28, isColor: true }),
    roadBump: makeBumpFromCanvas(c, { repeatX: 1, repeatY: 28 }),
  };
}

function buildPlazaTextures() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#47423a';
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
  return {
    plazaTex: finalizeTexture(c, { repeatX: 16, repeatY: 16, isColor: true }),
    plazaBump: makeBumpFromCanvas(c, { repeatX: 16, repeatY: 16 }),
  };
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

function buildSandbagTextures() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9b8a6b';
  ctx.fillRect(0, 0, size, size);

  // Subtle burlap weave
  for (let y = 0; y < size; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(60,48,32,0.18)' : 'rgba(220,205,172,0.14)';
    ctx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 8) {
    ctx.fillStyle = 'rgba(55,44,28,0.14)';
    ctx.fillRect(x, 0, 2, size);
  }
  // Center seam crease
  ctx.strokeStyle = 'rgba(52,40,24,0.44)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.5);
  ctx.lineTo(size, size * 0.5);
  ctx.stroke();
  return {
    sandbagTex: finalizeTexture(c, { repeatX: 1, repeatY: 1, isColor: true }),
    sandbagBump: makeBumpFromCanvas(c, { repeatX: 1, repeatY: 1 }),
  };
}

function buildWaterTextures() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#24586f';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 280; i++) {
    const x = hash2(i, 91) * size;
    const y = hash2(i, 92) * size;
    const rx = 10 + hash2(i, 93) * 26;
    const ry = 2 + hash2(i, 94) * 3.8;
    const bright = i % 2 === 0;
    ctx.fillStyle = bright ? 'rgba(165,212,228,0.24)' : 'rgba(14,38,52,0.28)';
    for (const ox of [-size, 0, size]) {
      ctx.beginPath();
      ctx.ellipse(x + ox, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return {
    waterTex: finalizeTexture(c, { repeatX: 6, repeatY: 28, isColor: true }),
    waterBump: makeBumpFromCanvas(c, { repeatX: 6, repeatY: 28 }),
  };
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
  const w = 1024;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  // Rich sunlit European late-afternoon sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.00, '#325d8a');
  grad.addColorStop(0.24, '#5a8ab8');
  grad.addColorStop(0.42, '#9ec0d8');
  grad.addColorStop(0.495, '#e2d8c5');
  grad.addColorStop(0.54, '#c2c4be');
  grad.addColorStop(1.00, '#5a686e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Multi-layered sunlit cumulus & stratus clouds wrapping seamlessly across x
  for (let i = 0; i < 84; i++) {
    const cx = hash2(i, 71) * w;
    const cy = h * (0.14 + hash2(i, 72) * 0.32);
    const rx = 44 + hash2(i, 73) * 120;
    const ry = 10 + hash2(i, 74) * 28;
    const kind = i % 3;
    const a0 = kind === 0 ? 0.34 : (kind === 1 ? 0.24 : 0.26);
    for (const ox of [-w, 0, w]) {
      ctx.save();
      ctx.translate(cx + ox, cy);
      ctx.scale(1, ry / rx);
      const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      if (kind === 0) {
        cg.addColorStop(0, `rgba(255,250,238,${a0})`);
        cg.addColorStop(0.55, `rgba(232,232,226,${a0 * 0.5})`);
      } else if (kind === 1) {
        cg.addColorStop(0, `rgba(92,108,128,${a0})`);
        cg.addColorStop(0.6, `rgba(128,144,160,${a0 * 0.45})`);
      } else {
        cg.addColorStop(0, `rgba(248,236,214,${a0})`);
        cg.addColorStop(0.55, `rgba(206,214,220,${a0 * 0.4})`);
      }
      cg.addColorStop(1, 'rgba(190,206,218,0)');
      ctx.fillStyle = cg;
      ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
      ctx.restore();
    }
  }

  // Warm sun glow halo aligned with directional light azimuth (220, 320, 140)
  const sunAz = Math.atan2(220, 140);
  const sx = (((sunAz / (Math.PI * 2)) + 0.75) % 1 + 1) % 1 * w;
  const sy = h * 0.28;
  const sg = ctx.createRadialGradient(sx, sy, 6, sx, sy, 210);
  sg.addColorStop(0, 'rgba(255,250,226,0.92)');
  sg.addColorStop(0.20, 'rgba(255,234,186,0.48)');
  sg.addColorStop(0.55, 'rgba(240,214,174,0.18)');
  sg.addColorStop(1, 'rgba(240,214,174,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, h);

  // Distant rolling hills, treeline, and European village roofs/spire along horizon
  const horizonY = h * 0.505;
  ctx.fillStyle = 'rgba(72,84,78,0.68)';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.58);
  for (let x = 0; x <= w; x += 4) {
    const wave = Math.sin(x * 0.018) * 6.5 + Math.sin(x * 0.055) * 3.5 + Math.sin(x * 0.16) * 2.0;
    ctx.lineTo(x, horizonY - 5 + wave);
  }
  ctx.lineTo(w, h * 0.58);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(60,68,66,0.78)';
  for (const bx of [185, 495, 760]) {
    ctx.fillRect(bx, horizonY - 11, 18, 11);
    ctx.beginPath();
    ctx.moveTo(bx - 2, horizonY - 11);
    ctx.lineTo(bx + 9, horizonY - 18);
    ctx.lineTo(bx + 20, horizonY - 11);
    ctx.closePath();
    ctx.fill();
  }
  // Distant steeple silhouette
  const spX = 516;
  ctx.fillRect(spX - 4, horizonY - 22, 8, 22);
  ctx.beginPath();
  ctx.moveTo(spX - 5, horizonY - 22);
  ctx.lineTo(spX, horizonY - 42);
  ctx.lineTo(spX + 5, horizonY - 22);
  ctx.closePath();
  ctx.fill();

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

function buildHouseFacadeCanvas(hex, isBrick = false) {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const base = isBrick ? buildBrickCanvas(hex, false) : buildPlasterCanvas(hex, false);
  ctx.drawImage(base, 0, 0, size, size);

  // Baked upper stone cornice band under eaves
  ctx.fillStyle = '#d0c6b5';
  ctx.fillRect(0, 0, size, 24);
  ctx.fillStyle = 'rgba(20,16,12,0.28)';
  ctx.fillRect(0, 24, size, 10);

  // Baked lower stone foundation plinth
  ctx.fillStyle = '#7e786e';
  ctx.fillRect(0, size - 64, size, 64);
  ctx.fillStyle = 'rgba(20,16,12,0.34)';
  ctx.fillRect(0, size - 68, size, 6);

  // 2 upper-floor & 2 lower-floor multi-pane windows with shutters, lintels & sills
  const drawWin = (cx, cy, w, h, hasShutters = true) => {
    const x = cx - w * 0.5;
    const y = cy - h * 0.5;
    if (hasShutters) {
      ctx.fillStyle = '#3b4d3e';
      ctx.fillRect(x - 20, y, 18, h);
      ctx.fillRect(x + w + 2, y, 18, h);
      ctx.fillStyle = 'rgba(20,26,20,0.35)';
      for (let sy = y + 8; sy < y + h - 4; sy += 10) {
        ctx.fillRect(x - 19, sy, 16, 2);
        ctx.fillRect(x + w + 3, sy, 16, 2);
      }
    }
    ctx.fillStyle = '#c8bfb0';
    ctx.fillRect(x - 4, y - 6, w + 8, 8);
    ctx.fillRect(x - 6, y + h, w + 12, 8);
    const wg = ctx.createLinearGradient(x, y, x + w, y + h);
    wg.addColorStop(0, '#2c3a46');
    wg.addColorStop(0.45, '#192026');
    wg.addColorStop(1, '#101418');
    ctx.fillStyle = wg;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(205,198,184,0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, y); ctx.lineTo(cx, y + h);
    ctx.moveTo(x, cy); ctx.lineTo(x + w, cy);
    ctx.moveTo(x, y + h * 0.25); ctx.lineTo(x + w, y + h * 0.25);
    ctx.stroke();
  };
  drawWin(148, 172, 72, 96, true);
  drawWin(364, 172, 72, 96, true);
  drawWin(148, 356, 68, 84, true);
  // Subtle wooden entrance door with plank lines & iron handle on lower right
  ctx.fillStyle = '#4b3322';
  ctx.fillRect(332, 316, 64, 132);
  ctx.strokeStyle = '#241810';
  ctx.lineWidth = 3;
  ctx.strokeRect(332, 316, 64, 132);
  for (let dx = 348; dx < 392; dx += 16) {
    ctx.beginPath();
    ctx.moveTo(dx, 316); ctx.lineTo(dx, 448);
    ctx.stroke();
  }
  ctx.fillStyle = '#202428';
  ctx.beginPath();
  ctx.arc(384, 386, 4, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

export function createBattlefieldTextures() {
  const brickCache = new Map();
  const plasterCache = new Map();
  const facadeCache = new Map();
  const roofCache = new Map();
  const badgeCache = new Map();

  const brickBump = finalizeTexture(buildBrickCanvas(0x888888, true), { repeatX: 2, repeatY: 2, isColor: false });
  const plasterBump = finalizeTexture(buildPlasterCanvas(0x888888, true), { repeatX: 1.5, repeatY: 1.5, isColor: false });
  const roofBump = finalizeTexture(buildRoofCanvas(0x888888, true), { repeatX: 2, repeatY: 2, isColor: false });
  const stoneTex = finalizeTexture(buildStoneCanvas(false), { repeatX: 2, repeatY: 1.5, isColor: true });
  const stoneBump = finalizeTexture(buildStoneCanvas(true), { repeatX: 2, repeatY: 1.5, isColor: false });

  const { roadTex, roadBump } = buildRoadTextures();
  const { plazaTex, plazaBump } = buildPlazaTextures();
  const { sandbagTex, sandbagBump } = buildSandbagTextures();
  const { waterTex, waterBump } = buildWaterTextures();

  return {
    groundTex: buildGroundDetailTexture(),
    groundBump: buildGroundBumpTexture(),
    urbanGroundTex: buildUrbanGroundTexture(),
    craterTex: buildCraterTexture(),
    mudPatchTex: buildMudPatchTexture(),
    roadTex,
    roadBump,
    plazaTex,
    plazaBump,
    sandbagTex,
    sandbagBump,
    waterTex,
    waterBump,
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
    makeHouseFacadeTex(hex, isBrick = false) {
      const key = `${hex}_${isBrick ? 'b' : 'p'}`;
      if (!facadeCache.has(key)) {
        facadeCache.set(key, finalizeTexture(buildHouseFacadeCanvas(hex, isBrick), { repeatX: 1, repeatY: 1, isColor: true }));
      }
      return facadeCache.get(key);
    },
  };
}
