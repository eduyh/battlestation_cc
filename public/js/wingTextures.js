// Lightweight procedural CanvasTexture library for BATTLE STATION : WING
// Zero external image downloads; mipmapped, anisotropic, shared across islands & airbases.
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

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function finalizeTex(canvas, { repeatX = 1, repeatY = 1, isColor = true, wrap = THREE.RepeatWrapping, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildIslandDetailPair() {
  const size = 512;
  const diff = makeCanvas(size, size);
  const dCtx = diff.getContext('2d');
  const bump = makeCanvas(size, size);
  const bCtx = bump.getContext('2d');

  // Bright neutral base so island vertex colors control beach/grass/forest/rock hue
  dCtx.fillStyle = '#ecece6';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 120; i++) {
    const x = hash2(i, 1) * size;
    const y = hash2(i, 2) * size;
    const r = 18 + hash2(i, 3) * 52;
    const dark = hash2(i, 4) < 0.52;
    const a = 0.06 + hash2(i, 5) * 0.09;
    dCtx.fillStyle = dark ? `rgba(52,60,40,${a})` : `rgba(255,252,238,${a})`;
    bCtx.fillStyle = dark ? 'rgba(60,60,60,0.22)' : 'rgba(205,205,205,0.22)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        dCtx.beginPath();
        dCtx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        dCtx.fill();
        bCtx.beginPath();
        bCtx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  for (let i = 0; i < 5200; i++) {
    const x = Math.floor(hash2(i, 11) * size);
    const y = Math.floor(hash2(i, 12) * size);
    const rsz = hash2(i, 13);
    const sz = rsz < 0.62 ? 1 : (rsz < 0.9 ? 2 : 3);
    const v = 165 + Math.floor(hash2(i, 14) * 85);
    dCtx.fillStyle = `rgba(${v},${clampByte(v + 3)},${clampByte(v - 6)},0.22)`;
    dCtx.fillRect(x, y, sz, sz);
    const bv = clampByte(70 + hash2(i, 15) * 145);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, sz, sz);
  }

  return {
    islandDetailTex: finalizeTex(diff, { repeatX: 28, repeatY: 28, isColor: true }),
    islandBumpTex: finalizeTex(bump, { repeatX: 28, repeatY: 28, isColor: false }),
  };
}

function buildOceanPair() {
  const size = 512;
  const diff = makeCanvas(size, size);
  const dCtx = diff.getContext('2d');
  const bump = makeCanvas(size, size);
  const bCtx = bump.getContext('2d');

  dCtx.fillStyle = '#154a78';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#7a7a7a';
  bCtx.fillRect(0, 0, size, size);

  // Seamless periodic swell ridges & soft troughs for glint reflections
  for (let i = 0; i < 540; i++) {
    const x = hash2(i, 31) * size;
    const y = hash2(i, 32) * size;
    const w = 22 + hash2(i, 33) * 70;
    const h = 3 + hash2(i, 34) * 8;
    const bright = hash2(i, 35) > 0.48;
    dCtx.fillStyle = bright ? 'rgba(98, 174, 228, 0.10)' : 'rgba(6, 28, 50, 0.14)';
    bCtx.fillStyle = bright ? 'rgba(215, 215, 215, 0.28)' : 'rgba(42, 42, 42, 0.28)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + w < 0 || x + ox > size || y + oy + h < 0 || y + oy > size) continue;
        dCtx.fillRect(x + ox, y + oy, w, h);
        bCtx.fillRect(x + ox, y + oy, w, h);
      }
    }
  }

  return {
    oceanTex: finalizeTex(diff, { repeatX: 60, repeatY: 60, isColor: true }),
    oceanBumpTex: finalizeTex(bump, { repeatX: 60, repeatY: 60, isColor: false }),
  };
}

function buildRunwayPair() {
  const w = 256;
  const h = 1024;
  const diff = makeCanvas(w, h);
  const dCtx = diff.getContext('2d');
  const bump = makeCanvas(w, h);
  const bCtx = bump.getContext('2d');

  // Weathered aggregate asphalt base
  dCtx.fillStyle = '#43474c';
  dCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#7e7e7e';
  bCtx.fillRect(0, 0, w, h);

  // Subtle aggregate grain
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(hash2(i, 51) * w);
    const y = Math.floor(hash2(i, 52) * h);
    const lum = 54 + Math.floor(hash2(i, 53) * 44);
    dCtx.fillStyle = `rgba(${lum},${lum + 2},${lum + 5},0.35)`;
    dCtx.fillRect(x, y, 2, 2);
    const bl = 75 + Math.floor(hash2(i, 54) * 115);
    bCtx.fillStyle = `rgb(${bl},${bl},${bl})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // Faint longitudinal rolling cracks / wear strips
  for (const frac of [0.22, 0.50, 0.78]) {
    const grad = dCtx.createLinearGradient(w * frac - 18, 0, w * frac + 18, 0);
    grad.addColorStop(0, 'rgba(28,30,34,0)');
    grad.addColorStop(0.5, 'rgba(28,30,34,0.22)');
    grad.addColorStop(1, 'rgba(28,30,34,0)');
    dCtx.fillStyle = grad;
    dCtx.fillRect(w * frac - 18, 0, 36, h);
  }

  // Subtle rubber tire touchdown skid marks near both thresholds
  for (const endY of [h * 0.14, h * 0.86]) {
    for (let s = 0; s < 26; s++) {
      const sx = w * 0.5 + (hash2(s, endY) - 0.5) * (w * 0.42);
      const sy = endY + (hash2(s + 40, endY) - 0.5) * 90;
      const sh = 18 + hash2(s + 80, endY) * 44;
      dCtx.fillStyle = `rgba(18,19,21,${0.16 + hash2(s + 120, endY) * 0.18})`;
      dCtx.fillRect(sx, sy - sh * 0.5, 2.5, sh);
    }
  }

  // Baked crisp white edge lines
  dCtx.fillStyle = 'rgba(241, 243, 245, 0.90)';
  dCtx.fillRect(9, 10, 7, h - 20);
  dCtx.fillRect(w - 16, 10, 7, h - 20);

  // Baked threshold piano-key stripes (6 bars at both ends)
  const keyPositions = [32, 62, 92, 148, 178, 208];
  for (const kx of keyPositions) {
    dCtx.fillRect(kx, 20, 16, 44);
    dCtx.fillRect(kx, h - 64, 16, 44);
  }

  // Baked dashed white centerline
  const dashCount = 18;
  const span = h - 170;
  for (let i = 0; i < dashCount; i++) {
    const dy = 88 + (i / dashCount) * span;
    dCtx.fillRect(w * 0.5 - 6, dy, 12, 26);
  }

  return {
    runwayTex: finalizeTex(diff, { repeatX: 1, repeatY: 1, isColor: true, wrap: THREE.ClampToEdgeWrapping }),
    runwayBumpTex: finalizeTex(bump, { repeatX: 1, repeatY: 1, isColor: false, wrap: THREE.ClampToEdgeWrapping }),
  };
}

function buildApronTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#5f6368';
  ctx.fillRect(0, 0, size, size);

  const cells = 4;
  const step = size / cells;
  for (let r = 0; r < cells; r++) {
    for (let col = 0; col < cells; col++) {
      const shade = 104 + Math.floor((hash2(col + 3, r + 9) - 0.5) * 20);
      ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
      ctx.fillRect(col * step + 2, r * step + 2, step - 4, step - 4);
    }
  }
  for (let i = 0; i < 6; i++) {
    const x = hash2(i, 61) * size;
    const y = hash2(i, 62) * size;
    ctx.fillStyle = 'rgba(34,34,30,0.12)';
    ctx.beginPath();
    ctx.arc(x, y, 8 + hash2(i, 63) * 16, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTex(c, { repeatX: 4, repeatY: 14, isColor: true });
}

function buildCorrugatedHangarPair() {
  const size = 256;
  const diff = makeCanvas(size, size);
  const dCtx = diff.getContext('2d');
  const bump = makeCanvas(size, size);
  const bCtx = bump.getContext('2d');

  for (let x = 0; x < size; x++) {
    const wave = Math.sin((x / size) * Math.PI * 2 * 24);
    const dv = clampByte(126 + wave * 20);
    const bv = clampByte(128 + wave * 95);
    dCtx.fillStyle = `rgb(${dv},${clampByte(dv + 5)},${clampByte(dv + 10)})`;
    dCtx.fillRect(x, 0, 1, size);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, 0, 1, size);
  }
  // Subtle sheet seam & lower weathering
  dCtx.fillStyle = 'rgba(42,38,32,0.18)';
  dCtx.fillRect(0, size * 0.5 - 1, size, 2);
  const g = dCtx.createLinearGradient(0, size * 0.72, 0, size);
  g.addColorStop(0, 'rgba(65,52,38,0)');
  g.addColorStop(1, 'rgba(65,52,38,0.28)');
  dCtx.fillStyle = g;
  dCtx.fillRect(0, size * 0.72, size, size * 0.28);

  return {
    hangarTex: finalizeTex(diff, { repeatX: 3, repeatY: 2, isColor: true }),
    hangarBumpTex: finalizeTex(bump, { repeatX: 3, repeatY: 2, isColor: false }),
  };
}

function buildConcretePair() {
  const size = 256;
  const diff = makeCanvas(size, size);
  const dCtx = diff.getContext('2d');
  const bump = makeCanvas(size, size);
  const bCtx = bump.getContext('2d');

  dCtx.fillStyle = '#c9c2b3';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 64) {
    dCtx.fillStyle = 'rgba(70,64,54,0.22)';
    dCtx.fillRect(0, y, size, 2);
    bCtx.fillStyle = '#404040';
    bCtx.fillRect(0, y, size, 2);
  }
  for (let i = 0; i < 650; i++) {
    const x = Math.floor(hash2(i, 81) * size);
    const y = Math.floor(hash2(i, 82) * size);
    const dark = hash2(i, 83) < 0.5;
    dCtx.fillStyle = dark ? 'rgba(64,58,48,0.12)' : 'rgba(255,250,238,0.12)';
    dCtx.fillRect(x, y, 2, 2);
    bCtx.fillStyle = dark ? 'rgba(90,90,90,0.35)' : 'rgba(170,170,170,0.35)';
    bCtx.fillRect(x, y, 2, 2);
  }
  // Subtle damp base
  const damp = dCtx.createLinearGradient(0, size * 0.72, 0, size);
  damp.addColorStop(0, 'rgba(48,44,36,0)');
  damp.addColorStop(1, 'rgba(48,44,36,0.24)');
  dCtx.fillStyle = damp;
  dCtx.fillRect(0, size * 0.72, size, size * 0.28);

  return {
    concreteTex: finalizeTex(diff, { repeatX: 2, repeatY: 2, isColor: true }),
    concreteBumpTex: finalizeTex(bump, { repeatX: 2, repeatY: 2, isColor: false }),
  };
}

function buildWoodPair() {
  const size = 256;
  const diff = makeCanvas(size, size);
  const dCtx = diff.getContext('2d');
  const bump = makeCanvas(size, size);
  const bCtx = bump.getContext('2d');

  dCtx.fillStyle = '#7e5d3b';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#7c7c7c';
  bCtx.fillRect(0, 0, size, size);

  const planks = 8;
  const pw = size / planks;
  for (let p = 0; p < planks; p++) {
    const shade = (hash2(p, 91) - 0.5) * 26;
    dCtx.fillStyle = `rgb(${clampByte(132 + shade)},${clampByte(98 + shade * 0.8)},${clampByte(64 + shade * 0.6)})`;
    dCtx.fillRect(p * pw + 1.5, 0, pw - 3, size);
    dCtx.fillStyle = 'rgba(38,26,16,0.45)';
    dCtx.fillRect(p * pw, 0, 2, size);
    bCtx.fillStyle = '#282828';
    bCtx.fillRect(p * pw, 0, 2, size);
  }
  return {
    woodTex: finalizeTex(diff, { repeatX: 6, repeatY: 1, isColor: true }),
    woodBumpTex: finalizeTex(bump, { repeatX: 6, repeatY: 1, isColor: false }),
  };
}

function buildShadowTexture() {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.49);
  g.addColorStop(0.0, 'rgba(10,14,12,0.44)');
  g.addColorStop(0.55, 'rgba(10,14,12,0.24)');
  g.addColorStop(1.0, 'rgba(10,14,12,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return finalizeTex(c, { repeatX: 1, repeatY: 1, isColor: true, wrap: THREE.ClampToEdgeWrapping });
}

export function createWingEnvironmentTextures() {
  return {
    ...buildIslandDetailPair(),
    ...buildOceanPair(),
    ...buildRunwayPair(),
    apronTex: buildApronTexture(),
    ...buildCorrugatedHangarPair(),
    ...buildConcretePair(),
    ...buildWoodPair(),
    shadowTex: buildShadowTexture(),
  };
}
