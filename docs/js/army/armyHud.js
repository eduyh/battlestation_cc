// 2D Canvas HUD for BATTLE STATION : ARMY (Allies vs Axis)
import { ARMY_CLASSES, ARMY_CLASS_ORDER, getArmyClassSpec, getArmyWeaponSpec } from '../../games/army/armyClasses.js';
import { ARMY_MAP_HALF, getArmyMap, isArmyCoverAlive } from '../../games/army/armyTerrain.js';

export class ArmyHud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1;
    this.height = 1;
    this._atmoCanvas = null;
    this._atmoW = 0;
    this._atmoH = 0;
    this._adsVeil = 0;
    this.resize();
  }

  _ensureAtmoCache(w, h) {
    if (this._atmoCanvas && this._atmoW === w && this._atmoH === h) return this._atmoCanvas;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const gctx = c.getContext('2d');
    // Subtle top horizon atmospheric haze glaze
    const hg = gctx.createLinearGradient(0, 0, 0, h * 0.45);
    hg.addColorStop(0.0, 'rgba(176, 188, 192, 0.14)');
    hg.addColorStop(1.0, 'rgba(176, 188, 192, 0.0)');
    gctx.fillStyle = hg;
    gctx.fillRect(0, 0, w, h * 0.45);
    // Soft Normandy film vignette
    const rOuter = Math.hypot(w, h) * 0.58;
    const vg = gctx.createRadialGradient(w * 0.5, h * 0.5, rOuter * 0.42, w * 0.5, h * 0.5, rOuter);
    vg.addColorStop(0.0, 'rgba(12, 16, 18, 0.0)');
    vg.addColorStop(1.0, 'rgba(12, 16, 18, 0.34)');
    gctx.fillStyle = vg;
    gctx.fillRect(0, 0, w, h);
    this._atmoCanvas = c;
    this._atmoW = w;
    this._atmoH = h;
    return c;
  }

  resize(w = null, h = null) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    const tw = Math.floor(nw * dpr);
    const th = Math.floor(nh * dpr);
    if (this.width === nw && this.height === nh && this.canvas.width === tw && this.canvas.height === th) return;
    this.width = nw;
    this.height = nh;
    this.canvas.width = tw;
    this.canvas.height = th;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw({
    snapshot,
    self,
    projectedFlags = [],
    projectedSoldiers = [],
    useScope = false,
    hitMarker = null,
    damageArcs = [],
    killFeed = [],
    isTouch = false,
    autoAimOn = false,
    autoAimState = null,
    showMarkers = true,
    spectateMode = false,
    spectateCam = 'tps',
    adsActive = false,
    binocularsActive = false,
    binoTarget = null,
    digNotice = null,
    sunGlare = null,
    atmoQuality = 'high',
    inSmokeDensity = 0,
    scopeKickY = 0,
  }) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);
    if (!snapshot || !self) return;

    const compact = w < 900 || h < 540;
    const wp = getArmyWeaponSpec(self.team, self.classId);
    const isOverview = spectateMode && spectateCam === 'overview';

    // 0. Cached cinema vignette & horizon haze (1 blit, near-zero mobile cost)
    if (!useScope) {
      ctx.drawImage(this._ensureAtmoCache(w, h), 0, 0, w, h);
    }

    // 0b. Subtle warm afternoon sun-haze halo (high quality only)
    if (atmoQuality === 'high' && sunGlare && sunGlare.strength > 0.05 && !useScope) {
      const r = Math.min(w, h) * 0.52;
      const sg = ctx.createRadialGradient(sunGlare.x, sunGlare.y, 4, sunGlare.x, sunGlare.y, r);
      const a = sunGlare.strength * 0.22;
      sg.addColorStop(0.0, `rgba(255, 240, 200, ${a})`);
      sg.addColorStop(0.35, `rgba(245, 218, 168, ${a * 0.45})`);
      sg.addColorStop(1.0, 'rgba(245, 218, 168, 0)');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, w, h);
    }

    // 0c. Smooth ADS peripheral DoF focus veil
    const adsGoal = (adsActive && !useScope && self.alive && !isOverview) ? 1 : 0;
    this._adsVeil += (adsGoal - this._adsVeil) * 0.18;
    if (this._adsVeil > 0.02 && !useScope) {
      const rOuter = Math.hypot(w, h) * 0.56;
      const ag = ctx.createRadialGradient(w * 0.5, h * 0.5, rOuter * 0.30, w * 0.5, h * 0.5, rOuter);
      ag.addColorStop(0.0, 'rgba(8, 12, 14, 0.0)');
      ag.addColorStop(1.0, `rgba(8, 12, 14, ${0.34 * this._adsVeil})`);
      ctx.fillStyle = ag;
      ctx.fillRect(0, 0, w, h);
    }

    // 0d. Lightweight single-fill in-smoke screen veil (zero particle overdraw on mobile)
    if (!isOverview && inSmokeDensity > 0.02) {
      ctx.fillStyle = `rgba(196, 204, 210, ${(0.80 * Math.min(1, inSmokeDensity)).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }

    // 1. Sniper scope or Officer binoculars overlay
    if (!isOverview && self.alive && binocularsActive) {
      this._drawBinoculars(ctx, w, h, binoTarget, self.mortarCooldown || 0);
    } else if (!isOverview && useScope && self.alive) {
      this._drawSniperScope(ctx, w, h, scopeKickY);
    }

    // 2. Low-HP vignette (player only)
    if (!spectateMode && self.alive && self.hp < 55) {
      const a = Math.min(0.62, ((55 - self.hp) / 55) * 0.62);
      const rOuter = Math.hypot(w, h) * 0.6;
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, rOuter * 0.25, w * 0.5, h * 0.5, rOuter);
      g.addColorStop(0, 'rgba(120,0,0,0)');
      g.addColorStop(1, `rgba(145,18,14,${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // 3. World markers (flags & spotted enemies / allies)
    this._drawFlagMarkers(ctx, w, h, projectedFlags, compact);
    if (showMarkers) this._drawSoldierMarkers(ctx, projectedSoldiers, compact);

    // 4. Crosshair + Auto-Aim Lock Progress + hitmarker
    if (!isOverview && self.alive && !binocularsActive) {
      if (!useScope) this._drawCrosshair(ctx, w * 0.5, h * 0.5, self, wp);
      if (!spectateMode && autoAimOn && autoAimState?.targetId != null) {
        this._drawAutoAimIndicator(ctx, w * 0.5, h * 0.5, autoAimState, useScope);
      }
      if (!spectateMode && hitMarker && hitMarker.timer > 0) this._drawHitMarker(ctx, w * 0.5, h * 0.5, hitMarker);
    }
    // 4b. Field trench / sandbag build progress bar & blocked placement toast
    if (!isOverview && !spectateMode && self.alive && self.buildTimer > 0) {
      const dur = Math.max(0.1, self.buildDuration || 1.0);
      const frac = Math.max(0, Math.min(1, 1 - self.buildTimer / dur));
      const bw = compact ? 156 : 196;
      const bh = 8;
      const bx = Math.floor((w - bw) * 0.5);
      const by = Math.floor(h * 0.5 + 42);
      ctx.save();
      ctx.fillStyle = 'rgba(10, 14, 12, 0.80)';
      ctx.fillRect(bx - 4, by - 20, bw + 8, bh + 26);
      ctx.fillStyle = '#f0d8a0';
      ctx.font = '800 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`土嚢を設置中... ${Math.round(frac * 100)}%`, w * 0.5, by - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#d9b56c';
      ctx.fillRect(bx, by, bw * frac, bh);
      ctx.restore();
    } else if (!isOverview && !spectateMode && self.alive && self.digTimer > 0) {
      const dur = Math.max(0.1, self.digDuration || 1.4);
      const frac = Math.max(0, Math.min(1, 1 - self.digTimer / dur));
      const bw = compact ? 156 : 196;
      const bh = 8;
      const bx = Math.floor((w - bw) * 0.5);
      const by = Math.floor(h * 0.5 + 42);
      ctx.save();
      ctx.fillStyle = 'rgba(10, 14, 12, 0.80)';
      ctx.fillRect(bx - 4, by - 20, bw + 8, bh + 26);
      ctx.fillStyle = '#e7cf93';
      ctx.font = '800 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`タコツボ掘削中... ${Math.round(frac * 100)}%`, w * 0.5, by - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#c8a258';
      ctx.fillRect(bx, by, bw * frac, bh);
      ctx.restore();
    } else if (!isOverview && !spectateMode && digNotice && digNotice.timer > 0 && digNotice.text) {
      const alpha = Math.max(0, Math.min(1, digNotice.timer / 0.6));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 12px sans-serif';
      const tw = ctx.measureText(digNotice.text).width + 20;
      const bx = Math.floor((w - tw) * 0.5);
      const by = Math.floor(h * 0.5 + 42);
      ctx.fillStyle = 'rgba(14, 12, 10, 0.82)';
      ctx.fillRect(bx, by, tw, 24);
      ctx.strokeStyle = 'rgba(255, 204, 102, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, by, tw, 24);
      ctx.fillStyle = '#ffe094';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(digNotice.text, w * 0.5, by + 12);
      ctx.restore();
    }

    // 5. Directional damage arcs (player only)
    if (!spectateMode) {
      for (const d of damageArcs) {
        const alpha = Math.max(0, Math.min(1, d.timer / 0.85));
        ctx.save();
        ctx.translate(w * 0.5, h * 0.5);
        ctx.rotate(-d.angle - Math.PI / 2);
        ctx.strokeStyle = `rgba(255, 72, 56, ${alpha * 0.9})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(w, h) * 0.16, -0.35, 0.35);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 6. Top Conquest Ticket & Flag bar
    this._drawTicketBar(ctx, w, snapshot, compact, isTouch);

    // 7. Minimap (top-right) & kill feed
    this._drawMinimap(ctx, w, snapshot, self, compact, isTouch, spectateMode, isOverview);
    this._drawKillFeed(ctx, w, killFeed, compact, isTouch);

    // 8. Bottom combat HUD (hidden in tactical overview so spectator bar sits cleanly)
    const isAirsoft = Boolean(snapshot.rules?.airsoftMode);
    if (!isOverview && self.alive) {
      if (isTouch && !spectateMode) {
        this._drawMobileStatus(ctx, w, h, self, wp, autoAimOn, isAirsoft);
      } else {
        this._drawDesktopStatus(ctx, w, h, self, wp, compact, isAirsoft);
      }
    }
  }

  _drawAutoAimIndicator(ctx, cx, cy, st, useScope) {
    const p = Math.max(0, Math.min(1, st.headProgress || 0));
    const isHead = st.stage === 'head';
    const maxB = useScope ? 32 : 25;
    const minB = useScope ? 16 : 13;
    const b = maxB - (maxB - minB) * p;
    const l = isHead ? 7 : 6;
    // Smoothly blend bracket color from cool cyan (body lock) -> warm gold (HS lock)
    const rCol = Math.round(130 + (255 - 130) * p);
    const gCol = Math.round(210 + (212 - 210) * p);
    const bCol = Math.round(255 + (77 - 255) * p);
    const alpha = isHead ? 0.95 : (0.52 + 0.36 * p);

    ctx.save();
    ctx.strokeStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(2)})`;
    ctx.lineWidth = isHead ? 2.1 : 1.7;
    ctx.beginPath();
    ctx.moveTo(cx - b, cy - b + l); ctx.lineTo(cx - b, cy - b); ctx.lineTo(cx - b + l, cy - b);
    ctx.moveTo(cx + b - l, cy - b); ctx.lineTo(cx + b, cy - b); ctx.lineTo(cx + b, cy - b + l);
    ctx.moveTo(cx - b, cy + b - l); ctx.lineTo(cx - b, cy + b); ctx.lineTo(cx - b + l, cy + b);
    ctx.moveTo(cx + b - l, cy + b); ctx.lineTo(cx + b, cy + b); ctx.lineTo(cx + b, cy + b - l);
    ctx.stroke();

    if (isHead) {
      ctx.fillStyle = '#ffd44d';
      ctx.font = '900 9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('HS', cx, cy + b + 4);
    }
    ctx.restore();
  }

  _drawSniperScope(ctx, w, h, scopeKickY = 0) {
    const cx = w * 0.5;
    const cy = h * 0.5 - scopeKickY;
    const r = Math.min(w, h) * 0.45;
    ctx.save();

    // Outer eyepiece blackout mask
    ctx.fillStyle = 'rgba(4, 6, 8, 0.96)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');

    // Inside optical lens: vintage glass tint + feathered eye-relief shadow blending with .blur-scope
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    const glassTint = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    glassTint.addColorStop(0.0, 'rgba(220, 232, 224, 0.04)');
    glassTint.addColorStop(0.72, 'rgba(18, 22, 20, 0.06)');
    glassTint.addColorStop(0.88, 'rgba(6, 8, 8, 0.38)');
    glassTint.addColorStop(1.0, 'rgba(3, 5, 6, 0.88)');
    ctx.fillStyle = glassTint;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // Classic WW2 tapered stadia posts (outer heavy posts + fine central crosshairs)
    const postStart = r * 0.34;
    ctx.strokeStyle = 'rgba(14, 16, 15, 0.94)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx - postStart, cy);
    ctx.moveTo(cx + postStart, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy + postStart); ctx.lineTo(cx, cy + r);
    ctx.stroke();

    // Fine crosshair hairlines across the center
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - postStart, cy); ctx.lineTo(cx + postStart, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + postStart);
    ctx.stroke();

    // Subtle elevation / lead hash ticks
    ctx.lineWidth = 1.1;
    const tickStep = r * 0.085;
    ctx.beginPath();
    for (let i = 1; i <= 3; i++) {
      const tw = i === 1 ? 5 : 4;
      ctx.moveTo(cx - tw, cy + tickStep * i); ctx.lineTo(cx + tw, cy + tickStep * i);
      ctx.moveTo(cx - tickStep * i, cy - 3.5); ctx.lineTo(cx - tickStep * i, cy + 3.5);
      ctx.moveTo(cx + tickStep * i, cy - 3.5); ctx.lineTo(cx + tickStep * i, cy + 3.5);
    }
    ctx.stroke();

    // Faint upper-left optical glass rim highlight
    ctx.strokeStyle = 'rgba(215, 232, 238, 0.22)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 3, Math.PI * 1.08, Math.PI * 1.48);
    ctx.stroke();
    ctx.restore();

    // Heavy eyepiece steel bezel ring
    ctx.strokeStyle = 'rgba(8, 12, 12, 0.94)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _traceBinoUnionPath(ctx, cx, cy, dx, r, moveFirst = false) {
    const alpha = Math.acos(Math.min(0.99, Math.max(0.01, dx / r)));
    if (moveFirst) {
      ctx.moveTo(cx, cy + r * Math.sin(alpha));
    }
    ctx.arc(cx - dx, cy, r, alpha, Math.PI * 2 - alpha, false);
    ctx.arc(cx + dx, cy, r, Math.PI + alpha, Math.PI - alpha, false);
    ctx.closePath();
  }

  _drawBinoculars(ctx, w, h, binoTarget, mortarCooldown = 0) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w * 0.28, h * 0.42);
    const dx = r * 0.68;
    ctx.save();

    // Clean single figure-8 union cutout (no black overlap across center or stray chord)
    ctx.fillStyle = 'rgba(4, 6, 8, 0.96)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    this._traceBinoUnionPath(ctx, cx, cy, dx, r, true);
    ctx.fill('evenodd');

    // Interior optical glass tint, feathered rim shadow (blending with .blur-bino), and subtle highlight
    ctx.save();
    ctx.beginPath();
    this._traceBinoUnionPath(ctx, cx, cy, dx, r, false);
    ctx.clip();

    ctx.fillStyle = 'rgba(198, 218, 206, 0.04)';
    ctx.fillRect(0, 0, w, h);

    for (const [lw, a] of [[34, 0.18], [20, 0.28], [10, 0.50]]) {
      ctx.strokeStyle = `rgba(4, 7, 8, ${a})`;
      ctx.lineWidth = lw;
      ctx.beginPath();
      this._traceBinoUnionPath(ctx, cx, cy, dx, r, false);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(205, 226, 216, 0.20)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx - dx, cy, r - 4, Math.PI * 1.08, Math.PI * 1.44);
    ctx.stroke();
    ctx.restore();

    // Clean outer steel bezel around the figure-8 perimeter only
    ctx.strokeStyle = 'rgba(10, 14, 12, 0.95)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    this._traceBinoUnionPath(ctx, cx, cy, dx, r, false);
    ctx.stroke();

    // Center mil-scale rangefinder reticle
    const valid = Boolean(binoTarget?.valid);
    const ready = mortarCooldown <= 0;
    const retCol = !valid ? 'rgba(255, 190, 96, 0.78)' : (ready ? 'rgba(128, 255, 168, 0.92)' : 'rgba(255, 198, 92, 0.85)');
    ctx.strokeStyle = retCol;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 42, cy); ctx.lineTo(cx - 10, cy);
    ctx.moveTo(cx + 10, cy); ctx.lineTo(cx + 42, cy);
    ctx.moveTo(cx, cy - 28); ctx.lineTo(cx, cy - 10);
    ctx.moveTo(cx, cy + 10); ctx.lineTo(cx, cy + 28);
    for (let i = 1; i <= 3; i++) {
      const off = i * 14;
      ctx.moveTo(cx - off, cy - 4); ctx.lineTo(cx - off, cy + 4);
      ctx.moveTo(cx + off, cy - 4); ctx.lineTo(cx + off, cy + 4);
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = retCol;
    ctx.fill();

    // Distance & status badge below reticle
    const distTxt = valid ? `${Math.round(binoTarget.dist)}m` : (binoTarget?.reason === 'too_close' ? `${Math.round(binoTarget.dist)}m` : '---m');
    let statusTxt = '迫撃砲要請可能 [射撃で3発着弾]';
    if (!ready) statusTxt = `迫撃砲 リチャージ ${Math.ceil(mortarCooldown)}s`;
    else if (!valid) {
      statusTxt = binoTarget?.reason === 'too_close'
        ? '近すぎます（最小15m）'
        : (binoTarget?.reason === 'out_of_bounds' ? '戦域外です' : '地表・橋を照準してください');
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.font = '800 15px monospace';
    ctx.fillText(`BINO 3.2x  ${distTxt}`, cx + 1, cy + 37);
    ctx.fillStyle = retCol;
    ctx.fillText(`BINO 3.2x  ${distTxt}`, cx, cy + 36);

    ctx.font = '700 12px sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(statusTxt, cx + 1, cy + 59);
    ctx.fillStyle = ready && valid ? '#aaffc4' : '#ffe099';
    ctx.fillText(statusTxt, cx, cy + 58);
    ctx.restore();
  }

  _drawCrosshair(ctx, cx, cy, self, wp) {
    if (self.sprinting) return;
    const spd = Math.hypot(self.vel[0], self.vel[2]);
    const stanceMult = self.crouching ? (wp.bipodCrouchMult ?? 0.72) : 1.0;
    const bloomPx = Math.min(34, (self.bloom || 0) * stanceMult * (self.ads ? 310 : 420));
    const gap = Math.max(2, (self.ads ? 3 : 8) + spd * (self.ads ? 0.4 : 1.5) + (self.crouching ? -1.5 : 0) + bloomPx);
    const len = self.ads ? 5 : 9;
    ctx.save();
    ctx.strokeStyle = self.ads ? 'rgba(255, 244, 210, 0.85)' : 'rgba(240, 248, 255, 0.88)';
    ctx.lineWidth = 1.8;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 2;
    ctx.beginPath();
    ctx.moveTo(cx - gap - len, cy); ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + len, cy);
    ctx.moveTo(cx, cy - gap - len); ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + len);
    ctx.stroke();
    if (self.reloadTimer > 0) {
      const frac = 1 - Math.min(1, self.reloadTimer / Math.max(0.1, wp.reloadSec));
      ctx.strokeStyle = '#ffe082';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
    } else if (self.boltTimer > 0) {
      const frac = 1 - Math.min(1, self.boltTimer / Math.max(0.1, wp.boltCycleSec || 2.0));
      ctx.strokeStyle = 'rgba(218, 232, 244, 0.78)';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.arc(cx, cy, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawHitMarker(ctx, cx, cy, hm) {
    const alpha = Math.max(0, Math.min(1, hm.timer / (hm.airsoft ? 0.35 : 0.22)));
    const col = hm.killed ? `rgba(255, 86, 68, ${alpha})` : hm.headshot ? `rgba(255, 214, 82, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = hm.headshot || hm.killed ? 2.8 : 2.1;
    const g = 5;
    const l = hm.killed ? 12 : 9;
    ctx.beginPath();
    ctx.moveTo(cx - g - l, cy - g - l); ctx.lineTo(cx - g, cy - g);
    ctx.moveTo(cx + g, cy - g); ctx.lineTo(cx + g + l, cy - g - l);
    ctx.moveTo(cx - g - l, cy + g + l); ctx.lineTo(cx - g, cy + g);
    ctx.moveTo(cx + g, cy + g); ctx.lineTo(cx + g + l, cy + g + l);
    ctx.stroke();
    if (hm.airsoft) {
      ctx.font = '900 13px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = `rgba(255, 232, 92, ${alpha})`;
      ctx.fillText('HIT!', cx, cy - g - l - 8);
    }
    ctx.restore();
  }

  _drawFlagMarkers(ctx, w, h, flags, compact) {
    ctx.save();
    for (const f of flags) {
      if (!f.screen?.inFront) continue;
      const sx = f.screen.x;
      const sy = f.screen.y;
      if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;
      const nearCenter = Math.hypot(sx - w * 0.5, sy - h * 0.5) < 60;
      ctx.globalAlpha = nearCenter ? 0.35 : 0.88;
      const sz = compact ? 11 : 13;
      ctx.fillStyle = f.contested ? '#ffd24d' : (f.owner === 'blue' ? '#4ca3ff' : f.owner === 'red' ? '#ff6b5c' : '#e6edf4');
      ctx.beginPath();
      ctx.moveTo(sx, sy - sz);
      ctx.lineTo(sx + sz, sy);
      ctx.lineTo(sx, sy + sz);
      ctx.lineTo(sx - sz, sy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = '#091016';
      ctx.font = `900 ${compact ? 10 : 11}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.id, sx, sy + 0.5);

      ctx.fillStyle = '#eef5fc';
      ctx.font = '700 10px monospace';
      ctx.fillText(`${f.dist}m`, sx, sy + sz + 8);
    }
    ctx.restore();
  }

  _drawSoldierMarkers(ctx, list, compact) {
    ctx.save();
    for (const item of list) {
      const { x, y } = item.screen;
      const col = item.team === 'blue' ? '#5eb0ff' : '#ff6b5c';
      ctx.fillStyle = col;
      if (item.isAlly) {
        ctx.beginPath();
        ctx.arc(x, y, compact ? 4 : 5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const s = compact ? 5 : 6;
        ctx.beginPath();
        ctx.moveTo(x, y + s);
        ctx.lineTo(x - s, y - s * 0.7);
        ctx.lineTo(x + s, y - s * 0.7);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawTicketBar(ctx, w, snapshot, compact, isTouch = false) {
    const flags = snapshot.flags || [];
    const hasMany = flags.length >= 5;
    const bw = compact ? Math.min(w - (isTouch ? 186 : 130), hasMany ? 292 : 236) : (hasMany ? 360 : 290);
    const bh = compact ? 30 : 36;
    const x = Math.floor((w - bw) * 0.5);
    const y = compact ? 6 : 10;
    ctx.save();
    ctx.fillStyle = 'rgba(9, 15, 22, 0.78)';
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = 'rgba(140, 185, 225, 0.30)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x, y, bw, bh);

    ctx.textBaseline = 'middle';
    ctx.font = `900 ${compact ? 11.5 : 14}px monospace`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5eb0ff';
    ctx.fillText(`ALLIES ${snapshot.tickets.blue}`, x + 10, y + bh * 0.5);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff6b5c';
    ctx.fillText(`${snapshot.tickets.red} AXIS`, x + bw - 10, y + bh * 0.5);

    // Center Conquest flag pips (A-E)
    const gap = compact ? (hasMany ? 19 : 22) : (hasMany ? 24 : 26);
    const startX = x + bw * 0.5 - ((flags.length - 1) * gap) * 0.5;
    flags.forEach((f, idx) => {
      const fx = startX + idx * gap;
      const fy = y + bh * 0.5;
      const sz = compact ? (hasMany ? 7.5 : 8) : (hasMany ? 9.5 : 10);
      ctx.fillStyle = f.contested ? '#ffd24d' : (f.owner === 'blue' ? '#4ca3ff' : f.owner === 'red' ? '#ff6b5c' : 'rgba(220,232,244,0.35)');
      ctx.fillRect(fx - sz, fy - sz, sz * 2, sz * 2);
      ctx.fillStyle = '#091016';
      ctx.font = `900 ${compact && hasMany ? 9 : 10}px monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(f.id, fx, fy + 0.5);
    });

    if (snapshot.rules?.airsoftMode) {
      const pillW = compact ? 118 : 136;
      const pillH = compact ? 16 : 18;
      const px = Math.floor((w - pillW) * 0.5);
      const py = y + bh + 4;
      ctx.fillStyle = 'rgba(22, 32, 16, 0.84)';
      ctx.fillRect(px, py, pillW, pillH);
      ctx.strokeStyle = 'rgba(248, 224, 112, 0.65)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px, py, pillW, pillH);
      ctx.fillStyle = '#ffe97a';
      ctx.font = `900 ${compact ? 9.5 : 10.5}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('サバゲ: BB弾 1HIT', w * 0.5, py + pillH * 0.5 + 0.5);
    }
    ctx.restore();
  }

  _drawMinimap(ctx, w, snapshot, self, compact, isTouch, spectateMode = false, isOverview = false) {
    const size = isTouch ? 84 : (compact ? 110 : 146);
    const x0 = w - size - (isTouch ? 10 : 14);
    const y0 = isTouch ? 8 : 12;
    const cx = x0 + size * 0.5;
    const cy = y0 + size * 0.5;
    const r = size * 0.5;
    const map = getArmyMap(snapshot.mapId);
    const mapHalf = map.mapHalf ?? ARMY_MAP_HALF;
    const toMap = (wx, wz) => ({
      mx: x0 + ((wx + mapHalf) / (mapHalf * 2)) * size,
      my: y0 + ((wz + mapHalf) / (mapHalf * 2)) * size,
    });
    const sc = size / (mapHalf * 2);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = map.sandboxHalf != null ? 'rgba(54, 88, 42, 0.88)' : 'rgba(18, 26, 22, 0.86)';
    ctx.fillRect(x0, y0, size, size);

    if (map.sandboxHalf != null) {
      const sMin = toMap(-map.sandboxHalf, -map.sandboxHalf);
      const sSize = map.sandboxHalf * 2 * sc;
      ctx.fillStyle = 'rgba(210, 184, 128, 0.82)';
      ctx.fillRect(sMin.mx, sMin.my, sSize, sSize);
    }

    if (map.beachLineX != null) {
      const seaEdge = toMap(map.seaEdgeX ?? -122, 0);
      const wallLine = toMap(map.beachLineX, 0);
      // English Channel ocean on west edge
      ctx.fillStyle = 'rgba(42, 88, 118, 0.90)';
      ctx.fillRect(x0, y0, Math.max(0, seaEdge.mx - x0), size);
      // Sandy Normandy beach between surf line and Atlantic Wall
      ctx.fillStyle = 'rgba(196, 178, 134, 0.62)';
      ctx.fillRect(seaEdge.mx, y0, Math.max(0, wallLine.mx - seaEdge.mx), size);
      // Green Normandy inland behind the seawall
      ctx.fillStyle = 'rgba(42, 62, 36, 0.72)';
      ctx.fillRect(wallLine.mx, y0, Math.max(0, x0 + size - wallLine.mx), size);
    }

    if (map.concreteCoreHalf != null) {
      const cMin = toMap(-map.concreteCoreHalf, -map.concreteCoreHalf);
      const cSize = map.concreteCoreHalf * 2 * sc;
      ctx.fillStyle = 'rgba(54, 58, 62, 0.88)';
      ctx.fillRect(cMin.mx, cMin.my, cSize, cSize);
    }

    if (map.hasCanal) {
      // Canal
      const cm = toMap(map.canal.centerX, 0);
      ctx.fillStyle = 'rgba(46, 94, 122, 0.85)';
      ctx.fillRect(cm.mx - map.canal.halfWidth * sc, y0, map.canal.halfWidth * 2 * sc, size);

      // Bridges
      for (const b of map.bridges) {
        const bm = toMap(b.x, b.z);
        ctx.fillStyle = '#d5cab2';
        ctx.fillRect(bm.mx - (b.length * 0.5) * sc, bm.my - (b.width * 0.5) * sc, b.length * sc, b.width * sc);
      }
    }

    // Rail tracks (station map)
    if (map.railTracks?.length) {
      ctx.strokeStyle = 'rgba(120, 130, 140, 0.55)';
      ctx.lineWidth = 1.2;
      for (const rz of map.railTracks) {
        const rm = toMap(0, rz);
        ctx.beginPath();
        ctx.moveTo(x0, rm.my);
        ctx.lineTo(x0 + size, rm.my);
        ctx.stroke();
      }
    }

    // Shallow defense ditches & artillery shell craters
    if (map.ditchLines?.length) {
      ctx.strokeStyle = 'rgba(130, 108, 78, 0.72)';
      ctx.lineWidth = Math.max(1.8, 3.0 * sc);
      for (const ln of map.ditchLines) {
        const p0 = toMap(ln.x0, ln.z0);
        const p1 = toMap(ln.x1, ln.z1);
        ctx.beginPath();
        ctx.moveTo(p0.mx, p0.my);
        ctx.lineTo(p1.mx, p1.my);
        ctx.stroke();
      }
    }
    if (map.craters?.length) {
      ctx.fillStyle = 'rgba(84, 70, 54, 0.65)';
      for (const cr of map.craters) {
        const cm = toMap(cr.x, cr.z);
        ctx.beginPath();
        ctx.arc(cm.mx, cm.my, Math.max(1.8, cr.r * sc), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Covers
    for (const c of map.covers) {
      if (!isArmyCoverAlive(c, snapshot.coverStates, map)) continue;
      const m = toMap(c.x, c.z);
      ctx.fillStyle = c.kind === 'hedge'
        ? '#365529'
        : (c.kind === 'sandbox_frame'
          ? '#8a623b'
          : (c.kind === 'toy_block' || c.kind === 'toy_bucket'
            ? (c.color != null ? `#${c.color.toString(16).padStart(6, '0')}` : '#c29c3d')
            : (c.kind === 'toy_domino'
              ? '#e6d8be'
              : (c.kind === 'maze_wall'
                ? '#cfd5da'
                : (c.kind === 'seawall'
                  ? '#c4cacd'
                  : (c.kind === 'hedgehog'
                    ? '#3c4248'
                    : (c.kind === 'lcvp'
                      ? '#6d7858'
                      : (c.kind === 'boxcar'
                        ? '#7d563c'
                        : (c.kind === 'station_wall'
                          ? '#8d6052'
                          : (c.kind === 'pillbox_wall' ? '#bfc5c9' : (c.kind === 'barricade' ? '#8f9599' : (c.destructible ? '#b39562' : '#7b7466'))))))))))));
      ctx.fillRect(m.mx - Math.max(1.5, c.w * sc * 0.5), m.my - Math.max(1.5, c.d * sc * 0.5), Math.max(3, c.w * sc), Math.max(3, c.d * sc));
    }

    // Dug-in field trenches
    for (const tr of snapshot.trenches || []) {
      const m = toMap(tr.x, tr.z);
      const tx = -tr.fz;
      const tz = tr.fx;
      const halfLen = Math.max(2.6, 1.8 * sc);
      ctx.strokeStyle = '#c4a56e';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(m.mx - tx * halfLen, m.my - tz * halfLen);
      ctx.lineTo(m.mx + tx * halfLen, m.my + tz * halfLen);
      ctx.stroke();
    }

    // Deployable sandbag barricades
    for (const sb of snapshot.sandbags || []) {
      const m = toMap(sb.x, sb.z);
      const tx = -sb.fz;
      const tz = sb.fx;
      const halfLen = Math.max(2.4, 1.6 * sc);
      ctx.strokeStyle = '#e0c282';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(m.mx - tx * halfLen, m.my - tz * halfLen);
      ctx.lineTo(m.mx + tx * halfLen, m.my + tz * halfLen);
      ctx.stroke();
    }

    // Flags
    for (const f of snapshot.flags || []) {
      const m = toMap(f.x, f.z);
      ctx.fillStyle = f.owner === 'blue' ? '#5eb0ff' : f.owner === 'red' ? '#ff6b5c' : '#eaf2f8';
      ctx.font = '900 9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.id, m.mx, m.my);
    }

    // Active incoming mortar warning circles on minimap (no smoke)
    for (const m of snapshot.mortars || []) {
      const mm = toMap(m.x, m.z);
      ctx.strokeStyle = 'rgba(255, 224, 71, 0.96)';
      ctx.fillStyle = 'rgba(255, 244, 175, 0.30)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mm.mx, mm.my, Math.max(4, (m.radius || 6.5) * sc), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Soldiers
    for (const s of snapshot.soldiers || []) {
      if (!s.alive) continue;
      const isAlly = spectateMode ? (s.team === 'blue') : (s.team === self.team);
      if (!spectateMode && s.id !== self.id && !isAlly && s.spotTimer <= 0) continue;
      const m = toMap(s.pos[0], s.pos[2]);
      const isWatched = !isOverview && s.id === self.id;
      ctx.fillStyle = isWatched ? '#ffe082' : (isAlly ? '#5eb0ff' : '#ff5244');
      ctx.beginPath();
      ctx.arc(m.mx, m.my, isWatched ? 3.8 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Self/watched look wedge (skip in tactical overview)
    if (!isOverview && self.alive) {
      const sm = toMap(self.pos[0], self.pos[2]);
      ctx.strokeStyle = 'rgba(255, 224, 130, 0.7)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sm.mx, sm.my);
      ctx.lineTo(sm.mx - Math.sin(self.yaw) * 14, sm.my - Math.cos(self.yaw) * 14);
      ctx.stroke();
    }

    ctx.restore();
    ctx.strokeStyle = 'rgba(180, 210, 235, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  _drawKillFeed(ctx, w, feed, compact, isTouch) {
    if (!feed.length) return;
    const x = w - (isTouch ? 12 : 16);
    let y = isTouch ? 98 : (compact ? 136 : 172);
    ctx.save();
    ctx.font = `700 ${compact ? 10 : 11}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const teamColor = (team, alpha) => (team === 'blue'
      ? `rgba(128,198,255,${alpha})`
      : `rgba(255,142,126,${alpha})`);
    for (const item of feed.slice(0, isTouch ? 3 : 4)) {
      const killerTxt = item.killerName || '';
      const midTxt = ` [${item.weaponName}${item.headshot ? ' HS' : ''}] → `;
      const victimTxt = item.victimName || '';
      const alpha = Math.min(1, item.timer / 1.5);
      const shadowColor = `rgba(0,0,0,${0.6 * alpha})`;
      let curX = x;

      const drawSeg = (txt, color) => {
        ctx.fillStyle = shadowColor;
        ctx.fillText(txt, curX + 1, y + 1);
        ctx.fillStyle = color;
        ctx.fillText(txt, curX, y);
        curX -= ctx.measureText(txt).width;
      };

      drawSeg(victimTxt, teamColor(item.victimTeam, alpha));
      drawSeg(midTxt, `rgba(230,238,245,${alpha})`);
      drawSeg(killerTxt, teamColor(item.killerTeam, alpha));
      y += compact ? 14 : 16;
    }
    ctx.restore();
  }

  _drawDesktopStatus(ctx, w, h, self, wp, compact, isAirsoft = false) {
    const cls = getArmyClassSpec(self.classId);
    const pw = compact ? 210 : 250;
    const ph = compact ? 64 : 74;
    const y = h - ph - 14;

    // Bottom-left: HP & Stance & Class quick indicator
    ctx.save();
    ctx.fillStyle = 'rgba(9, 15, 22, 0.78)';
    ctx.fillRect(14, y, pw, ph);
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.30)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(14, y, pw, ph);

    ctx.fillStyle = '#eaf3fc';
    ctx.font = '800 12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`HP ${self.hp}/${self.maxHp}`, 24, y + 20);
    ctx.textAlign = 'right';
    ctx.fillStyle = self.crouching ? '#ffe082' : (self.sprinting ? '#8effb7' : '#aac4dc');
    ctx.fillText(self.crouching ? 'しゃがみ' : (self.sprinting ? 'ダッシュ' : '立射'), 14 + pw - 10, y + 20);

    const hpFrac = Math.max(0, Math.min(1, self.hp / Math.max(1, self.maxHp)));
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(24, y + 28, pw - 20, 8);
    ctx.fillStyle = hpFrac > 0.5 ? '#66e393' : (hpFrac > 0.25 ? '#ffd24d' : '#ff5544');
    ctx.fillRect(24, y + 28, (pw - 20) * hpFrac, 8);

    ctx.textAlign = 'left';
    ctx.font = '700 10.5px sans-serif';
    ctx.fillStyle = '#9cc0df';
    const nextNote = self.nextClassId !== self.classId ? ` → 次:${ARMY_CLASSES[self.nextClassId].name}` : '';
    ctx.fillText(`${cls.name}（1〜4で切替）${nextNote}`, 24, y + ph - 12);
    if (isAirsoft) {
      ctx.textAlign = 'right';
      ctx.font = '800 10px sans-serif';
      ctx.fillStyle = '#ffe97a';
      ctx.fillText('ガジェットOFF・BB 1HIT', 14 + pw - 10, y + ph - 12);
    } else if (self.classId === 'officer') {
      const cd = Math.ceil(self.mortarCooldown || 0);
      ctx.textAlign = 'right';
      ctx.font = '800 10.5px monospace';
      ctx.fillStyle = cd <= 0 ? '#7dffaa' : '#ffd27a';
      ctx.fillText(cd <= 0 ? '[F]迫撃砲 READY' : `[F]迫撃砲 ${cd}s`, 14 + pw - 10, y + ph - 12);
    } else if (self.classId === 'rifleman') {
      const cd = Math.ceil(self.sandbagCooldown || 0);
      ctx.textAlign = 'right';
      ctx.font = '800 10.5px monospace';
      ctx.fillStyle = (self.buildTimer > 0 || self.digTimer > 0) ? '#ffe082' : (cd <= 0 ? '#7dffaa' : '#ffd27a');
      ctx.fillText(self.buildTimer > 0 ? '土嚢 設置中' : (self.digTimer > 0 ? '塹壕 掘削中' : (cd <= 0 ? '[F]土嚢 READY' : `[F]土嚢 ${cd}s`)), 14 + pw - 10, y + ph - 12);
    } else if (self.classId === 'sniper') {
      const cd = Math.ceil(self.trenchCooldown || 0);
      ctx.textAlign = 'right';
      ctx.font = '800 10.5px monospace';
      ctx.fillStyle = self.digTimer > 0 ? '#ffe082' : (cd <= 0 ? '#7dffaa' : '#ffd27a');
      ctx.fillText(self.digTimer > 0 ? '塹壕 掘削中' : (cd <= 0 ? '[F]塹壕 READY' : `[F]塹壕 ${cd}s`), 14 + pw - 10, y + ph - 12);
    } else if (self.classId === 'gunner') {
      const cd = Math.ceil(self.smokeCooldown || 0);
      ctx.textAlign = 'right';
      ctx.font = '800 10.5px monospace';
      ctx.fillStyle = cd <= 0 ? '#7dffaa' : '#ffd27a';
      ctx.fillText(cd <= 0 ? '[F]スモーク READY' : `[F]スモーク ${cd}s`, 14 + pw - 10, y + ph - 12);
    }

    // Bottom-right: Weapon & Ammo
    const rx = w - pw - 14;
    ctx.fillStyle = 'rgba(9, 15, 22, 0.78)';
    ctx.fillRect(rx, y, pw, ph);
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.30)';
    ctx.strokeRect(rx, y, pw, ph);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffe082';
    ctx.font = '800 12px sans-serif';
    ctx.fillText(wp.name, rx + 12, y + 20);

    ctx.textAlign = 'right';
    if (self.reloadTimer > 0) {
      ctx.fillStyle = '#ffd24d';
      ctx.font = '900 18px monospace';
      ctx.fillText(`RLD ${self.reloadTimer.toFixed(1)}s`, rx + pw - 12, y + 52);
    } else if (self.boltTimer > 0) {
      ctx.fillStyle = '#cfe4f8';
      ctx.font = '900 18px monospace';
      ctx.fillText(`BOLT ${self.boltTimer.toFixed(1)}s`, rx + pw - 12, y + 52);
    } else {
      ctx.fillStyle = self.ammo <= Math.ceil(wp.magSize * 0.25) ? '#ff6b5c' : '#eaf3fc';
      ctx.font = '900 26px monospace';
      ctx.fillText(`${self.ammo}`, rx + pw - 52, y + 54);
      ctx.fillStyle = '#9cb4ca';
      ctx.font = '700 12px monospace';
      ctx.fillText(`/ ${wp.magSize}`, rx + pw - 12, y + 52);
    }

    ctx.textAlign = 'left';
    ctx.font = '700 10px monospace';
    ctx.fillStyle = '#7fa0be';
    ctx.fillText(ARMY_CLASS_ORDER.map((cid, idx) => `${idx + 1}:${ARMY_CLASSES[cid].shortName}`).join(' '), rx + 12, y + 52);
    ctx.restore();
  }

  _drawMobileStatus(ctx, w, h, self, wp, autoAimOn = false, isAirsoft = false) {
    const bw = Math.min(244, Math.max(176, w - 344));
    const bh = 40;
    const x = Math.floor((w - bw) * 0.5);
    const y = h - bh - 10;
    const hpFrac = Math.max(0, Math.min(1, self.hp / Math.max(1, self.maxHp)));
    const hpColor = hpFrac > 0.5 ? '#66e393' : (hpFrac > 0.25 ? '#ffd24d' : '#ff5544');
    ctx.save();
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, bw, bh, 8);
    } else {
      ctx.rect(x, y, bw, bh);
    }
    ctx.fillStyle = 'rgba(9, 15, 22, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.30)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Slim HP bar along bottom interior edge
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 8, y + bh - 6, bw - 16, 3);
    ctx.fillStyle = hpColor;
    ctx.fillRect(x + 8, y + bh - 6, (bw - 16) * hpFrac, 3);

    ctx.font = '800 11px monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = hpColor;
    ctx.fillText(`HP ${self.hp}`, x + 9, y + (bh - 5) * 0.5);

    ctx.textAlign = 'center';
    if (isAirsoft) {
      ctx.fillStyle = '#ffe97a';
      ctx.font = '800 10px monospace';
      ctx.fillText('BB 1HIT', x + bw * 0.5, y + (bh - 5) * 0.5);
    } else if (self.classId === 'officer') {
      const cd = Math.ceil(self.mortarCooldown || 0);
      ctx.fillStyle = cd <= 0 ? '#7dffaa' : '#ffd27a';
      ctx.font = '800 10px monospace';
      ctx.fillText(cd <= 0 ? '迫撃OK' : `砲${cd}s`, x + bw * 0.5, y + (bh - 5) * 0.5);
    } else if (self.classId === 'rifleman') {
      const cd = Math.ceil(self.sandbagCooldown || 0);
      ctx.fillStyle = (self.buildTimer > 0 || self.digTimer > 0) ? '#ffe082' : (cd <= 0 ? '#7dffaa' : '#ffd27a');
      ctx.font = '800 10px monospace';
      ctx.fillText(self.buildTimer > 0 ? '設置中' : (self.digTimer > 0 ? '掘削中' : (cd <= 0 ? '土嚢OK' : `嚢${cd}s`)), x + bw * 0.5, y + (bh - 5) * 0.5);
    } else if (self.classId === 'sniper') {
      const cd = Math.ceil(self.trenchCooldown || 0);
      ctx.fillStyle = self.digTimer > 0 ? '#ffe082' : (cd <= 0 ? '#7dffaa' : '#ffd27a');
      ctx.font = '800 10px monospace';
      ctx.fillText(self.digTimer > 0 ? '掘削中' : (cd <= 0 ? '塹壕OK' : `壕${cd}s`), x + bw * 0.5, y + (bh - 5) * 0.5);
    } else if (self.classId === 'gunner') {
      const cd = Math.ceil(self.smokeCooldown || 0);
      ctx.fillStyle = cd <= 0 ? '#7dffaa' : '#ffd27a';
      ctx.font = '800 10px monospace';
      ctx.fillText(cd <= 0 ? '煙幕OK' : `煙${cd}s`, x + bw * 0.5, y + (bh - 5) * 0.5);
    } else {
      ctx.fillStyle = autoAimOn ? '#ffd24d' : '#8ea7be';
      ctx.font = '700 10px sans-serif';
      ctx.fillText(autoAimOn ? 'AIM' : wp.name.split(' ')[0], x + bw * 0.5, y + (bh - 5) * 0.5);
    }

    ctx.textAlign = 'right';
    if (self.reloadTimer > 0) {
      ctx.fillStyle = '#ffd24d';
      ctx.font = '900 11.5px monospace';
      ctx.fillText(`RLD ${self.reloadTimer.toFixed(1)}s`, x + bw - 9, y + (bh - 5) * 0.5);
    } else if (self.boltTimer > 0) {
      ctx.fillStyle = '#cfe4f8';
      ctx.font = '900 11px monospace';
      ctx.fillText(`BOLT ${self.boltTimer.toFixed(1)}s`, x + bw - 9, y + (bh - 5) * 0.5);
    } else {
      ctx.fillStyle = self.ammo <= Math.ceil(wp.magSize * 0.25) ? '#ff6b5c' : '#eaf3fc';
      ctx.font = '900 12.5px monospace';
      ctx.fillText(`${self.ammo}/${wp.magSize}`, x + bw - 9, y + (bh - 5) * 0.5);
    }
    ctx.restore();
  }
}
