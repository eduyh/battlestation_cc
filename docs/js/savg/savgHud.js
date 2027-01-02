// 2D Tactical HUD for BATTLE STATION : SAVG (Outdoor Plywood CQB Airsoft)
import { SAVG_COVERS, SAVG_FLAGS, SAVG_HALF_X, SAVG_HALF_Z, hasSavgLineOfSight } from '../../games/savg/savgField.js';
import { SAVG_WEAPONS, getSavgEyeHeight } from '../../games/savg/SavgWorld.js';

function fmtClock(sec) {
  const s = Math.max(0, Math.ceil(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class SavgHud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1;
    this.height = 1;
    this.resize();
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
    focusPlayer,
    viewMode = 'fps',
    aiWatch = false,
    autoAimLocked = false,
    hitConfirmTimer = 0,
    hitFeed = [],
    toasts = [],
  }) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);
    if (!snap) return;

    const compact = w < 820 || h < 500;
    const human = snap.players.find((p) => p.isHuman) || focusPlayer;
    const p = focusPlayer || human;

    // 1. Top-center scoreboard (Rounds, Alive counts, Timer, Flag bars)
    this._drawTopBar(ctx, w, snap, compact);

    // 2. Top-right mini CQB field radar + Hit-Call log below it
    const radarEndY = this._drawRadar(ctx, w, snap, p, compact);
    this._drawHitFeed(ctx, w, hitFeed, radarEndY + 10, compact);

    // 3. Crosshair / Red-dot / VSR-10 scope overlay (when alive in FPS/TPS)
    if (p && p.state === 'alive' && !aiWatch) {
      this._drawCrosshair(ctx, w, h, p, viewMode, autoAimLocked, hitConfirmTimer);
    }

    // 4. Bottom weapon & ammo HUD
    if (p) {
      this._drawWeaponBar(ctx, w, h, p, compact, aiWatch);
    }

    // 5. Hit-call banner when player is hit & walking off to safety
    if (!aiWatch && human && human.state !== 'alive') {
      ctx.save();
      const txt = human.state === 'hit_exit'
        ? 'ヒット！両手を挙げてセーフティへ退場中…（Tabで味方観戦）'
        : 'セーフティ退場済み — 次ラウンド待機中（Tabで味方観戦 / 倍速観戦可）';
      ctx.font = `900 ${compact ? 11.5 : 14}px sans-serif`;
      const tw = ctx.measureText(txt).width + 26;
      const by = compact ? 64 : 74;
      ctx.fillStyle = 'rgba(180, 32, 24, 0.88)';
      ctx.fillRect((w - tw) * 0.5, by, tw, 30);
      ctx.strokeStyle = '#ffdf78';
      ctx.lineWidth = 1.6;
      ctx.strokeRect((w - tw) * 0.5, by, tw, 30);
      ctx.fillStyle = '#fff8ee';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, w * 0.5, by + 15);
      ctx.restore();
    }

    // 6. Toasts
    if (toasts.length > 0) {
      ctx.save();
      ctx.font = '800 12px sans-serif';
      ctx.textAlign = 'center';
      let ty = h - (compact ? 118 : 132);
      for (const item of toasts.slice(0, 2)) {
        ctx.globalAlpha = Math.min(1, item.timer / 0.5);
        const tw = ctx.measureText(item.text).width + 18;
        ctx.fillStyle = 'rgba(10, 14, 18, 0.80)';
        ctx.fillRect((w - tw) * 0.5, ty - 11, tw, 22);
        ctx.fillStyle = item.color || '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.text, w * 0.5, ty);
        ty -= 26;
      }
      ctx.restore();
    }
  }

  _drawTopBar(ctx, w, snap, compact) {
    const bw = compact ? 290 : 410;
    const bh = compact ? 42 : 48;
    const x = Math.floor((w - bw) * 0.5);
    const y = 8;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 14, 18, 0.84)';
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.35)';
    ctx.strokeRect(x, y, bw, bh);

    ctx.textBaseline = 'middle';
    ctx.font = `900 ${compact ? 11 : 13.5}px monospace`;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ff5c5c';
    ctx.fillText(`RED ${snap.aliveCounts.red}  [${snap.roundWins.red}/${snap.roundsToWin}]`, x + 10, y + 15);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe59c';
    ctx.fillText(`R${snap.roundNumber} ${fmtClock(snap.roundTimer)}`, x + bw * 0.5, y + 15);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe047';
    ctx.fillText(`[${snap.roundWins.yellow}/${snap.roundsToWin}]  ${snap.aliveCounts.yellow} YEL`, x + bw - 10, y + 15);

    // Flag capture progress bar
    const barW = bw - 20;
    const bx = x + 10;
    const by = y + bh - 12;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(bx, by, barW, 5);
    const rFrac = Math.min(1, (snap.flagCapture?.red || 0) / Math.max(0.1, snap.flagHoldSec));
    const yFrac = Math.min(1, (snap.flagCapture?.yellow || 0) / Math.max(0.1, snap.flagHoldSec));
    if (rFrac > 0) {
      ctx.fillStyle = '#ff4c4c';
      ctx.fillRect(bx, by, barW * 0.5 * rFrac, 5);
    }
    if (yFrac > 0) {
      ctx.fillStyle = '#ffe047';
      ctx.fillRect(bx + barW - barW * 0.5 * yFrac, by, barW * 0.5 * yFrac, 5);
    }
    ctx.restore();
  }

  _drawRadar(ctx, w, snap, focusP, compact) {
    const rw = compact ? 92 : 122;
    const rh = Math.round(rw * (SAVG_HALF_Z / SAVG_HALF_X));
    const x0 = w - rw - 10;
    const y0 = 10;
    const toPx = (wx, wz) => ({
      x: x0 + ((wx + SAVG_HALF_X) / (SAVG_HALF_X * 2)) * rw,
      y: y0 + ((wz + SAVG_HALF_Z) / (SAVG_HALF_Z * 2)) * rh,
    });

    ctx.save();
    ctx.fillStyle = 'rgba(18, 22, 18, 0.84)';
    ctx.fillRect(x0, y0, rw, rh);

    // Plywood covers
    for (const c of SAVG_COVERS) {
      const p1 = toPx(c.x - c.w * 0.5, c.z - c.d * 0.5);
      const cw = Math.max(1.5, (c.w / (SAVG_HALF_X * 2)) * rw);
      const ch = Math.max(1.5, (c.d / (SAVG_HALF_Z * 2)) * rh);
      ctx.fillStyle = c.kind === 'drum' ? '#4a7a8c' : (c.kind === 'tire' ? '#3a3a38' : '#b89468');
      ctx.fillRect(p1.x, p1.y, cw, ch);
    }

    // Flags
    for (const team of ['red', 'yellow']) {
      const fp = toPx(SAVG_FLAGS[team].x, SAVG_FLAGS[team].z);
      ctx.fillStyle = team === 'red' ? '#ff3333' : '#ffdf24';
      ctx.beginPath();
      ctx.arc(fp.x, fp.y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Players (teammates always visible; enemies shown only when in LOS of focus player)
    const eyeY = focusP ? getSavgEyeHeight(focusP) : 1.5;
    for (const pl of snap.players) {
      if (pl.state === 'out') continue;
      const isEnemy = focusP && pl.team !== focusP.team;
      if (isEnemy && focusP.state === 'alive') {
        const ey = pl.crouchBlend > 0.5 ? 0.85 : 1.25;
        if (!hasSavgLineOfSight(focusP.x, eyeY, focusP.z, pl.x, ey, pl.z)) continue;
      }
      const p = toPx(pl.x, pl.z);
      ctx.fillStyle = pl.state !== 'alive'
        ? '#ff7a22'
        : (pl.team === 'red' ? '#ff5555' : '#ffe047');
      ctx.beginPath();
      ctx.arc(p.x, p.y, pl.id === focusP?.id ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
      if (pl.id === focusP?.id) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - Math.sin(pl.yaw) * 8, p.y - Math.cos(pl.yaw) * 8);
        ctx.stroke();
      }
    }

    ctx.strokeStyle = 'rgba(255, 224, 130, 0.48)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x0, y0, rw, rh);
    ctx.restore();
    return y0 + rh;
  }

  _drawHitFeed(ctx, w, feed, yStart, compact) {
    if (!feed || !feed.length) return;
    let y = yStart;
    ctx.save();
    ctx.font = `700 ${compact ? 9.5 : 10.5}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    for (const item of feed.slice(0, compact ? 4 : 6)) {
      const a = Math.max(0, Math.min(1, item.timer / 1.4));
      let cx = w - 12;
      const seg = (txt, col) => {
        ctx.fillStyle = `rgba(0,0,0,${0.65 * a})`;
        ctx.fillText(txt, cx + 1, y + 1);
        ctx.fillStyle = col;
        ctx.fillText(txt, cx, y);
        cx -= ctx.measureText(txt).width;
      };
      seg(' HIT!', `rgba(255, 190, 80, ${a})`);
      seg(item.victimName, item.victimTeam === 'red' ? `rgba(255,110,110,${a})` : `rgba(255,230,90,${a})`);
      seg(` [${item.weaponName}] → `, `rgba(240,245,250,${a})`);
      seg(item.killerName, item.killerTeam === 'red' ? `rgba(255,110,110,${a})` : `rgba(255,230,90,${a})`);
      y += compact ? 14 : 16;
    }
    ctx.restore();
  }

  _drawCrosshair(ctx, w, h, p, viewMode, autoAimLocked, hitConfirmTimer) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const isScope = p.weaponId === 'vsr10' && p.adsBlend > 0.6 && viewMode === 'fps';

    ctx.save();
    if (isScope) {
      const r = Math.min(w, h) * 0.36;
      ctx.fillStyle = 'rgba(0,0,0,0.88)';
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(20, 20, 20, 0.95)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
      ctx.stroke();
      ctx.fillStyle = '#ff3838';
      ctx.beginPath(); ctx.arc(cx, cy, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }

    const gap = p.adsBlend > 0.5 ? 4 : (p.sprinting ? 14 : 8);
    ctx.strokeStyle = autoAimLocked ? '#7dffb2' : 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - gap - 7, cy); ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + 7, cy);
    ctx.moveTo(cx, cy - gap - 7); ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + 7);
    ctx.stroke();

    // Crisp red-dot center
    ctx.fillStyle = autoAimLocked ? '#7dffb2' : '#ff3a3a';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Hit confirmation X marker
    if (hitConfirmTimer > 0) {
      ctx.strokeStyle = `rgba(255, 224, 102, ${Math.min(1, hitConfirmTimer * 3.5)})`;
      ctx.lineWidth = 2.6;
      const d = 10;
      ctx.beginPath();
      ctx.moveTo(cx - d, cy - d); ctx.lineTo(cx - 4, cy - 4);
      ctx.moveTo(cx + d, cy - d); ctx.lineTo(cx + 4, cy - 4);
      ctx.moveTo(cx - d, cy + d); ctx.lineTo(cx - 4, cy + 4);
      ctx.moveTo(cx + d, cy + d); ctx.lineTo(cx + 4, cy + 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawWeaponBar(ctx, w, h, p, compact, aiWatch) {
    const spec = SAVG_WEAPONS[p.weaponId] || SAVG_WEAPONS.m4;
    const bw = compact ? 156 : 196;
    const bh = compact ? 48 : 56;
    const x = w - bw - 12;
    const y = h - bh - (compact ? 14 : 18);

    ctx.save();
    ctx.fillStyle = 'rgba(10, 14, 18, 0.80)';
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = p.team === 'red' ? 'rgba(255, 88, 88, 0.55)' : 'rgba(255, 224, 72, 0.55)';
    ctx.strokeRect(x, y, bw, bh);

    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = `800 ${compact ? 10 : 11.5}px sans-serif`;
    ctx.fillStyle = '#ffe59c';
    ctx.fillText(aiWatch ? `${p.name} — ${spec.name}` : spec.name, x + 9, y + 7);

    const stance = p.state !== 'alive'
      ? 'HIT'
      : (p.reloadTimer > 0 ? `リロード ${p.reloadTimer.toFixed(1)}s` : (p.crouch ? 'しゃがみ' : '立ち'));
    ctx.font = `700 ${compact ? 9 : 10}px sans-serif`;
    ctx.fillStyle = '#b9ccd8';
    ctx.fillText(stance, x + 9, y + bh - 18);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.font = `900 ${compact ? 18 : 22}px monospace`;
    ctx.fillStyle = p.ammo <= 3 ? '#ff7a6b' : '#ffffff';
    ctx.fillText(`${p.ammo}/${p.magSize}`, x + bw - 10, y + bh - 6);
    ctx.restore();
  }
}
