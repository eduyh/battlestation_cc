// Procedural canvas textures for BATTLE STATION : ARMY (Normandy / Arnhem European aesthetic)
import * as THREE from 'three';

function makeCanvasTex(size, drawFn, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function noiseDots(ctx, size, count, palette, minR = 1, maxR = 3) {
  let s = 19440917;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = palette[Math.floor(rnd() * palette.length)];
    const r = minR + rnd() * (maxR - minR);
    ctx.fillRect(rnd() * size, rnd() * size, r, r);
  }
}

export function createArmyTextures() {
  const grass = makeCanvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#53603c';
    ctx.fillRect(0, 0, s, s);
    // Broad Normandy meadow tonal variation patches
    noiseDots(ctx, s, 90, ['rgba(70,82,48,0.45)', 'rgba(98,108,66,0.38)', 'rgba(92,84,56,0.30)'], 18, 42);
    noiseDots(ctx, s, 2600, ['#485433', '#5c6b42', '#646e48', '#464f33', '#6b6548'], 2, 7);
    noiseDots(ctx, s, 900, ['#3d472c', '#74784d'], 1, 3);
  }, 18, 18);

  const cobble = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#4e4b45';
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const cols = 6;
    const rh = s / rows;
    const cw = s / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const tone = 112 + ((r * 31 + c * 17) & 31);
        ctx.fillStyle = `rgb(${tone}, ${tone - 3}, ${tone - 9})`;
        ctx.fillRect(c * cw + off + 1.5, r * rh + 1.5, cw - 3, rh - 3);
      }
    }
  }, 3, 1);

  const limestone = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#8b816f';
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      const off = ((y / 16) % 2) * 16;
      for (let x = -16; x < s + 16; x += 32) {
        const v = ((y * 7 + x * 13) & 15) - 7;
        ctx.fillStyle = `rgb(${172 + v}, ${161 + v}, ${141 + v})`;
        ctx.fillRect(x + off + 1, y + 1, 30, 14);
      }
    }
    // Rain weathering streaks near top
    ctx.fillStyle = 'rgba(65,60,48,0.16)';
    for (let x = 0; x < s; x += 18) ctx.fillRect(x, 0, 5, 22 + (x % 14));
    noiseDots(ctx, s, 950, ['#9b917d', '#b8ae99', '#7d7567'], 1, 3);
  }, 2, 1);

  const brick = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#75665a';
    ctx.fillRect(0, 0, s, s);
    const bh = 16;
    const bw = 32;
    for (let r = 0; r < s / bh; r++) {
      const off = (r % 2) * 16;
      for (let c = -1; c < s / bw + 1; c++) {
        const v = (r * 13 + c * 29) & 31;
        ctx.fillStyle = `rgb(${124 + v}, ${64 + (v >> 1)}, ${50 + (v >> 1)})`;
        ctx.fillRect(c * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      }
    }
    noiseDots(ctx, s, 500, ['rgba(30,20,16,0.22)', 'rgba(205,165,140,0.14)'], 1, 3);
  }, 2, 1);

  const concrete = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#85857e';
    ctx.fillRect(0, 0, s, s);
    noiseDots(ctx, s, 1400, ['#73746d', '#93938b', '#5e6058', '#a19f94'], 1, 5);
    ctx.fillStyle = 'rgba(42,44,39,0.25)';
    ctx.fillRect(0, 0, s, 4);
    ctx.fillRect(0, s * 0.5, s, 2);
  }, 1, 1);

  const sandbag = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#6b5f45';
    ctx.fillRect(0, 0, s, s);
    for (let r = 0; r < 6; r++) {
      const y = r * (s / 6);
      const off = (r % 2) * 18;
      for (let c = -1; c < 5; c++) {
        const x = c * 36 + off;
        ctx.fillStyle = r % 2 ? '#a59571' : '#9c8c68';
        ctx.beginPath();
        ctx.roundRect(x + 2, y + 2, 32, 17, 6);
        ctx.fill();
        ctx.strokeStyle = 'rgba(62,52,35,0.55)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    noiseDots(ctx, s, 300, ['rgba(50,42,28,0.16)', 'rgba(215,200,160,0.14)'], 1, 2);
  }, 1, 1);

  const crate = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#84653f';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#4e3921';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, s - 10, s - 10);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(8, 8); ctx.lineTo(s - 8, s - 8);
    ctx.moveTo(s - 8, 8); ctx.lineTo(8, s - 8);
    ctx.stroke();
    noiseDots(ctx, s, 450, ['#735735', '#96744a'], 1, 4);
  }, 1, 1);

  const hedge = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#2f4524';
    ctx.fillRect(0, 0, s, s);
    noiseDots(ctx, s, 1600, ['#25381c', '#3d582d', '#4c6738', '#223118', '#525f31'], 2, 8);
  }, 3, 1);

  const roofTile = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#5c4137';
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      ctx.fillStyle = (y / 16) % 2 ? '#68493d' : '#533930';
      ctx.fillRect(0, y, s, 14);
      ctx.fillStyle = 'rgba(25,16,12,0.35)';
      ctx.fillRect(0, y + 14, s, 2);
    }
  }, 2, 1);

  const water = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#2b4752';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = 'rgba(130,175,188,0.18)';
    for (let i = 0; i < 42; i++) {
      ctx.fillRect((i * 29) % s, (i * 19) % s, 22 + (i % 14), 2);
    }
  }, 2, 16);

  const windowTex = makeCanvasTex(64, (ctx, s) => {
    // Multi-pane European casement window with wooden mullions & soft sky reflection
    ctx.fillStyle = '#222b33';
    ctx.fillRect(0, 0, s, s);
    const grad = ctx.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, 'rgba(135,168,188,0.28)');
    grad.addColorStop(0.45, 'rgba(42,56,66,0.12)');
    grad.addColorStop(1, 'rgba(20,24,28,0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(4, 4, s - 8, s - 8);
    ctx.strokeStyle = '#6c5a46';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, s - 4, s - 4);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, 0); ctx.lineTo(s * 0.5, s);
    ctx.moveTo(0, s * 0.36); ctx.lineTo(s, s * 0.36);
    ctx.moveTo(0, s * 0.68); ctx.lineTo(s, s * 0.68);
    ctx.stroke();
  }, 1, 1);

  const woodPlank = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#5c462f';
    ctx.fillRect(0, 0, s, s);
    for (let r = 0; r < 8; r++) {
      const y = r * 16;
      const v = ((r * 19) & 15) - 7;
      ctx.fillStyle = `rgb(${110 + v}, ${84 + v}, ${56 + v})`;
      ctx.fillRect(0, y + 1, s, 14);
      ctx.fillStyle = 'rgba(30,20,12,0.45)';
      ctx.fillRect(0, y + 15, s, 1);
      ctx.fillRect(((r * 41) % s), y, 1.5, 16);
    }
    noiseDots(ctx, s, 420, ['rgba(45,30,18,0.22)', 'rgba(170,138,98,0.14)'], 1, 4);
  }, 2, 1);

  const beachTerrain = makeCanvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#efefef';
    ctx.fillRect(0, 0, s, s);
    noiseDots(ctx, s, 140, ['rgba(218,218,218,0.45)', 'rgba(250,250,250,0.50)'], 12, 34);
    noiseDots(ctx, s, 2600, ['#dadada', '#e5e5e5', '#f2f2f2', '#fafafa'], 2, 6);
    noiseDots(ctx, s, 900, ['#d0d0d0', '#ffffff'], 1, 3);
  }, 20, 20);

  return {
    grass,
    cobble,
    limestone,
    brick,
    concrete,
    sandbag,
    crate,
    hedge,
    roofTile,
    water,
    window: windowTex,
    woodPlank,
    beachTerrain,
  };
}
