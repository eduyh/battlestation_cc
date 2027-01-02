// 2D Tactical HUD for BATTLE STATION : ARTY (2.0km Combined-Arms: Tanks + Artillery + 5-Man Spotters)
import {
  ARTY_FORMATION_SPECS,
  ARTY_MAP_HALF,
  isSpottedForArtillery,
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
    this._fieldMarkerRects = [];
    this.resize();
  }

  hitTestFieldMarker(px, py) {
    const pad = 6;
    for (let i = this._fieldMarkerRects.length - 1; i >= 0; i--) {
      const r = this._fieldMarkerRects[i];
      if (px >= r.x - pad && px <= r.x + r.w + pad && py >= r.y - pad && py <= r.y + r.h + pad) return r;
    }
    return null;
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

  draw({
    snap,
    rendered,
    controlRole = 'watch',
    viewMode = 'overview',
    zoomOn = false,
    fogPerspective = 'all',
    popups = [],
    toasts = [],
    killFeed = [],
    grade = 'mobile',
    showFieldMarkers = true,
    lastCorrection = null,
    lastPlayerImpact = null,
  }) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);
    this._fieldMarkerRects = [];
    if (!snap) return;

    // 1. Tank gunner scope / Artillery binocular mask
    if (zoomOn && (viewMode === 'tank' || viewMode === 'gunner')) {
      this._drawOpticMask(ctx, w, h, viewMode === 'tank');
    } else if (controlRole === 'tank' && viewMode === 'tank') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 240, 180, 0.85)';
      ctx.lineWidth = 1.6;
      const cx = w * 0.5; const cy = h * 0.48;
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy); ctx.lineTo(cx - 4, cy);
      ctx.moveTo(cx + 4, cy); ctx.lineTo(cx + 14, cy);
      ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy - 4);
      ctx.moveTo(cx, cy + 4); ctx.lineTo(cx, cy + 12);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Clickable 3D field markers for spotted targets (Artillery eyes!)
    if (showFieldMarkers && controlRole !== 'tank') {
      this._drawFieldMarkers(ctx, w, h, rendered?.projectedRequests || []);
    }

    // 3. Minimal impact grid tag for normal/hard or correction bubble for mobile/casual
    if (lastPlayerImpact && rendered?.lastImpactScreen?.inFront && controlRole === 'arty') {
      const ix = rendered.lastImpactScreen.x;
      const iy = rendered.lastImpactScreen.y;
      if (ix > 10 && ix < w - 10 && iy > 10 && iy < h - 130) {
        const text = (grade === 'mobile' || grade === 'casual') && lastCorrection
          ? `${lastCorrection.grid} ${lastCorrection.summaryText}`
          : `[着弾: ${lastPlayerImpact.grid}]`;
        ctx.save();
        ctx.font = 'bold 11px monospace';
        const tw = ctx.measureText(text).width + 12;
        ctx.fillStyle = 'rgba(12,18,24,0.86)';
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 1.2;
        ctx.fillRect(ix - tw * 0.5, iy - 22, tw, 20);
        ctx.strokeRect(ix - tw * 0.5, iy - 22, tw, 20);
        ctx.fillStyle = '#ffe89e';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, ix, iy - 12);
        ctx.restore();
      }
    }

    // 4. Compact squad/tank overhead labels
    for (const s of rendered?.projectedSquads || []) {
      if (!s.screen.inFront) continue;
      const sx = s.screen.x; const sy = s.screen.y;
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h - 100) continue;
      const tag = `${s.team === 'blue' ? '味方' : '敵'}班 ${s.aliveCount}/5 [${s.formation === 'dispersed' ? '散' : '密'}]`;
      ctx.save();
      ctx.font = 'bold 10px monospace';
      const tw = ctx.measureText(tag).width + 8;
      ctx.fillStyle = s.state === 'taking_cover' ? 'rgba(120,86,18,0.84)' : 'rgba(10,18,26,0.75)';
      ctx.fillRect(sx - tw * 0.5, sy - 14, tw, 15);
      ctx.fillStyle = s.team === 'blue' ? '#7dffb2' : '#ff9b88';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(tag, sx, sy - 6.5);
      ctx.restore();
    }

    // 5. Top-center scoreboard + cap zone pills + clock + wind
    this._drawTopBar(ctx, w, snap);

    // 6. Top-right mini radar + kill feed below it
    const rSize = w < 720 ? 116 : 154;
    this._radarRect = { x: w - rSize - 10, y: 10, size: rSize };
    this._drawMiniRadar(ctx, snap, fogPerspective);
    this._drawKillFeed(ctx, w - 10, 10 + rSize + 8, killFeed);

    // 7. World popups
    for (const p of popups) {
      // Optional lightweight toast-style display
      void p;
    }

    // 8. Toasts
    let ty = 64;
    ctx.save();
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    for (const t of toasts) {
      const tw = Math.min(w - 24, ctx.measureText(t.text).width + 18);
      ctx.fillStyle = 'rgba(10, 16, 24, 0.86)';
      ctx.fillRect(w * 0.5 - tw * 0.5, ty, tw, 24);
      ctx.strokeStyle = t.color || '#ffe082';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(w * 0.5 - tw * 0.5, ty, tw, 24);
      ctx.fillStyle = t.color || '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.text, w * 0.5, ty + 12);
      ty += 28;
    }
    ctx.restore();
  }

  _drawOpticMask(ctx, w, h, isTank) {
    const r = Math.min(w, h) * 0.44;
    const cx = w * 0.5; const cy = h * 0.5;
    ctx.save();
    ctx.fillStyle = 'rgba(4,8,10,0.92)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    ctx.strokeStyle = isTank ? 'rgba(255,224,130,0.85)' : 'rgba(150,240,200,0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r * 0.5); ctx.lineTo(cx, cy + r * 0.5);
    ctx.stroke();
    ctx.restore();
  }

  _drawFieldMarkers(ctx, w, h, projectedRequests) {
    ctx.save();
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const r of projectedRequests) {
      if (!r.screen.inFront) continue;
      const sx = Math.max(46, Math.min(w - 46, r.screen.x));
      const sy = Math.max(66, Math.min(h - 150, r.screen.y));
      const lbl = r.targetKind === 'tank' ? '戦車' : (r.targetKind === 'battery' ? '砲隊' : '歩兵');
      const text = `🎯 ${lbl} [${r.grid}]`;
      const bw = ctx.measureText(text).width + 14;
      const bh = 22;
      ctx.fillStyle = r.targetKind === 'tank' ? 'rgba(130,68,14,0.88)' : 'rgba(20,56,42,0.88)';
      ctx.strokeStyle = r.targetKind === 'tank' ? '#ffd166' : '#7dffb2';
      ctx.lineWidth = 1.4;
      ctx.fillRect(sx - bw * 0.5, sy - bh * 0.5, bw, bh);
      ctx.strokeRect(sx - bw * 0.5, sy - bh * 0.5, bw, bh);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, sx, sy);
      this._fieldMarkerRects.push({ x: sx - bw * 0.5, y: sy - bh * 0.5, w: bw, h: bh, col: r.col, row: r.row, grid: r.grid });
    }
    ctx.restore();
  }

  _drawTopBar(ctx, w, snap) {
    const cx = w * 0.5;
    ctx.save();
    const bw = Math.min(340, w - 260);
    if (bw > 150) {
      ctx.fillStyle = 'rgba(10,16,24,0.84)';
      ctx.strokeStyle = 'rgba(255,224,130,0.34)';
      ctx.lineWidth = 1;
      ctx.fillRect(cx - bw * 0.5, 10, bw, 42);
      ctx.strokeRect(cx - bw * 0.5, 10, bw, 42);

      ctx.font = '900 13px monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7ac0ff';
      ctx.fillText(`青 ${snap.teamScore.blue}`, cx - bw * 0.5 + 10, 24);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ff8a7a';
      ctx.fillText(`${snap.teamScore.red} 赤`, cx + bw * 0.5 - 10, 24);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe8a8';
      ctx.fillText(fmtClock(snap.remaining), cx, 24);

      // Cap zone badges A / B / C
      let ox = cx - 44;
      for (const cz of snap.capZones || []) {
        const col = cz.owner === 'blue' ? '#3a90f5' : (cz.owner === 'red' ? '#e55248' : 'rgba(255,255,255,0.22)');
        ctx.fillStyle = col;
        ctx.fillRect(ox, 33, 24, 15);
        ctx.fillStyle = '#fff';
        ctx.font = '900 10px monospace';
        ctx.fillText(cz.id, ox + 12, 41);
        ox += 32;
      }
      ctx.fillStyle = '#ffbc80';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`風: ${snap.wind?.label || ''}`, cx + bw * 0.30, 41);
    }
    ctx.restore();
  }

  _drawMiniRadar(ctx, snap, fogPerspective) {
    const r = this._radarRect;
    ctx.save();
    ctx.fillStyle = 'rgba(10,18,24,0.88)';
    ctx.strokeStyle = 'rgba(255,224,130,0.45)';
    ctx.lineWidth = 1.4;
    ctx.fillRect(r.x, r.y, r.size, r.size);
    ctx.strokeRect(r.x, r.y, r.size, r.size);
    const toR = (wx, wz) => ({
      x: r.x + ((wx + ARTY_MAP_HALF) / (ARTY_MAP_HALF * 2)) * r.size,
      y: r.y + ((wz + ARTY_MAP_HALF) / (ARTY_MAP_HALF * 2)) * r.size,
    });
    const mToR = (m) => (m / (ARTY_MAP_HALF * 2)) * r.size;

    for (const cz of snap.capZones || []) {
      const p = toR(cz.x, cz.z);
      ctx.fillStyle = cz.owner === 'blue' ? 'rgba(90,175,255,0.55)' : (cz.owner === 'red' ? 'rgba(255,100,90,0.55)' : 'rgba(220,220,220,0.35)');
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2); ctx.fill();
    }

    for (const sq of snap.squads || []) {
      if (sq.aliveCount <= 0) continue;
      if (fogPerspective !== 'all' && sq.team !== fogPerspective) continue;
      const p = toR(sq.x, sq.z);
      const spec = ARTY_FORMATION_SPECS[sq.formation] || ARTY_FORMATION_SPECS.compact;
      ctx.strokeStyle = sq.team === 'blue' ? 'rgba(125,255,178,0.45)' : 'rgba(255,140,120,0.35)';
      ctx.beginPath(); ctx.arc(p.x, p.y, mToR(spec.sight), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = sq.team === 'blue' ? '#7dffb2' : '#ff9b88';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
    }

    for (const t of snap.tanks || []) {
      if (!t.alive) continue;
      if (fogPerspective !== 'all' && t.team !== fogPerspective && !isSpottedForArtillery(snap, fogPerspective, t.pos.x, t.pos.z)) continue;
      const p = toR(t.pos.x, t.pos.z);
      ctx.fillStyle = t.team === 'blue' ? '#5eb0ff' : '#ff6b5c';
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }

    for (const b of snap.batteries || []) {
      if (!b.alive) continue;
      if (fogPerspective !== 'all' && b.team !== fogPerspective && b.revealTimer <= 0 && !isSpottedForArtillery(snap, fogPerspective, b.x, b.z)) continue;
      const p = toR(b.x, b.z);
      ctx.fillStyle = b.team === 'blue' ? '#2c8eff' : '#ff4d42';
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 3.5); ctx.lineTo(p.x + 3.5, p.y + 3); ctx.lineTo(p.x - 3.5, p.y + 3); ctx.closePath(); ctx.fill();
    }

    ctx.fillStyle = 'rgba(255,240,190,0.85)';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('MAP (M)', r.x + 4, r.y + r.size - 5);
    ctx.restore();
  }

  _drawKillFeed(ctx, rightX, startY, killFeed) {
    if (!killFeed || !killFeed.length) return;
    ctx.save();
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    let y = startY;
    for (const k of killFeed.slice(0, 6)) {
      const txt = `${k.killerName} [${k.weaponLabel}] ${k.victimName}`;
      const tw = ctx.measureText(txt).width + 10;
      ctx.fillStyle = 'rgba(10,16,24,0.72)';
      ctx.fillRect(rightX - tw, y, tw, 17);
      ctx.fillStyle = k.killerTeam === 'blue' ? '#8fd0ff' : '#ff9f92';
      ctx.fillText(txt, rightX - 5, y + 8.5);
      y += 19;
    }
    ctx.restore();
  }
}
