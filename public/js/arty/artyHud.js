// 2D Tactical HUD for BATTLE STATION : ARTY (10km x 10km 3vs3 Combined-Arms Artillery Battle)
import {
  ARTY_AMMO_TYPES,
  ARTY_COL_LABELS,
  ARTY_GRID_COLS,
  ARTY_GRID_ROWS,
  ARTY_MAP_HALF,
  ARTY_MAX_GUN_RANGE,
  ARTY_UNIT_TYPES,
  isVisibleToTeam,
  worldToGrid,
} from '../../games/arty/ArtyWorld.js';

function fmtClock(sec) {
  const s = Math.max(0, Math.ceil(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export class ArtyHud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1;
    this.height = 1;
    this._radarRect = { x: 0, y: 0, size: 156 };
    this.resize();
  }

  hitTestRadar(px, py) {
    const r = this._radarRect;
    if (!r || px < r.x || px > r.x + r.size || py < r.y || py > r.y + r.size) return null;
    const u = (px - r.x) / r.size;
    const v = (py - r.y) / r.size;
    const x = -ARTY_MAP_HALF + u * (ARTY_MAP_HALF * 2);
    const z = -ARTY_MAP_HALF + v * (ARTY_MAP_HALF * 2);
    return { x, z, grid: worldToGrid(x, z).label };
  }

  resize(w = null, h = null) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    this.width = nw;
    this.height = nh;
    this.canvas.width = Math.floor(nw * dpr);
    this.canvas.height = Math.floor(nh * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _canSee(snap, fogPerspective, team, x, z) {
    if (fogPerspective === 'all') return true;
    if (team === fogPerspective) return true;
    return isVisibleToTeam(snap, fogPerspective, x, z);
  }

  draw({
    snap,
    rendered,
    viewMode = 'overview',
    zoomOn = false,
    guideOn = false,
    fogPerspective = 'all',
    aiWatch = true,
    simSpeed = 1,
    selectedUnitId = null,
    aimPin = null,
    popups = [],
    toasts = [],
    shellCamActive = false,
    notchStepDeg = 1.0,
  }) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);
    if (!snap) return;

    const compact = w < 860 || h < 520;
    const player = snap.batteries.find((b) => b.id === 'blue_1') || snap.batteries[0];

    // 1. Binocular mask
    if (zoomOn && viewMode === 'gunner') {
      this._drawBinocularMask(ctx, w, h, snap.wind, notchStepDeg);
    }

    // 2. Projected 3D labels for major ground units
    for (const u of rendered.projectedUnits || []) {
      if (!u.screen.inFront) continue;
      const sx = u.screen.x;
      const sy = u.screen.y;
      if (sx < -40 || sx > w + 40 || sy < -30 || sy > h - 105) continue;

      const isSel = u.id === selectedUnitId;
      const col = u.team === 'blue' ? '#7ac0ff' : '#ff8a7a';
      const spec = ARTY_UNIT_TYPES[u.kind] || ARTY_UNIT_TYPES.infantry;
      const showText = isSel || u.kind === 'hq' || u.kind === 'bunker' || viewMode !== 'overview';
      const hpFrac = Math.max(0, Math.min(1, u.hp / u.maxHp));

      ctx.save();
      if (isSel) {
        ctx.strokeStyle = '#ffe875';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy + 12, 13, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (showText) {
        const tag = u.kind === 'hq' ? `[${u.grid}] ${u.team === 'blue' ? '青' : '赤'}HQ` : spec.short;
        ctx.font = `800 ${compact ? 8.5 : 9.5}px sans-serif`;
        const tw = ctx.measureText(tag).width + 8;
        ctx.fillStyle = 'rgba(8, 16, 22, 0.72)';
        ctx.fillRect(sx - tw * 0.5, sy - 16, tw, 13);
        ctx.fillStyle = isSel ? '#fff4b8' : col;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, sx, sy - 9.5);
      }
      const bw = u.kind === 'hq' ? 28 : 18;
      ctx.fillStyle = 'rgba(0,0,0,0.68)';
      ctx.fillRect(sx - bw * 0.5, sy - 1, bw, 3);
      ctx.fillStyle = col;
      ctx.fillRect(sx - bw * 0.5, sy - 1, bw * hpFrac, 3);
      ctx.restore();
    }

    // 3. Projected 3D battery tags (B1..B3 / R1..R3)
    for (const bat of snap.batteries) {
      if (!this._canSee(snap, fogPerspective, bat.team, bat.x, bat.z)) continue;
      const sp = rendered.project(bat.x, bat.y + 92, bat.z);
      if (!sp.inFront || sp.x < -30 || sp.x > w + 30 || sp.y < -20 || sp.y > h - 105) continue;
      const baseLbl = bat.id.replace('blue_', '青#').replace('red_', '赤#');
      let lbl = baseLbl;
      let col = bat.team === 'blue' ? '#7dffb2' : '#ff7b6b';
      if (!bat.alive) {
        lbl = `${baseLbl}(HQ補充 ${Math.ceil(bat.respawnTimer)}s)`;
        col = '#b0b8c0';
      } else if (bat.revealTimer > 0) {
        lbl = `${baseLbl}[露見!]`;
        col = '#ff6b5c';
      } else if (bat.deployTimer > 0) {
        lbl = `${baseLbl}[展開中]`;
        col = '#8ad8ff';
      } else if (bat.stowed) {
        lbl = `${baseLbl}[牽引中]`;
        col = '#8ad8ff';
      }
      ctx.save();
      ctx.font = `800 ${compact ? 8.5 : 9.5}px monospace`;
      const tw = ctx.measureText(lbl).width + 8;
      ctx.fillStyle = 'rgba(8, 16, 22, 0.80)';
      ctx.fillRect(sp.x - tw * 0.5, sp.y - 12, tw, 14);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.strokeRect(sp.x - tw * 0.5, sp.y - 12, tw, 14);
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, sp.x, sp.y - 5);
      ctx.restore();
    }

    // 4. Optional practice guide landing label
    if (guideOn && rendered.previewImpact && rendered.previewImpactScreen?.inFront && viewMode !== 'shell') {
      const p = rendered.previewImpactScreen;
      const ammo = ARTY_AMMO_TYPES[player?.ammoId] || ARTY_AMMO_TYPES.he;
      ctx.save();
      const txt = `${rendered.previewImpact.grid} / ${rendered.previewImpact.time.toFixed(1)}s`;
      ctx.font = '800 10.5px monospace';
      const tw = ctx.measureText(txt).width + 10;
      ctx.fillStyle = 'rgba(10, 14, 18, 0.82)';
      ctx.fillRect(p.x - tw * 0.5, p.y - 22, tw, 16);
      ctx.fillStyle = ammo.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, p.x, p.y - 14);
      ctx.restore();
    }

    // 5. Floating popups
    for (const pop of popups) {
      const sp = rendered.project(pop.x, pop.y + (1 - pop.timer / pop.maxTimer) * 70, pop.z);
      if (!sp.inFront) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pop.timer / 0.5));
      ctx.font = '900 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillText(pop.text, sp.x + 1, sp.y + 1);
      ctx.fillStyle = pop.color || '#ffe875';
      ctx.fillText(pop.text, sp.x, sp.y);
      ctx.restore();
    }

    // 6. Top-center Scoreboard + Wind + Status Strip
    this._drawTopBar(ctx, w, snap, player, aiWatch, simSpeed, fogPerspective, compact);

    // 7. Top-right mini 10x10 Grid Radar (10km x 10km)
    this._drawGridRadar(ctx, w, snap, guideOn ? rendered.previewImpact : null, selectedUnitId, aimPin, fogPerspective, compact);

    // 8. Banners
    let warnY = compact ? 52 : 60;
    if (shellCamActive) {
      ctx.save();
      const txt = '砲弾追尾中 — 画面クリック / Space でスキップ';
      ctx.font = '800 12px sans-serif';
      const tw = ctx.measureText(txt).width + 22;
      ctx.fillStyle = 'rgba(18, 26, 36, 0.84)';
      ctx.fillRect((w - tw) * 0.5, warnY, tw, 24);
      ctx.strokeStyle = 'rgba(255, 224, 130, 0.72)';
      ctx.strokeRect((w - tw) * 0.5, warnY, tw, 24);
      ctx.fillStyle = '#fff0b3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, w * 0.5, warnY + 12);
      ctx.restore();
    }

    // 9. Toasts
    if (toasts.length > 0) {
      ctx.save();
      ctx.font = '700 11.5px sans-serif';
      ctx.textAlign = 'center';
      let ty = h - (compact ? 148 : 162);
      for (const item of toasts.slice(0, 2)) {
        ctx.globalAlpha = Math.min(1, item.timer / 0.7);
        const tw = ctx.measureText(item.text).width + 18;
        ctx.fillStyle = 'rgba(8, 16, 24, 0.82)';
        ctx.fillRect((w - tw) * 0.5, ty - 10, tw, 20);
        ctx.fillStyle = item.color || '#eaf6ff';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.text, w * 0.5, ty);
        ty -= 24;
      }
      ctx.restore();
    }
  }

  _drawBinocularMask(ctx, w, h, wind, notchStepDeg) {
    const cx = w * 0.5;
    const cy = h * 0.44;
    const r = Math.min(w, h) * 0.34;
    const off = r * 0.68;
    ctx.save();
    ctx.fillStyle = 'rgba(5, 10, 14, 0.86)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx - off, cy, r, 0, Math.PI * 2, true);
    ctx.arc(cx + off, cy, r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');

    ctx.strokeStyle = 'rgba(255, 224, 130, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - r * 1.15, cy);
    ctx.lineTo(cx + r * 1.15, cy);
    ctx.moveTo(cx, cy - r * 0.55);
    ctx.lineTo(cx, cy + r * 0.55);
    ctx.stroke();
    for (let i = -5; i <= 5; i++) {
      if (i === 0) continue;
      const tx = cx + i * (r * 0.19);
      ctx.beginPath();
      ctx.moveTo(tx, cy - (i % 2 === 0 ? 10 : 6));
      ctx.lineTo(tx, cy + (i % 2 === 0 ? 10 : 6));
      ctx.stroke();
    }
    ctx.fillStyle = '#ffe59c';
    ctx.font = '700 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`観測双眼鏡 (1目盛=${notchStepDeg.toFixed(1)}°) ｜ ${wind?.label || ''}`, cx, cy - r * 0.72);
    ctx.restore();
  }

  _drawTopBar(ctx, w, snap, player, aiWatch, simSpeed, fogPerspective, compact) {
    const bw = compact ? Math.min(w - 130, 350) : 540;
    const bh = compact ? 38 : 44;
    const x = Math.floor((w - bw) * 0.5);
    const y = compact ? 8 : 10;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 16, 24, 0.86)';
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.38)';
    ctx.strokeRect(x, y, bw, bh);

    const bAlive = snap.batteries.filter((b) => b.team === 'blue' && b.alive).length;
    const rAlive = snap.batteries.filter((b) => b.team === 'red' && b.alive).length;
    const bScore = snap.teamScore?.blue || 0;
    const rScore = snap.teamScore?.red || 0;
    const bHq = snap.hqAlive?.blue ?? 2;
    const rHq = snap.hqAlive?.red ?? 2;

    ctx.font = `800 ${compact ? 9.5 : 11.5}px monospace`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6ec0ff';
    ctx.fillText(`青 砲${bAlive}/3 司令${bHq} (${bScore})`, x + 10, y + 13);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff7b6b';
    ctx.fillText(`赤 砲${rAlive}/3 司令${rHq} (${rScore})`, x + bw * 0.56, y + 13);

    ctx.textAlign = 'right';
    ctx.fillStyle = snap.remaining < 45 ? '#ff8877' : '#f2f6fa';
    ctx.fillText(`${fmtClock(snap.remaining)}`, x + bw - 10, y + 13);

    // Row 2: Wind + Mode + Fog
    ctx.textAlign = 'left';
    ctx.font = `700 ${compact ? 9 : 10.5}px monospace`;
    ctx.fillStyle = '#ffbc80';
    ctx.fillText(`風: ${snap.wind?.label || '無風'}`, x + 10, y + bh - 11);

    const modeTag = aiWatch ? `AI観戦 ${simSpeed}x` : `操作中 ${simSpeed}x`;
    const fogTag = fogPerspective === 'all' ? '全開' : (fogPerspective === 'blue' ? '青霧' : '赤霧');
    ctx.textAlign = 'right';
    ctx.fillStyle = aiWatch ? '#ffe875' : '#7dffb2';
    ctx.fillText(`${modeTag} ｜ 視界:${fogTag} ｜ 青#1[${player?.grid || '--'}]`, x + bw - 10, y + bh - 11);
    ctx.restore();
  }

  _drawGridRadar(ctx, w, snap, previewImpact, selectedUnitId, aimPin, fogPerspective, compact) {
    const size = compact ? 124 : 172;
    const x0 = w - size - 10;
    const y0 = 10;
    this._radarRect = { x: x0, y: y0, size };
    const toMap = (wx, wz) => ({
      mx: x0 + ((wx + ARTY_MAP_HALF) / (ARTY_MAP_HALF * 2)) * size,
      my: y0 + ((wz + ARTY_MAP_HALF) / (ARTY_MAP_HALF * 2)) * size,
    });
    const toScale = (meters) => (meters / (ARTY_MAP_HALF * 2)) * size;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 18, 22, 0.88)';
    ctx.fillRect(x0, y0, size, size);

    // Fog overlay
    if (fogPerspective === 'blue' || fogPerspective === 'red') {
      const fogArr = fogPerspective === 'blue' ? snap.fogBlue : snap.fogRed;
      const cell = size / ARTY_GRID_COLS;
      if (fogArr) {
        for (let r = 0; r < ARTY_GRID_ROWS; r++) {
          for (let c = 0; c < ARTY_GRID_COLS; c++) {
            const v = fogArr[r * ARTY_GRID_COLS + c];
            if (v >= 0.99) continue;
            ctx.fillStyle = v >= 0.4 ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.72)';
            ctx.fillRect(x0 + c * cell, y0 + r * cell, cell, cell);
          }
        }
      }
    }

    ctx.strokeStyle = 'rgba(244, 240, 207, 0.16)';
    ctx.lineWidth = 0.8;
    for (let i = 1; i < ARTY_GRID_COLS; i++) {
      const lx = x0 + (i / ARTY_GRID_COLS) * size;
      ctx.beginPath(); ctx.moveTo(lx, y0); ctx.lineTo(lx, y0 + size); ctx.stroke();
    }
    for (let r = 1; r < ARTY_GRID_ROWS; r++) {
      const ly = y0 + (r / ARTY_GRID_ROWS) * size;
      ctx.beginPath(); ctx.moveTo(x0, ly); ctx.lineTo(x0 + size, ly); ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255,232,168,0.55)';
    ctx.font = '700 8px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(ARTY_COL_LABELS[0], x0 + size / 20, y0 + 2);
    ctx.fillText(ARTY_COL_LABELS[9], x0 + size * 19 / 20, y0 + 2);

    // 5km range ring around Blue #1
    const b1 = snap.batteries.find((b) => b.id === 'blue_1');
    if (b1) {
      const p = toMap(b1.x, b1.z);
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, y0, size, size); ctx.clip();
      ctx.strokeStyle = 'rgba(125, 255, 178, 0.48)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(p.mx, p.my, toScale(ARTY_MAX_GUN_RANGE), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Smoke clouds
    for (const sc of snap.smokeClouds || []) {
      const p = toMap(sc.x, sc.z);
      ctx.fillStyle = 'rgba(230, 240, 248, 0.45)';
      ctx.beginPath();
      ctx.arc(p.mx, p.my, Math.max(3, toScale(sc.radius)), 0, Math.PI * 2);
      ctx.fill();
    }

    // Units
    for (const u of snap.units || []) {
      if (!u.alive || !this._canSee(snap, fogPerspective, u.team, u.x, u.z)) continue;
      const p = toMap(u.x, u.z);
      ctx.fillStyle = u.team === 'blue' ? '#5eb0ff' : '#ff6b5c';
      if (u.kind === 'hq') ctx.fillRect(p.mx - 3, p.my - 3, 6, 6);
      else if (u.kind === 'bunker') ctx.fillRect(p.mx - 2.2, p.my - 2.2, 4.4, 4.4);
      else {
        ctx.beginPath();
        ctx.arc(p.mx, p.my, u.kind === 'tank' ? 2.4 : 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      if (u.id === selectedUnitId) {
        ctx.strokeStyle = '#ffe875';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(p.mx, p.my, 4.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (aimPin) {
      const p = toMap(aimPin.x, aimPin.z);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p.mx - 5, p.my); ctx.lineTo(p.mx + 5, p.my);
      ctx.moveTo(p.mx, p.my - 5); ctx.lineTo(p.mx, p.my + 5);
      ctx.stroke();
    }

    if (previewImpact && !previewImpact.outOfBounds) {
      const p = toMap(previewImpact.x, previewImpact.z);
      const ammo = ARTY_AMMO_TYPES[b1?.ammoId] || ARTY_AMMO_TYPES.he;
      ctx.strokeStyle = ammo.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(p.mx, p.my, Math.max(2.5, toScale(ammo.blastRadius)), 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const sh of snap.shells || []) {
      const p = toMap(sh.x, sh.z);
      ctx.fillStyle = sh.team === 'blue' ? '#fff6b0' : '#ff8c75';
      ctx.fillRect(p.mx - 1.2, p.my - 1.2, 2.4, 2.4);
    }

    // Support request pulsing dots on mini radar
    const pulse = (Math.sin((snap.elapsed || 0) * 5.2) + 1) * 0.5;
    for (const sr of snap.supportRequests || []) {
      if (fogPerspective !== 'all' && sr.team !== fogPerspective) continue;
      const p = toMap(sr.x, sr.z);
      ctx.strokeStyle = sr.team === 'blue' ? 'rgba(255, 208, 86, 0.92)' : 'rgba(255, 112, 86, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.mx, p.my, 4 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const bat of snap.batteries) {
      if (!this._canSee(snap, fogPerspective, bat.team, bat.x, bat.z)) continue;
      const p = toMap(bat.x, bat.z);
      if (bat.alive && bat.revealTimer > 0) {
        ctx.strokeStyle = 'rgba(255, 92, 72, 0.9)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p.mx, p.my, 6 + pulse * 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = !bat.alive ? '#777' : (bat.team === 'blue' ? '#7dffb2' : '#ff6b5c');
      ctx.beginPath();
      ctx.moveTo(p.mx, p.my - 3.6);
      ctx.lineTo(p.mx + 3.4, p.my + 2.8);
      ctx.lineTo(p.mx - 3.4, p.my + 2.8);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(255, 232, 168, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, y0, size, size);
    ctx.fillStyle = 'rgba(255, 232, 168, 0.80)';
    ctx.font = '700 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('タップで作戦地図 (M)', x0 + size * 0.5, y0 + size + 3);
    ctx.restore();
  }
}
