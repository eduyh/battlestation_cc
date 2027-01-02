// Full PBR texture loader for BATTLE STATION : SAVG (Outdoor Plywood CQB Airsoft Field)
// Automatically generates RGB tangent-space normalMap + roughnessMap from each 512px albedo JPEG,
// plus procedural hexagonal perforated steel mesh mask and soft boot contact shadow.
import * as THREE from 'three';

const TEX_URLS = Object.freeze({
  plywood: './textures/savg/plywood.jpg',
  ground: './textures/savg/ground.jpg',
  drum: './textures/savg/drum.jpg',
  tire: './textures/savg/tire.jpg',
  camoRed: './textures/savg/camo_red.jpg',
  camoYellow: './textures/savg/camo_yellow.jpg',
  cordura: './textures/savg/cordura.jpg',
  gunmetal: './textures/savg/gunmetal.jpg',
});

function buildFallbackCanvas(hexA, hexB, grain = 18) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hexA;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = hexB;
  for (let i = 0; i < 72; i++) {
    const x = (i * 37) % 128;
    const y = (i * 53) % 128;
    ctx.globalAlpha = 0.14 + (i % 5) * 0.03;
    ctx.fillRect(x, y, grain, 6);
  }
  ctx.globalAlpha = 1;
  return c;
}

function buildPbrMapsFromImage(
  img,
  size = 256,
  repeatX = 1,
  repeatY = 1,
  normalStrength = 2.6,
  baseRoughness = 0.80,
  roughSpread = 0.20,
) {
  const src = document.createElement('canvas');
  src.width = size;
  src.height = size;
  const sctx = src.getContext('2d');
  sctx.drawImage(img, 0, 0, size, size);
  const srcData = sctx.getImageData(0, 0, size, size).data;

  const lumArr = new Float32Array(size * size);
  let meanLum = 0;
  for (let i = 0; i < size * size; i++) {
    const p = i * 4;
    const l = (srcData[p] * 0.299 + srcData[p + 1] * 0.587 + srcData[p + 2] * 0.114) / 255;
    lumArr[i] = l;
    meanLum += l;
  }
  meanLum /= (size * size);

  const nCanvas = document.createElement('canvas');
  nCanvas.width = size;
  nCanvas.height = size;
  const nctx = nCanvas.getContext('2d');
  const nImg = nctx.createImageData(size, size);
  const nd = nImg.data;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rctx = rCanvas.getContext('2d');
  const rImg = rctx.createImageData(size, size);
  const rd = rImg.data;

  const sample = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return lumArr[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Seamless 3x3 Sobel gradient for crisp tangent-space RGB normal map
      const tl = sample(x - 1, y - 1);
      const t  = sample(x,     y - 1);
      const tr = sample(x + 1, y - 1);
      const l  = sample(x - 1, y);
      const r  = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b  = sample(x,     y + 1);
      const br = sample(x + 1, y + 1);

      const gx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const gy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -gx * normalStrength;
      let ny = -gy * normalStrength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen; ny *= invLen; nz *= invLen;

      const idx = (y * size + x) * 4;
      nd[idx]     = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      nd[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      nd[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      nd[idx + 3] = 255;

      // Dark crevices -> rougher matte; raised ridges -> slightly smoother specular response
      const h = lumArr[y * size + x];
      const roughVal = Math.max(0.08, Math.min(1.0, baseRoughness - (h - meanLum) * roughSpread * 2.2));
      const rv = Math.round(roughVal * 255);
      rd[idx] = rv;
      rd[idx + 1] = rv;
      rd[idx + 2] = rv;
      rd[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);

  return { nCanvas, rCanvas };
}

function buildHexMeshMask() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  // Steel wire frame background
  ctx.fillStyle = '#3a3f3c';
  ctx.fillRect(0, 0, size, size);
  // Dark recessed perforated hex holes
  ctx.fillStyle = '#0e100f';
  const stepX = 12;
  const stepY = 10;
  for (let row = -1; row <= Math.ceil(size / stepY) + 1; row++) {
    const offX = (row & 1) ? stepX * 0.5 : 0;
    for (let col = -1; col <= Math.ceil(size / stepX) + 1; col++) {
      const cx = col * stepX + offX;
      const cy = row * stepY;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const px = cx + Math.cos(a) * 3.8;
        const py = cy + Math.sin(a) * 3.8;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.4, 1.1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const { nCanvas, rCanvas } = buildPbrMapsFromImage(c, 128, 2.4, 1.1, 3.2, 0.58, 0.25);
  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(2.4, 1.1);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2.4, 1.1);

  return { map, normalMap, roughnessMap, normalScale: new THREE.Vector2(1.0, 1.0) };
}

function buildContactShadowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(0.80, 'rgba(0, 0, 0, 0.08)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSavgTextures() {
  if (typeof document === 'undefined') return null;

  const loader = new THREE.TextureLoader();
  const makeSlot = (
    key,
    fallbackA,
    fallbackB,
    repeatX = 1,
    repeatY = 1,
    normalStrength = 2.4,
    normalScaleVal = 0.85,
    baseRoughness = 0.82,
    roughSpread = 0.18,
  ) => {
    const fb = buildFallbackCanvas(fallbackA, fallbackB);
    const map = new THREE.CanvasTexture(fb);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeatX, repeatY);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;

    const fbMaps = buildPbrMapsFromImage(fb, 128, repeatX, repeatY, normalStrength, baseRoughness, roughSpread);
    const normalMap = new THREE.CanvasTexture(fbMaps.nCanvas);
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.wrapT = THREE.RepeatWrapping;
    normalMap.repeat.set(repeatX, repeatY);
    normalMap.anisotropy = 8;

    const roughnessMap = new THREE.CanvasTexture(fbMaps.rCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(repeatX, repeatY);
    roughnessMap.anisotropy = 8;

    const slot = {
      map,
      normalMap,
      roughnessMap,
      normalScale: new THREE.Vector2(normalScaleVal, normalScaleVal),
      bump: normalMap, // legacy alias safety
      bumpScale: 0.04,
      loaded: false,
    };

    loader.load(
      TEX_URLS[key],
      (loadedTex) => {
        if (loadedTex.image) {
          map.image = loadedTex.image;
          map.needsUpdate = true;

          const pbr = buildPbrMapsFromImage(loadedTex.image, 256, repeatX, repeatY, normalStrength, baseRoughness, roughSpread);
          normalMap.image = pbr.nCanvas;
          normalMap.needsUpdate = true;
          roughnessMap.image = pbr.rCanvas;
          roughnessMap.needsUpdate = true;
          slot.loaded = true;
        }
        loadedTex.dispose();
      },
      undefined,
      () => {
        // Keep clean procedural fallback on error
      },
    );
    return slot;
  };

  return {
    plywood: makeSlot('plywood', '#b89468', '#8d6c45', 1, 1, 2.8, 0.9, 0.86, 0.14),
    ground: makeSlot('ground', '#7c7260', '#5e584a', 14, 18, 3.2, 1.0, 0.94, 0.10),
    drum: makeSlot('drum', '#3a5968', '#5c4132', 1, 1, 2.6, 0.9, 0.54, 0.30),
    tire: makeSlot('tire', '#2b2d2e', '#4f4638', 3, 1, 3.6, 1.1, 0.90, 0.14),
    camoRed: makeSlot('camoRed', '#8f8463', '#5c5a41', 1.4, 1.4, 2.0, 0.75, 0.88, 0.12),
    camoYellow: makeSlot('camoYellow', '#48543d', '#2e332c', 1.4, 1.4, 2.0, 0.75, 0.88, 0.12),
    cordura: makeSlot('cordura', '#9e9b93', '#7c7972', 2.0, 2.0, 2.5, 0.82, 0.86, 0.14),
    gunmetal: makeSlot('gunmetal', '#3a3e42', '#26292c', 1.8, 1.8, 1.8, 0.65, 0.44, 0.24),
    meshMask: buildHexMeshMask(),
    contactShadow: buildContactShadowTexture(),
  };
}
