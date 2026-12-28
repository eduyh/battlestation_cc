// 2D Tactical HUD for BATTLE STATION : NAVY (WW2 Control Room + Periscope + Bridge)
import {
  NAVY_CONVOY_ESCAPE_Z,
  NAVY_DEPTH_LAYERS,
  NAVY_DOME_MAX_AZ_RAD,
  NAVY_SONAR_MAX_RANGE,
  NAVY_SPREAD_MODES,
  NAVY_THROTTLE_LABELS_DD,
  NAVY_THROTTLE_LABELS_SUB,
  computeTorpedoIntercept,
  forwardFromYaw,
} from '../../games/navy/NavyWorld.js';

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export class NavyHud {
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
    projected,
    role = 'sub',
    viewMode = 'control',
    aimFocus = false,
    leadGuideOn = true,
    lookYaw = 0, // relative to bow in control/bridge; world yaw in periscope
    toasts = [],
  }) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);
    if (!snap) return;

    const compact = w < 860 || h < 520;
    const sub = snap.sub;
    const dd = snap.dd;

    // 1. Periscope / Binocular optics mask
    if (viewMode === 'periscope' && role === 'sub') {
      this._drawPeriscopeMask(ctx, w, h, sub);
    } else if (viewMode === 'bridge' && role === 'dd' && aimFocus) {
      this._drawBinocularMask(ctx, w, h, dd);
    }

    // 2. Projected 3D Torpedo Future-Intersection & Spread Guide (Periscope / Tactical only)
    if (role === 'sub' && sub.alive && leadGuideOn && (viewMode === 'periscope' || viewMode === 'tactical')) {
      this._drawTorpedoGuide(ctx, w, h, snap, projected, viewMode === 'periscope' ? lookYaw : sub.yaw);
    }

    // 3. World ship / sonar echo tags (NEVER over control room interior!)
    if (viewMode === 'periscope' && role === 'sub') {
      for (const c of projected.projectedConvoy) {
        if (!c.screen.inFront) continue;
        const d = Math.round(Math.hypot(c.x - sub.x, c.z - sub.z));
        if (d > 1100) continue;
        this._drawTag(ctx, c.screen.x, c.screen.y - 26, `輸送船 ${d}m`, '#ffe094');
      }
      if (dd.alive && projected.projectedDd.screen.inFront) {
        const d = Math.round(Math.hypot(dd.x - sub.x, dd.z - sub.z));
        if (d < 1100) this._drawTag(ctx, projected.projectedDd.screen.x, projected.projectedDd.screen.y - 30, `駆逐艦 ${d}m`, '#ff8877');
      }
    } else if (role === 'dd' && (viewMode === 'bridge' || viewMode === 'tactical')) {
      for (const c of projected.projectedConvoy) {
        if (!c.screen.inFront) continue;
        const d = Math.round(Math.hypot(c.x - dd.x, c.z - dd.z));
        this._drawTag(ctx, c.screen.x, c.screen.y - 26, `護衛対象 ${d}m`, '#98d6ff');
      }
      for (const e of projected.projectedEchoes) {
        if (!e.screen.inFront) continue;
        const layer = NAVY_DEPTH_LAYERS[e.depthLayer] || NAVY_DEPTH_LAYERS[1];
        const d = Math.round(Math.hypot(e.x - dd.x, e.z - dd.z));
        const match = e.depthLayer === dd.chargeDepthLayer;
        this._drawTag(ctx, e.screen.x, e.screen.y - 22, `${layer.short}反応 ${d}m${match ? ' [深度一致]' : ''}`, layer.color);
      }
    } else if (role === 'sub' && viewMode === 'tactical') {
      for (const c of projected.projectedConvoy) {
        if (!c.screen.inFront) continue;
        const d = Math.round(Math.hypot(c.x - sub.x, c.z - sub.z));
        this._drawTag(ctx, c.screen.x, c.screen.y - 22, `輸送船 ${d}m`, '#ffe094');
      }
      if (dd.alive && projected.projectedDd.screen.inFront) {
        const d = Math.round(Math.hypot(dd.x - sub.x, dd.z - sub.z));
        this._drawTag(ctx, projected.projectedDd.screen.x, projected.projectedDd.screen.y - 26, `駆逐艦 ${d}m`, '#ff8877');
      }
    }

    // 4. Top-center objective & combat clock strip
    this._drawObjectiveStrip(ctx, w, snap, role, compact);

    // 5. Circular top-right tactical sonar scope ONLY in 'tactical' mode
    if (viewMode === 'tactical') {
      const scopeYaw = role === 'sub' ? (sub.yaw + lookYaw) : (dd.yaw + lookYaw);
      this._drawSonarScope(ctx, w, snap, role, scopeYaw, compact);
    }

    // 6. Subtle stern baffles notice when looking aft in Control Room
    if (role === 'sub' && viewMode === 'control' && Math.abs(lookYaw) > 2.1) {
      ctx.save();
      ctx.font = '800 12px sans-serif';
      ctx.textAlign = 'center';
      const txt = '艦尾死角（スクリュー側 ±45° 聴音不可）';
      const tw = ctx.measureText(txt).width + 24;
      const by = compact ? 52 : 62;
      ctx.fillStyle = 'rgba(72, 26, 20, 0.78)';
      ctx.fillRect((w - tw) * 0.5, by, tw, 24);
      ctx.strokeStyle = 'rgba(255, 148, 120, 0.65)';
      ctx.strokeRect((w - tw) * 0.5, by, tw, 24);
      ctx.fillStyle = '#ffcfb8';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, w * 0.5, by + 12);
      ctx.restore();
    }

    // 7. Active sonar warning banner for Submarine
    if (role === 'sub' && sub.alive && sub.pingWarning) {
      ctx.save();
      ctx.font = '800 12.5px sans-serif';
      ctx.textAlign = 'center';
      const txt = `⚠ ${sub.pingWarning.dirText}（${sub.pingWarning.dist}m）からアクティブソナー照射！`;
      const tw = ctx.measureText(txt).width + 24;
      const bx = (w - tw) * 0.5;
      const by = (viewMode === 'control' && Math.abs(lookYaw) > 2.1) ? (compact ? 82 : 92) : (compact ? 48 : 56);
      ctx.fillStyle = 'rgba(130, 32, 22, 0.84)';
      ctx.fillRect(bx, by, tw, 24);
      ctx.strokeStyle = '#ff9880';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(bx, by, tw, 24);
      ctx.fillStyle = '#fff0ec';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, w * 0.5, by + 12);
      ctx.restore();
    }

    // 8. Slim bottom 270° hydrophone bezel strip in Periscope view
    if (role === 'sub' && viewMode === 'periscope') {
      this._drawPeriscopeHydrophoneStrip(ctx, w, h, snap, compact);
    }

    // 9. Event toasts
    if (toasts.length > 0) {
      ctx.save();
      ctx.font = '700 12px sans-serif';
      ctx.textAlign = 'center';
      let ty = compact ? h - 108 : h - 128;
      if (role === 'sub' && viewMode === 'periscope') ty -= 34;
      for (const item of toasts.slice(0, 3)) {
        const a = Math.min(1, item.timer / 0.8);
        ctx.globalAlpha = a;
        const tw = ctx.measureText(item.text).width + 20;
        ctx.fillStyle = 'rgba(8, 16, 24, 0.78)';
        ctx.fillRect((w - tw) * 0.5, ty - 11, tw, 22);
        ctx.fillStyle = item.color || '#eaf6ff';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.text, w * 0.5, ty);
        ty -= 26;
      }
      ctx.restore();
    }

    // 10. Bottom status panels
    if (role === 'sub') {
      this._drawSubStatus(ctx, w, h, sub, viewMode, compact);
    } else {
      this._drawDdStatus(ctx, w, h, dd, compact);
    }
  }

  _drawTag(ctx, x, y, text, color) {
    ctx.save();
    ctx.font = '800 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillText(text, x + 1, y + 1);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  _drawPeriscopeMask(ctx, w, h, sub) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.43;
    ctx.save();
    ctx.fillStyle = sub.periscopeReady ? 'rgba(4, 10, 12, 0.92)' : 'rgba(4, 18, 28, 0.78)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');

    ctx.strokeStyle = 'rgba(130, 235, 180, 0.62)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Crosshair & range stadia ticks
    ctx.strokeStyle = 'rgba(150, 255, 195, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.85, cy); ctx.lineTo(cx + r * 0.85, cy);
    ctx.moveTo(cx, cy - r * 0.55); ctx.lineTo(cx, cy + r * 0.55);
    ctx.stroke();
    for (let i = -4; i <= 4; i++) {
      if (i === 0) continue;
      const tx = cx + i * (r * 0.14);
      ctx.beginPath();
      ctx.moveTo(tx, cy - 6);
      ctx.lineTo(tx, cy + 6);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(155, 245, 198, 0.75)';
    ctx.font = '700 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('潜望鏡深度 — 観測・雷撃可能（LB 潜航で発令所へ戻る）', cx, cy + r * 0.68);
    ctx.restore();
  }

  _drawPeriscopeHydrophoneStrip(ctx, w, h, snap, compact) {
    const sw = compact ? Math.min(w - 24, 340) : 440;
    const sh = 24;
    const x0 = Math.floor((w - sw) * 0.5);
    const y0 = h - (compact ? 112 : 124);
    ctx.save();
    ctx.fillStyle = 'rgba(6, 20, 22, 0.84)';
    ctx.fillRect(x0, y0, sw, sh);
    ctx.strokeStyle = 'rgba(105, 228, 196, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x0, y0, sw, sh);

    // Bow tick
    ctx.strokeStyle = 'rgba(255, 232, 160, 0.65)';
    ctx.beginPath();
    ctx.moveTo(x0 + sw * 0.5, y0);
    ctx.lineTo(x0 + sw * 0.5, y0 + sh);
    ctx.stroke();

    const maxAz = NAVY_DOME_MAX_AZ_RAD;
    for (const c of snap.subDomeContacts || []) {
      const u = (c.relAz + maxAz) / (2 * maxAz);
      const px = x0 + Math.max(4, Math.min(sw - 4, u * sw));
      const color = c.kind === 'dd' ? '#ff5a4a'
        : c.kind === 'convoy' ? '#ffd166'
        : c.kind === 'torpedo' ? '#fff199'
        : c.kind === 'charge' ? '#ff8833'
        : '#6effdc';
      ctx.fillStyle = color;
      const bw = c.tier === 'near' ? 10 : (c.tier === 'mid' ? 7 : 4);
      ctx.fillRect(px - bw * 0.5, y0 + (c.overhead ? 2 : 5), bw, sh - (c.overhead ? 4 : 10));
    }

    ctx.font = '700 9.5px monospace';
    ctx.fillStyle = 'rgba(165, 238, 220, 0.7)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('左-135°', x0 + 4, y0 + sh * 0.5);
    ctx.textAlign = 'right';
    ctx.fillText('右+135°', x0 + sw - 4, y0 + sh * 0.5);
    ctx.restore();
  }

  _drawBinocularMask(ctx, w, h, dd) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.31;
    const off = r * 0.68;
    ctx.save();
    ctx.fillStyle = 'rgba(4, 10, 14, 0.88)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx - off, cy, r, 0, Math.PI * 2, true);
    ctx.arc(cx + off, cy, r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');

    ctx.strokeStyle = 'rgba(180, 220, 245, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy); ctx.lineTo(cx + 18, cy);
    ctx.moveTo(cx, cy - 18); ctx.lineTo(cx, cy + 18);
    ctx.stroke();
    ctx.fillStyle = '#b9e2ff';
    ctx.font = '700 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`艦橋 双眼鏡 ｜ 自艦騒音 ${Math.round(dd.selfNoise * 100)}%`, cx, cy + r * 0.72);
    ctx.restore();
  }

  _drawTorpedoGuide(ctx, w, h, snap, projected, aimYaw) {
    const sub = snap.sub;
    const project = projected.project;
    const spread = NAVY_SPREAD_MODES[sub.spreadMode]?.halfAngleRad ?? ((8 * Math.PI) / 180);

    const pSub = project(sub.x, 1, sub.z);
    ctx.save();
    for (const frac of [-1, 0, 1]) {
      const f = forwardFromYaw(aimYaw + frac * spread);
      const pEnd = project(sub.x + f.x * 580, 1, sub.z + f.z * 580);
      if (!pSub.inFront || !pEnd.inFront) continue;
      ctx.strokeStyle = frac === 0 ? 'rgba(255, 224, 110, 0.85)' : 'rgba(255, 224, 110, 0.42)';
      ctx.lineWidth = frac === 0 ? 2.0 : 1.3;
      ctx.setLineDash(frac === 0 ? [8, 6] : [5, 7]);
      ctx.beginPath();
      ctx.moveTo(pSub.x, pSub.y);
      ctx.lineTo(pEnd.x, pEnd.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const c of snap.convoy) {
      if (!c.alive || c.escaped) continue;
      const vel = { x: -Math.sin(c.yaw) * c.speed, z: -Math.cos(c.yaw) * c.speed };
      const lead = computeTorpedoIntercept(sub, c, vel);
      if (!lead.valid) continue;
      const pShip = project(c.x, 2, c.z);
      const pLead = project(lead.x, 2, lead.z);
      if (!pLead.inFront) continue;

      if (pShip.inFront) {
        ctx.strokeStyle = 'rgba(255, 198, 92, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(pShip.x, pShip.y);
        ctx.lineTo(pLead.x, pLead.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const s = 9;
      ctx.strokeStyle = '#ffde6b';
      ctx.fillStyle = 'rgba(255, 222, 107, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pLead.x, pLead.y - s);
      ctx.lineTo(pLead.x + s, pLead.y);
      ctx.lineTo(pLead.x, pLead.y + s);
      ctx.lineTo(pLead.x - s, pLead.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffe994';
      ctx.font = '800 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`到達 ${lead.time.toFixed(1)}s`, pLead.x, pLead.y + s + 3);
    }
    ctx.restore();
    void w;
    void h;
  }

  _drawObjectiveStrip(ctx, w, snap, role, compact) {
    const alive = snap.convoy.filter((c) => c.alive && !c.escaped).length;
    const sunk = snap.convoy.filter((c) => !c.alive).length;
    const escaped = snap.convoy.filter((c) => c.escaped).length;
    const bw = compact ? Math.min(w - 170, 310) : 410;
    const bh = compact ? 30 : 34;
    const x = Math.floor((w - bw) * 0.5);
    const y = compact ? 8 : 10;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 16, 24, 0.80)';
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = 'rgba(130, 195, 235, 0.34)';
    ctx.strokeRect(x, y, bw, bh);

    ctx.font = `800 ${compact ? 10.5 : 12}px monospace`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = role === 'sub' ? '#7dffb2' : '#7ec8ff';
    ctx.fillText(role === 'sub' ? 'SUB' : 'DD', x + 10, y + bh * 0.5);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#eaf3fc';
    ctx.fillText(`航行 ${alive} ｜ 撃沈 ${sunk}/2 ｜ 脱出 ${escaped}/2`, x + bw * 0.5, y + bh * 0.5);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#a8cce0';
    ctx.fillText(fmtClock(snap.elapsed), x + bw - 10, y + bh * 0.5);
    ctx.restore();
  }

  _drawSonarScope(ctx, w, snap, role, scopeYaw, compact) {
    const size = compact ? 116 : 160;
    const x0 = w - size - 12;
    const y0 = 10;
    const cx = x0 + size * 0.5;
    const cy = y0 + size * 0.5;
    const r = size * 0.5;
    const player = role === 'sub' ? snap.sub : snap.dd;
    const range = NAVY_SONAR_MAX_RANGE;
    const toScope = (wx, wz) => ({
      sx: cx + ((wx - player.x) / range) * r,
      sy: cy + ((wz - player.z) / range) * r,
    });

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6, 22, 24, 0.88)';
    ctx.fill();
    ctx.clip();

    ctx.strokeStyle = 'rgba(92, 220, 185, 0.22)';
    ctx.lineWidth = 1;
    for (const frac of [0.33, 0.66, 1]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
    ctx.stroke();

    const escY = toScope(player.x, NAVY_CONVOY_ESCAPE_Z).sy;
    if (escY >= y0 && escY <= y0 + size) {
      ctx.strokeStyle = 'rgba(130, 210, 255, 0.45)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, escY);
      ctx.lineTo(x0 + size, escY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (role === 'sub' && player.noiseRadius > 5) {
      const nr = (player.noiseRadius / range) * r;
      ctx.strokeStyle = player.throttleNotch >= 3 ? 'rgba(255, 118, 86, 0.65)' : 'rgba(255, 212, 108, 0.48)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, nr, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const sw of snap.sonarWaves) {
      const sp = toScope(sw.x, sw.z);
      ctx.strokeStyle = 'rgba(94, 245, 216, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sp.sx, sp.sy, (sw.radius / range) * r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const passiveList = role === 'sub' ? snap.passiveForSub : snap.passiveForDd;
    for (const p of passiveList) {
      const bx = cx + Math.sin(p.bearing) * (r - 4);
      const by = cy - Math.cos(p.bearing) * (r - 4);
      ctx.strokeStyle = p.kind === 'dd' ? 'rgba(255, 120, 96, 0.9)' : (p.kind === 'convoy' ? 'rgba(255, 224, 130, 0.85)' : 'rgba(110, 240, 210, 0.9)');
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(p.bearing) * (r - 13), cy - Math.cos(p.bearing) * (r - 13));
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    for (const c of snap.convoy) {
      if (!c.alive || c.escaped) continue;
      const p = toScope(c.x, c.z);
      ctx.fillStyle = role === 'sub' ? '#ffd978' : '#7ec8ff';
      ctx.fillRect(p.sx - 3, p.sy - 3, 6, 6);
    }

    if (role === 'sub' && snap.dd.alive) {
      const p = toScope(snap.dd.x, snap.dd.z);
      ctx.fillStyle = '#ff6b5c';
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (role === 'dd') {
      for (const e of snap.sonarEchoes) {
        const layer = NAVY_DEPTH_LAYERS[e.depthLayer] || NAVY_DEPTH_LAYERS[1];
        const p = toScope(e.x, e.z);
        ctx.fillStyle = layer.color;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (snap.sub.alive && snap.sub.periscopeReady) {
        const p = toScope(snap.sub.x, snap.sub.z);
        ctx.strokeStyle = '#ff9880';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 4.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    for (const tp of snap.torpedoes) {
      const p = toScope(tp.x, tp.z);
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const lf = forwardFromYaw(scopeYaw);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + lf.x * 26, cy + lf.z * 26);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.save();
    ctx.strokeStyle = 'rgba(110, 232, 200, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawSubStatus(ctx, w, h, sub, viewMode, compact) {
    const pw = compact ? 228 : 276;
    const ph = compact ? 76 : 86;
    const y = h - ph - 12;
    ctx.save();

    // Bottom-left: Depth + Battery + Noise + Periscope-Ready status
    ctx.fillStyle = 'rgba(8, 16, 24, 0.82)';
    ctx.fillRect(12, y, pw, ph);
    ctx.strokeStyle = 'rgba(120, 210, 190, 0.36)';
    ctx.strokeRect(12, y, pw, ph);

    ctx.font = '800 11.5px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e8f5f0';
    ctx.fillText(`HP ${sub.hp}/${sub.maxHp}  ${NAVY_THROTTLE_LABELS_SUB[sub.throttleNotch]} (${sub.speed.toFixed(1)}m/s)`, 22, y + 20);

    NAVY_DEPTH_LAYERS.forEach((l, i) => {
      const bx = 22 + i * 54;
      const by = y + 28;
      ctx.fillStyle = sub.depthLayer === i ? l.color : 'rgba(255,255,255,0.10)';
      ctx.fillRect(bx, by, 48, 18);
      ctx.fillStyle = sub.depthLayer === i ? '#07141a' : '#a8c2cf';
      ctx.font = '800 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(l.short, bx + 24, by + 9);
    });

    // Depth meters & periscope indicator
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '800 10.5px monospace';
    ctx.fillStyle = sub.periscopeReady ? '#7dff9b' : '#9fb8c4';
    ctx.fillText(`${Math.round(-sub.depthY)}m ${sub.periscopeReady ? '潜望OK' : ''}`, 12 + pw - 10, y + 37);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 10.5px monospace';
    ctx.fillStyle = sub.battery < 25 ? '#ff7755' : '#8ef0c8';
    ctx.fillText(`電池 ${Math.round(sub.battery)}%`, 22, y + ph - 10);
    ctx.fillStyle = sub.noiseRadius === 0 ? '#7dffb2' : (sub.noiseRadius > 300 ? '#ff7755' : '#ffd26b');
    ctx.textAlign = 'right';
    ctx.fillText(`騒音 ${Math.round(sub.noiseRadius)}m`, 12 + pw - 10, y + ph - 10);

    // Bottom-right: Torpedoes, Spread, Decoy
    const rx = w - pw - 12;
    ctx.fillStyle = 'rgba(8, 16, 24, 0.82)';
    ctx.fillRect(rx, y, pw, ph);
    ctx.strokeStyle = 'rgba(255, 214, 110, 0.36)';
    ctx.strokeRect(rx, y, pw, ph);

    const spread = NAVY_SPREAD_MODES[sub.spreadMode];
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffe082';
    ctx.font = '800 11.5px monospace';
    ctx.fillText(`魚雷 ${sub.torpedoAmmo} ｜ 扇:${spread.short} ｜ ${viewMode === 'periscope' ? '潜望鏡' : (viewMode === 'control' ? '発令所' : '戦術図')}`, rx + 12, y + 20);

    for (let i = 0; i < 4; i++) {
      const rld = sub.tubeReloads[i];
      const bx = rx + 12 + i * 60;
      const by = y + 28;
      ctx.fillStyle = rld <= 0 ? 'rgba(255, 224, 130, 0.88)' : 'rgba(255,255,255,0.12)';
      ctx.fillRect(bx, by, 52, 18);
      ctx.fillStyle = rld <= 0 ? '#181408' : '#b8cad6';
      ctx.font = '800 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(rld <= 0 ? `管${i + 1} OK` : `${rld.toFixed(0)}s`, bx + 26, by + 9);
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 10.5px monospace';
    ctx.fillStyle = sub.decoyCooldown <= 0 && sub.decoyAmmo > 0 ? '#7cffc4' : '#9bb2c2';
    ctx.fillText(`[B/F]デコイ 残${sub.decoyAmmo}${sub.decoyCooldown > 0 ? ` (${Math.ceil(sub.decoyCooldown)}s)` : ''}`, rx + 12, y + ph - 10);
    ctx.restore();
  }

  _drawDdStatus(ctx, w, h, dd, compact) {
    const pw = compact ? 228 : 276;
    const ph = compact ? 76 : 86;
    const y = h - ph - 12;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 16, 24, 0.82)';
    ctx.fillRect(12, y, pw, ph);
    ctx.strokeStyle = 'rgba(130, 195, 240, 0.36)';
    ctx.strokeRect(12, y, pw, ph);

    ctx.font = '800 11.5px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e8f3fc';
    ctx.fillText(`HP ${dd.hp}/${dd.maxHp}  ${NAVY_THROTTLE_LABELS_DD[dd.throttleNotch]} (${dd.speed.toFixed(1)}m/s)`, 22, y + 20);

    const nf = Math.max(0, Math.min(1, dd.selfNoise));
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(22, y + 32, pw - 24, 10);
    ctx.fillStyle = nf < 0.35 ? '#66e393' : (nf < 0.7 ? '#ffd24d' : '#ff6b5c');
    ctx.fillRect(22, y + 32, (pw - 24) * nf, 10);

    ctx.font = '700 10.5px monospace';
    ctx.fillStyle = nf < 0.35 ? '#8effb7' : '#d2e2ee';
    ctx.fillText(`自艦騒音 ${Math.round(nf * 100)}%（減速で聴音強化）`, 22, y + ph - 10);

    const rx = w - pw - 12;
    ctx.fillStyle = 'rgba(8, 16, 24, 0.82)';
    ctx.fillRect(rx, y, pw, ph);
    ctx.strokeStyle = 'rgba(120, 220, 210, 0.36)';
    ctx.strokeRect(rx, y, pw, ph);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#b9e2ff';
    ctx.font = '800 11.5px monospace';
    ctx.fillText(`爆雷設定深度 [LB/RB]`, rx + 12, y + 20);

    NAVY_DEPTH_LAYERS.forEach((l, i) => {
      const bx = rx + 12 + i * 60;
      const by = y + 28;
      ctx.fillStyle = dd.chargeDepthLayer === i ? l.color : 'rgba(255,255,255,0.10)';
      ctx.fillRect(bx, by, 52, 18);
      ctx.fillStyle = dd.chargeDepthLayer === i ? '#07141a' : '#a8c2cf';
      ctx.font = '800 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(l.short, bx + 26, by + 9);
    });

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 10.5px monospace';
    ctx.fillStyle = dd.sonarCooldown <= 0 ? '#6effdc' : '#a6becf';
    ctx.fillText(`[B/F]ソナー ${dd.sonarCooldown <= 0 ? 'READY' : `${Math.ceil(dd.sonarCooldown)}s`}`, rx + 12, y + ph - 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = dd.smokeCharges > 0 && dd.smokeCooldown <= 0 ? '#dfe8f0' : '#95a8b8';
    ctx.fillText(`[X/C]煙幕 ${dd.smokeCharges}`, rx + pw - 12, y + ph - 10);
    ctx.restore();
  }
}
