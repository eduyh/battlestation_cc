// High-resolution procedural PBR canvas textures + bump maps for BATTLE STATION : ARMY
import * as THREE from 'three';

function makeRnd(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function noiseDots(ctx, size, count, palette, minR = 1, maxR = 3, seed = 19440917) {
  const rnd = makeRnd(seed);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = palette[Math.floor(rnd() * palette.length)];
    const r = minR + rnd() * (maxR - minR);
    ctx.fillRect(rnd() * size, rnd() * size, r, r);
  }
}

function makeBumpTex(srcCanvas, repeatX = 1, repeatY = 1) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const bc = document.createElement('canvas');
  bc.width = w;
  bc.height = h;
  const bctx = bc.getContext('2d');
  const sctx = srcCanvas.getContext('2d');
  const src = sctx.getImageData(0, 0, w, h);
  const dst = bctx.createImageData(w, h);
  const sd = src.data;
  const dd = dst.data;
  for (let i = 0; i < sd.length; i += 4) {
    // Perceived luminance -> grayscale height field for subtle tactile relief
    const lum = Math.min(255, Math.max(0, Math.round(sd[i] * 0.299 + sd[i + 1] * 0.587 + sd[i + 2] * 0.114)));
    dd[i] = lum;
    dd[i + 1] = lum;
    dd[i + 2] = lum;
    dd[i + 3] = 255;
  }
  bctx.putImageData(dst, 0, 0);
  const tex = new THREE.CanvasTexture(bc);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function makeCanvasTexPair(size, drawFn, repeatX = 1, repeatY = 1, withBump = true) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  drawFn(ctx, size);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = withBump ? makeBumpTex(c, repeatX, repeatY) : null;
  return { map, bump };
}

export function createArmyTextures() {
  // 1. Normandy meadow grass (512x512 with soil mottling, directional blades, clover tufts)
  const grassPair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440606);
    ctx.fillStyle = '#505e3a';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 160; i++) {
      const rx = 20 + rnd() * 58;
      const ry = 14 + rnd() * 44;
      const cx = rnd() * s;
      const cy = rnd() * s;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
      const tone = i % 3 === 0 ? 'rgba(62,74,40,0.42)' : (i % 3 === 1 ? 'rgba(98,110,64,0.34)' : 'rgba(94,82,54,0.28)');
      g.addColorStop(0, tone);
      g.addColorStop(1, 'rgba(80,94,58,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
    }
    noiseDots(ctx, s, 4800, ['#43502f', '#5a6940', '#646f46', '#3c462b', '#6d6646'], 2, 6, 1001);
    const bladeCols = ['#3c472a', '#4f5e36', '#677447', '#757c4f', '#2f3920', '#7e764e'];
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4200; i++) {
      const x = rnd() * s;
      const y = rnd() * s;
      const dx = (rnd() - 0.5) * 7;
      const dy = -(4 + rnd() * 9);
      ctx.strokeStyle = bladeCols[Math.floor(rnd() * bladeCols.length)];
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx, y + dy);
      ctx.stroke();
    }
    noiseDots(ctx, s, 1100, ['#2a331d', '#84865b'], 1, 2.5, 1002);
  }, 18, 18);

  // 2. Belgian-block cobblestone road (512x512 beveled stones, mortar depth, damp sheen, moss specks)
  const cobblePair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440917);
    ctx.fillStyle = '#383632';
    ctx.fillRect(0, 0, s, s);
    const rows = 16;
    const cols = 12;
    const rh = s / rows;
    const cw = s / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off + 2.5;
        const y = r * rh + 2.5;
        const w = cw - 5;
        const h = rh - 5;
        const v = Math.floor(rnd() * 38) - 14;
        const baseR = 114 + v;
        const baseG = 110 + v;
        const baseB = 102 + v;
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, `rgb(${baseR + 18}, ${baseG + 17}, ${baseB + 15})`);
        grad.addColorStop(0.65, `rgb(${baseR}, ${baseG}, ${baseB})`);
        grad.addColorStop(1, `rgb(${baseR - 22}, ${baseG - 22}, ${baseB - 20})`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 4);
        ctx.fill();
        // Subtle mossy crevices occasionally
        if (rnd() > 0.84) {
          ctx.fillStyle = 'rgba(72,88,48,0.34)';
          ctx.fillRect(x, y + h - 2, w * (0.4 + rnd() * 0.5), 3.5);
        }
      }
    }
    noiseDots(ctx, s, 2600, ['rgba(26,24,20,0.22)', 'rgba(205,198,184,0.16)'], 1, 3, 2001);
  }, 3, 1);

  // 3. Normandy ashlar limestone (512x512 chiseled grain, recessed mortar, rain streaks, lichen)
  const limestonePair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440610);
    ctx.fillStyle = '#6d6556';
    ctx.fillRect(0, 0, s, s);
    const bh = 32;
    const bw = 64;
    for (let r = 0; r < s / bh; r++) {
      const off = (r % 2) * (bw * 0.5);
      for (let c = -1; c <= s / bw + 1; c++) {
        const x = c * bw + off + 2;
        const y = r * bh + 2;
        const w = bw - 4;
        const h = bh - 4;
        const v = Math.floor(rnd() * 26) - 13;
        const cr = 174 + v;
        const cg = 162 + v;
        const cb = 140 + v;
        ctx.fillStyle = `rgb(${cr}, ${cg}, ${cb})`;
        ctx.fillRect(x, y, w, h);
        // Top highlight bevel & lower mortar shadow
        ctx.fillStyle = 'rgba(240,232,212,0.26)';
        ctx.fillRect(x, y, w, 2);
        ctx.fillStyle = 'rgba(54,48,38,0.32)';
        ctx.fillRect(x, y + h - 2, w, 2);
        // Subtle lichen patch on some stones
        if (rnd() > 0.88) {
          ctx.fillStyle = 'rgba(116,120,76,0.22)';
          ctx.beginPath();
          ctx.ellipse(x + rnd() * w, y + rnd() * h, 8 + rnd() * 12, 4 + rnd() * 6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // Vertical rain weathering streaks from eaves
    for (let x = 0; x < s; x += 22) {
      const streakH = 55 + (x * 13) % 140;
      const wg = ctx.createLinearGradient(0, 0, 0, streakH);
      wg.addColorStop(0, 'rgba(52,48,38,0.28)');
      wg.addColorStop(1, 'rgba(52,48,38,0)');
      ctx.fillStyle = wg;
      ctx.fillRect(x, 0, 6 + (x % 9), streakH);
    }
    noiseDots(ctx, s, 4000, ['#8e8470', '#beb49d', '#736b5b', '#d4ccb8'], 1, 3.5, 3001);
  }, 2, 1);

  // 4. Weathered European brick masonry (512x512)
  const brickPair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440920);
    ctx.fillStyle = '#5e5348';
    ctx.fillRect(0, 0, s, s);
    const bh = 24;
    const bw = 64;
    for (let r = 0; r < s / bh; r++) {
      const off = (r % 2) * (bw * 0.5);
      for (let c = -1; c <= s / bw + 1; c++) {
        const x = c * bw + off + 2.2;
        const y = r * bh + 2.2;
        const w = bw - 4.4;
        const h = bh - 4.4;
        const v = Math.floor(rnd() * 38) - 16;
        const dark = rnd() > 0.86 ? -24 : 0;
        ctx.fillStyle = `rgb(${132 + v + dark}, ${66 + (v >> 1) + (dark >> 1)}, ${50 + (v >> 1) + (dark >> 1)})`;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = 'rgba(220,165,130,0.16)';
        ctx.fillRect(x, y, w, 2);
        ctx.fillStyle = 'rgba(30,18,14,0.34)';
        ctx.fillRect(x, y + h - 2, w, 2);
      }
    }
    noiseDots(ctx, s, 3200, ['rgba(28,18,14,0.24)', 'rgba(210,168,140,0.14)', 'rgba(65,58,50,0.18)'], 1, 3.5, 4001);
  }, 2, 1);

  // 5. Poured bunker concrete (512x512 board-formwork lines, tie-rod dimples, hairline cracks, water stains)
  const concretePair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440607);
    ctx.fillStyle = '#83837b';
    ctx.fillRect(0, 0, s, s);
    // Horizontal board-formwork bands
    for (let y = 0; y < s; y += 64) {
      const v = Math.floor(rnd() * 14) - 7;
      ctx.fillStyle = `rgb(${132 + v}, ${132 + v}, ${124 + v})`;
      ctx.fillRect(0, y, s, 62);
      ctx.fillStyle = 'rgba(36,38,34,0.34)';
      ctx.fillRect(0, y + 62, s, 2);
      ctx.fillStyle = 'rgba(210,208,196,0.16)';
      ctx.fillRect(0, y, s, 2);
    }
    // Tie-rod dimples
    for (let y = 32; y < s; y += 128) {
      for (let x = 48; x < s; x += 128) {
        ctx.fillStyle = 'rgba(32,34,30,0.58)';
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(190,188,176,0.22)';
        ctx.beginPath();
        ctx.arc(x - 1, y - 1, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Hairline cracks
    ctx.strokeStyle = 'rgba(34,36,32,0.42)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 6; i++) {
      let cx = rnd() * s;
      let cy = rnd() * s;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let k = 0; k < 6; k++) {
        cx += (rnd() - 0.5) * 38;
        cy += rnd() * 34;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    noiseDots(ctx, s, 5200, ['#6c6d66', '#97968d', '#585a52', '#a8a69a'], 1, 5, 5001);
  }, 1, 1);

  // 6. Burlap sandbags (512x512 stacked sacks, cross-weave cloth grain, sewn seams, fold creases)
  const sandbagPair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440608);
    ctx.fillStyle = '#4f4531';
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const cols = 4;
    const rh = s / rows;
    const cw = s / cols;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off;
        const v = Math.floor(rnd() * 16) - 8;
        const g = ctx.createLinearGradient(x, y, x, y + rh);
        g.addColorStop(0, `rgb(${178 + v}, ${160 + v}, ${120 + v})`);
        g.addColorStop(0.55, `rgb(${156 + v}, ${139 + v}, ${102 + v})`);
        g.addColorStop(1, `rgb(${112 + v}, ${98 + v}, ${70 + v})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(x + 4, y + 4, cw - 8, rh - 8, 16);
        ctx.fill();
        ctx.strokeStyle = 'rgba(42,34,22,0.62)';
        ctx.lineWidth = 3;
        ctx.stroke();
        // Sewn side crease
        ctx.strokeStyle = 'rgba(72,58,38,0.40)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x + 12, y + rh * 0.5);
        ctx.lineTo(x + 30, y + rh * 0.5 + (rnd() - 0.5) * 6);
        ctx.stroke();
      }
    }
    // Cross-weave burlap micro-grain
    ctx.strokeStyle = 'rgba(60,48,30,0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i < s; i += 6) {
      ctx.beginPath();
      ctx.moveTo(0, i); ctx.lineTo(s, i);
      ctx.moveTo(i, 0); ctx.lineTo(i, s);
      ctx.stroke();
    }
    noiseDots(ctx, s, 2200, ['rgba(48,38,24,0.18)', 'rgba(220,204,162,0.16)'], 1, 3, 6001);
  }, 1, 1);

  // 7. Military wood supply crate (512x512 slats, grain, diagonal brace, iron brackets, nails)
  const cratePair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440609);
    ctx.fillStyle = '#80613c';
    ctx.fillRect(0, 0, s, s);
    // Horizontal plank slats
    for (let y = 0; y < s; y += 64) {
      const v = Math.floor(rnd() * 16) - 8;
      ctx.fillStyle = `rgb(${132 + v}, ${98 + v}, ${62 + v})`;
      ctx.fillRect(0, y + 1, s, 62);
      ctx.fillStyle = 'rgba(38,24,12,0.52)';
      ctx.fillRect(0, y + 62, s, 2);
    }
    // Outer wooden frame + diagonal X-brace
    ctx.strokeStyle = '#5a4124';
    ctx.lineWidth = 42;
    ctx.strokeRect(21, 21, s - 42, s - 42);
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.moveTo(32, 32); ctx.lineTo(s - 32, s - 32);
    ctx.moveTo(s - 32, 32); ctx.lineTo(32, s - 32);
    ctx.stroke();
    // Corner iron brackets + nail heads
    ctx.fillStyle = '#333638';
    for (const [cx, cy] of [[0, 0], [s - 48, 0], [0, s - 48], [s - 48, s - 48]]) {
      ctx.fillRect(cx, cy, 48, 48);
    }
    ctx.fillStyle = '#1b1d1e';
    for (const [nx, ny] of [[18, 18], [s - 18, 18], [18, s - 18], [s - 18, s - 18], [s * 0.5, 22], [s * 0.5, s - 22]]) {
      ctx.beginPath();
      ctx.arc(nx, ny, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    noiseDots(ctx, s, 2200, ['#6a4f2e', '#99764a', 'rgba(36,24,12,0.18)'], 1, 5, 7001);
  }, 1, 1);

  // 8. Dense Normandy bocage hedge (512x512 layered leaf clusters & shadow pockets)
  const hedgePair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440615);
    ctx.fillStyle = '#24361b';
    ctx.fillRect(0, 0, s, s);
    const leafCols = ['#1c2c14', '#2e4620', '#3f5a2c', '#506b38', '#223318', '#5b6634', '#394f26'];
    for (let i = 0; i < 4800; i++) {
      ctx.fillStyle = leafCols[Math.floor(rnd() * leafCols.length)];
      const x = rnd() * s;
      const y = rnd() * s;
      const rx = 4 + rnd() * 11;
      const ry = 3 + rnd() * 8;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    noiseDots(ctx, s, 1800, ['rgba(14,22,10,0.42)', 'rgba(130,152,92,0.22)'], 2, 5, 8001);
  }, 3, 1);

  // 9. Scalloped terracotta roof tiles (512x512)
  const roofTilePair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440618);
    ctx.fillStyle = '#4e352d';
    ctx.fillRect(0, 0, s, s);
    const rows = 16;
    const cols = 16;
    const rh = s / rows;
    const cw = s / cols;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off;
        const v = Math.floor(rnd() * 20) - 10;
        const tg = ctx.createLinearGradient(x, y, x, y + rh);
        tg.addColorStop(0, `rgb(${112 + v}, ${76 + v}, ${62 + v})`);
        tg.addColorStop(0.75, `rgb(${88 + v}, ${60 + v}, ${48 + v})`);
        tg.addColorStop(1, `rgb(${56 + v}, ${36 + v}, ${28 + v})`);
        ctx.fillStyle = tg;
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 1, cw - 2, rh - 1, [2, 2, 8, 8]);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(20,12,8,0.40)';
      ctx.fillRect(0, y + rh - 3, s, 3);
    }
    // Subtle moss streaks
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = 'rgba(72,82,42,0.18)';
      ctx.fillRect(rnd() * s, rnd() * s, 8 + rnd() * 20, 12 + rnd() * 28);
    }
  }, 2, 1);

  // 10. Canal water ripples (256x256 for specular sky shimmer)
  const waterPair = makeCanvasTexPair(256, (ctx, s) => {
    const rnd = makeRnd(19440921);
    ctx.fillStyle = '#294652';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 240; i++) {
      const y = rnd() * s;
      const x = rnd() * s;
      const w = 18 + rnd() * 44;
      const h = 2 + rnd() * 3.5;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(155,198,214,0.22)' : 'rgba(18,34,42,0.28)';
      ctx.beginPath();
      ctx.ellipse(x, y, w * 0.5, h, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 2, 16);

  // 11. Multi-pane European casement window (128x128)
  const windowPair = makeCanvasTexPair(128, (ctx, s) => {
    ctx.fillStyle = '#1f2830';
    ctx.fillRect(0, 0, s, s);
    const grad = ctx.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, 'rgba(165,198,218,0.38)');
    grad.addColorStop(0.45, 'rgba(42,58,70,0.14)');
    grad.addColorStop(1, 'rgba(16,20,24,0.40)');
    ctx.fillStyle = grad;
    ctx.fillRect(8, 8, s - 16, s - 16);
    ctx.strokeStyle = '#6c5a46';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, s - 8, s - 8);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, 0); ctx.lineTo(s * 0.5, s);
    ctx.moveTo(0, s * 0.36); ctx.lineTo(s, s * 0.36);
    ctx.moveTo(0, s * 0.68); ctx.lineTo(s, s * 0.68);
    ctx.stroke();
  }, 1, 1, false);

  // 12. Weathered timber planks (512x512 knots, wood grain, plank seams, nail heads)
  const woodPlankPair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440622);
    ctx.fillStyle = '#58412b';
    ctx.fillRect(0, 0, s, s);
    for (let r = 0; r < 12; r++) {
      const rh = s / 12;
      const y = r * rh;
      const v = Math.floor(rnd() * 20) - 10;
      ctx.fillStyle = `rgb(${112 + v}, ${84 + v}, ${56 + v})`;
      ctx.fillRect(0, y + 1.5, s, rh - 3);
      // Grain lines
      ctx.strokeStyle = 'rgba(46,30,16,0.22)';
      ctx.lineWidth = 1.2;
      for (let g = 0; g < 6; g++) {
        const gy = y + 5 + (g / 6) * (rh - 10);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(s * 0.33, gy + (rnd() - 0.5) * 6, s * 0.66, gy + (rnd() - 0.5) * 6, s, gy);
        ctx.stroke();
      }
      // Occasional knot
      if (rnd() > 0.65) {
        const kx = 40 + rnd() * (s - 80);
        const ky = y + rh * 0.5;
        ctx.fillStyle = 'rgba(42,26,14,0.44)';
        ctx.beginPath();
        ctx.ellipse(kx, ky, 10, 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(26,16,10,0.52)';
      ctx.fillRect(0, y + rh - 2.5, s, 2.5);
      const seamX = (r * 137) % s;
      ctx.fillRect(seamX, y, 2.5, rh);
    }
    noiseDots(ctx, s, 1800, ['rgba(42,28,16,0.20)', 'rgba(176,142,100,0.14)'], 1, 4, 12001);
  }, 2, 1);

  // 13. Neutral pebble/ripple sand terrain for vertex-colored beach & sandbox maps (512x512)
  const beachTerrainPair = makeCanvasTexPair(512, (ctx, s) => {
    const rnd = makeRnd(19440624);
    ctx.fillStyle = '#efefef';
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      ctx.fillStyle = 'rgba(210,210,210,0.24)';
      ctx.fillRect(0, y, s, 6);
    }
    for (let i = 0; i < 200; i++) {
      const rx = 14 + rnd() * 44;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(214,214,214,0.34)' : 'rgba(252,252,252,0.40)';
      ctx.beginPath();
      ctx.ellipse(rnd() * s, rnd() * s, rx, rx * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    noiseDots(ctx, s, 5200, ['#d2d2d2', '#e2e2e2', '#f0f0f0', '#fafafa'], 1.5, 5, 13001);
  }, 20, 20);

  return {
    grass: grassPair.map,
    cobble: cobblePair.map,
    limestone: limestonePair.map,
    brick: brickPair.map,
    concrete: concretePair.map,
    sandbag: sandbagPair.map,
    crate: cratePair.map,
    hedge: hedgePair.map,
    roofTile: roofTilePair.map,
    water: waterPair.map,
    window: windowPair.map,
    woodPlank: woodPlankPair.map,
    beachTerrain: beachTerrainPair.map,
    bump: {
      grass: grassPair.bump,
      cobble: cobblePair.bump,
      limestone: limestonePair.bump,
      brick: brickPair.bump,
      concrete: concretePair.bump,
      sandbag: sandbagPair.bump,
      crate: cratePair.bump,
      hedge: hedgePair.bump,
      roofTile: roofTilePair.bump,
      water: waterPair.bump,
      woodPlank: woodPlankPair.bump,
      beachTerrain: beachTerrainPair.bump,
    },
  };
}
