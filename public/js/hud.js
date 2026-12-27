// 2D Canvas HUD: WW2 reflector gunsight, Simple HUD, heading-up radar minimap, IFF & server rules
import { getAircraftSpec } from '../shared/aircraftTypes.js';
import { ISLANDS, SEAPLANE_ZONES, ZONE_BOUNDARY_RADIUS } from '../shared/terrainMath.js';

const AMBER = 'rgba(255, 190, 72, 0.9)';
const HUD_GREEN = 'rgba(130, 255, 165, 0.88)';
const HUD_WARN = 'rgba(255, 92, 68, 0.95)';
const HUD_BG = 'rgba(8, 14, 20, 0.54)';

export class FlightHud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1;
    this.height = 1;
    this.resize();
  }

  resize(width = null, height = null) {
    const vv = window.visualViewport;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(width || vv?.width || window.innerWidth));
    const h = Math.max(1, Math.floor(height || vv?.height || window.innerHeight));
    const targetW = Math.floor(w * dpr);
    const targetH = Math.floor(h * dpr);
    if (this.width === w && this.height === h && this.canvas.width === targetW && this.canvas.height === targetH) {
      return;
    }
    this.width = w;
    this.height = h;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  clear() {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  draw(opts) {
    this.clear();
    this.drawPane({ x: 0, y: 0, w: this.width, h: this.height }, opts);
  }

  drawSplitDividers(viewports) {
    if (!viewports || viewports.length <= 1) return;
    const ctx = this.ctx;
    ctx.save();
    for (const vp of viewports) {
      if (vp.x > 0) {
        ctx.fillStyle = 'rgba(10, 16, 22, 0.92)';
        ctx.fillRect(vp.x - 1.5, vp.y, 3, vp.h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(vp.x - 0.5, vp.y, 1, vp.h);
      }
      if (vp.y > 0) {
        ctx.fillStyle = 'rgba(10, 16, 22, 0.92)';
        ctx.fillRect(vp.x, vp.y - 1.5, vp.w, 3);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(vp.x, vp.y - 0.5, vp.w, 1);
      }
    }
    ctx.restore();
  }

  drawPane(viewport, {
    self,
    aircraft,
    contacts,
    teams,
    match,
    mode,
    objectiveInfo,
    modeToast,
    rules,
    viewMode,
    simpleHud,
    gunsightScreen,
    leadScreen,
    primaryEnemyId,
    diag,
    ai,
    playerId,
    isSpectator,
    paneLabel,
    isSplit,
    touchLayout,
    topToolbarClear,
    pingMs,
    hitMarkerTimer,
    startSeq,
    finishOverlay,
  }) {
    if (!self) return;
    const ctx = this.ctx;
    const w = viewport.w;
    const h = viewport.h;
    const compact = w < 1050 || h < 640;
    const uiScale = Math.max(0.74, Math.min(1, w / 1120, h / 720));
    const reticleScale = Math.max(0.84, uiScale);

    const r = rules || {};
    const effectiveAssist = r.allowAssist !== false;
    const effectiveLead = effectiveAssist && r.allowLeadMarker !== false;
    const effectiveSimpleHud = Boolean(simpleHud) && r.allowSimpleHud !== false;
    const effectiveRadar = r.allowRadar !== false;
    const effectiveGloc = r.enableGloc !== false;

    ctx.save();
    ctx.beginPath();
    ctx.rect(viewport.x, viewport.y, w, h);
    ctx.clip();
    ctx.translate(viewport.x, viewport.y);

    // Per-pane G-load blackout / redout vignette (rendered in both G-LOC ON and OFF modes)
    const glocActive = (self.glocTimer || 0) > 0;
    if (self.alive && (self.blackout > 0.03 || self.redout > 0.03 || glocActive)) {
      const rOuter = Math.hypot(w, h) * 0.58;
      const g = ctx.createRadialGradient(w / 2, h / 2, rOuter * 0.22, w / 2, h / 2, rOuter);
      const useRed = self.redout > self.blackout;
      if (!useRed) {
        const base = glocActive ? Math.max(0.90, self.blackout || 0) : (self.blackout || 0);
        const a = Math.min(0.96, base * 0.96);
        g.addColorStop(0, `rgba(0,0,0,${a * (glocActive ? 0.72 : 0.45)})`);
        g.addColorStop(1, `rgba(0,0,0,${a})`);
      } else {
        const base = glocActive ? Math.max(0.88, self.redout || 0) : (self.redout || 0);
        const a = Math.min(0.90, base * 0.90);
        g.addColorStop(0, `rgba(160,10,10,${a * (glocActive ? 0.58 : 0.30)})`);
        g.addColorStop(1, `rgba(160,0,0,${a})`);
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    if (!self.alive) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff6b57';
      ctx.font = `bold ${Math.round(32 * uiScale)}px sans-serif`;
      const isPara = self.downedState === 'parachute';
      ctx.fillText(
        isPara ? '撃墜された — パラシュート脱出 / BAILED OUT' : '撃墜された / SHOT DOWN',
        w / 2,
        h * 0.26
      );
      ctx.fillStyle = '#eef4fa';
      ctx.font = `${Math.round(18 * uiScale)}px monospace`;
      ctx.fillText(`RESPAWN IN ${self.respawnTimer.toFixed(1)}s`, w / 2, h * 0.26 + 34 * uiScale);
      ctx.fillStyle = 'rgba(220, 236, 248, 0.85)';
      ctx.font = `${Math.round(13 * uiScale)}px monospace`;
      ctx.fillText('[R / Start] 即リスポーン', w / 2, h * 0.26 + 58 * uiScale);
      this._drawScoreBar(ctx, self, teams, playerId, ai, isSpectator, pingMs, uiScale, paneLabel, match, mode);
      this._drawFinishOverlay(ctx, w, h, uiScale, finishOverlay);
      ctx.restore();
      return;
    }

    if (self.rtbMode) {
      const boxW = Math.round(360 * uiScale);
      const boxH = Math.round(78 * uiScale);
      const bx = (w - boxW) / 2;
      const by = Math.round(54 * uiScale);
      const phaseMap = {
        approach: '滑走路へ帰還中',
        final: '着陸アプローチ',
        rollout: '減速停止中',
        repairing: `修復・再補給中 ${Math.round((self.hp / Math.max(1, self.maxHp)) * 100)}%`,
      };
      ctx.fillStyle = 'rgba(8, 16, 24, 0.72)';
      ctx.strokeStyle = 'rgba(255, 190, 72, 0.8)';
      ctx.lineWidth = 1.6;
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.textAlign = 'center';
      ctx.fillStyle = AMBER;
      ctx.font = `bold ${Math.round(16 * uiScale)}px sans-serif`;
      ctx.fillText('AUTO-LANDING (RTB) — 自動着陸で帰還中（修理して再開）', w / 2, by + 24 * uiScale);
      ctx.fillStyle = '#eef4fa';
      ctx.font = `bold ${Math.round(14 * uiScale)}px monospace`;
      ctx.fillText(phaseMap[self.rtbPhase] || '帰還中', w / 2, by + 46 * uiScale);
      ctx.fillStyle = 'rgba(210, 228, 240, 0.82)';
      ctx.font = `${Math.round(11 * uiScale)}px monospace`;
      ctx.fillText('[R / Start] 即リスポーン', w / 2, by + 66 * uiScale);
    }

    // --- WW2 Reflector Gunsight (per-aircraft optical reticle) ---
    const gx = viewMode === 'cockpit' && gunsightScreen ? gunsightScreen.x : w / 2;
    const gy = viewMode === 'cockpit' && gunsightScreen ? gunsightScreen.y : h / 2;
    if (gx > -100 && gx < w + 100 && gy > -100 && gy < h + 100) {
      this._drawGunsight(ctx, gx, gy, hitMarkerTimer > 0, self.aircraftType, reticleScale);
    }

    // --- Multi-Contact IFF Markers (Blue allies / Red enemies / Primary lead pipper) ---
    if (effectiveAssist && contacts && contacts.length > 0) {
      for (const c of contacts) {
        this._drawContactMarker(ctx, w, h, c, c.isPrimary && effectiveLead ? leadScreen : null);
      }
    }

    // --- Compass Tape (Top Center, hidden only if pane is very narrow) ---
    if (w >= 460) {
      this._drawCompass(ctx, w, self.headingDeg, isSpectator && !isSplit, uiScale);
    }

    // --- Team Score Bar (Top Left) ---
    this._drawScoreBar(ctx, self, teams, playerId, ai, isSpectator, pingMs, uiScale, paneLabel, match, mode);

    // --- Heading-Up Tactical Radar Minimap (Top Right; placed LEFT of Throttle HUD on mobile) ---
    let radarRadius = 0;
    const clearTop = h < 460 ? Math.min(topToolbarClear ?? 10, 34) : (topToolbarClear ?? (isSplit ? 40 : 10));
    const mobileScale = touchLayout
      ? Math.max(0.62, Math.min(0.84, w / 920, h / 460))
      : 1;
    const radarRightOffset = touchLayout && effectiveSimpleHud ? Math.round(228 * mobileScale + 22) : 10;
    if (effectiveRadar && aircraft && aircraft.length > 0 && w >= 360 && h >= 240) {
      radarRadius = this._drawRadar(ctx, w, h, self, aircraft, primaryEnemyId, clearTop, mode, radarRightOffset);
    }

    // --- Game Mode Status, Objective Marker & Toast ---
    if (mode && mode.id !== 'dogfight') {
      this._lastAircraftList = aircraft;
      this._drawModeOverlay(ctx, w, h, self, mode, objectiveInfo, uiScale, modeToast, effectiveLead);
    }

    // --- Simple High-Legibility HUD (sole numeric HUD; hidden when disabled) ---
    if (effectiveSimpleHud) {
      const hudInfiniteAmmo = Boolean(r.enableInfiniteAmmo) || Boolean(mode?.id === 'king_hunt' && mode.kingId === self.id);
      this._drawSimpleHud(ctx, w, h, self, Boolean(touchLayout), radarRadius, hudInfiniteAmmo, clearTop);
    }

    // --- Warnings ---
    this._drawWarnings(ctx, w, h, self, uiScale, effectiveGloc);

    // --- Runway start countdown & GO FIGHT overlay ---
    this._drawStartSequenceOverlay(ctx, w, h, uiScale, startSeq);

    // --- Cinematic finish pause vignette & callout ---
    this._drawFinishOverlay(ctx, w, h, uiScale, finishOverlay);

    ctx.restore();
  }

  _drawStartSequenceOverlay(ctx, w, h, uiScale, startSeq) {
    if (!startSeq) return;
    const holdSec = startSeq.holdSec || 0;
    const safeSec = startSeq.safeSec || 0;
    const goFightSec = startSeq.goFightSec || 0;
    if (holdSec <= 0 && safeSec <= 0 && goFightSec <= 0) return;

    if (holdSec > 0) {
      const label = holdSec > 3.0 ? 'READY' : String(Math.ceil(holdSec));
      const frac = holdSec <= 3.0 ? (holdSec - Math.floor(holdSec)) : 0.5;
      const pulse = 1 + (holdSec <= 3.0 ? Math.max(0, frac - 0.5) * 0.28 : 0);
      ctx.save();
      ctx.translate(w / 2, h * 0.34);
      ctx.scale(uiScale * pulse, uiScale * pulse);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = holdSec > 3.0 ? '900 52px sans-serif' : '900 84px sans-serif';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillText(label, 3, 4);
      ctx.fillStyle = holdSec > 3.0 ? '#e8f1fa' : (Math.ceil(holdSec) === 1 ? '#ff9800' : '#ffe082');
      ctx.fillText(label, 0, 0);
      ctx.font = 'bold 16px sans-serif';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillText('ブレーキホールド中 — 離陸待機', 1.5, 55);
      ctx.fillStyle = '#d7e6f5';
      ctx.fillText('ブレーキホールド中 — 離陸待機', 0, 54);
      ctx.restore();
      return;
    }

    if (safeSec > 0) {
      if (safeSec > 28.8) {
        const a = Math.min(1, (safeSec - 28.8) / 0.5);
        ctx.save();
        ctx.translate(w / 2, h * 0.34);
        ctx.scale(uiScale, uiScale);
        ctx.globalAlpha = a;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 58px sans-serif';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillText('TAKEOFF!', 3, 4);
        ctx.fillStyle = '#6bffa8';
        ctx.fillText('TAKEOFF!', 0, 0);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(w / 2, Math.round(92 * uiScale));
      ctx.scale(uiScale, uiScale);
      const pillW = 236;
      ctx.fillStyle = 'rgba(8, 16, 24, 0.78)';
      ctx.fillRect(-pillW / 2, -13, pillW, 26);
      ctx.strokeStyle = 'rgba(107, 255, 168, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-pillW / 2, -13, pillW, 26);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 12px monospace';
      ctx.fillStyle = '#9dffca';
      ctx.fillText(`セーフティ・オン  戦闘開始まで ${Math.ceil(safeSec)}s`, 0, 0);
      ctx.restore();
      return;
    }

    if (goFightSec > 0) {
      const a = Math.min(1, goFightSec / 0.65);
      ctx.save();
      ctx.translate(w / 2, h * 0.34);
      ctx.scale(uiScale, uiScale);
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 68px sans-serif';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.60)';
      ctx.fillText('GO FIGHT!', 3, 4);
      ctx.fillStyle = '#ffd24d';
      ctx.fillText('GO FIGHT!', 0, 0);
      ctx.font = 'bold 18px sans-serif';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillText('戦闘開始！', 1.5, 48);
      ctx.fillStyle = '#fff1b8';
      ctx.fillText('戦闘開始！', 0, 47);
      ctx.restore();
    }
  }

  _drawFinishOverlay(ctx, w, h, uiScale, finishOverlay) {
    if (!finishOverlay || !(finishOverlay.progress > 0)) return;
    const p = Math.max(0, Math.min(1, finishOverlay.progress));
    const rOuter = Math.hypot(w, h) * 0.62;
    const g = ctx.createRadialGradient(w / 2, h / 2, rOuter * 0.14, w / 2, h / 2, rOuter);
    const a = Math.min(0.78, p * 0.78);
    g.addColorStop(0, `rgba(6, 11, 16, ${a * 0.35})`);
    g.addColorStop(1, `rgba(4, 8, 12, ${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    if (!finishOverlay.showingResult) {
      const reason = finishOverlay.endReason;
      const callout = reason === 'time'
        ? 'TIME UP!'
        : reason === 'host_ended'
          ? 'GAME SET!'
          : reason === 'boss_defeated'
            ? 'MISSION CLEAR!'
            : reason === 'balloons_cleared'
              ? 'ALL CLEARED!'
              : reason === 'landing_complete'
                ? 'FINISH!'
                : 'MATCH SET!';
      const textAlpha = Math.min(1, p * 3.0);
      const popScale = 1 + 0.08 * (1 - p);
      ctx.save();
      ctx.translate(w / 2, h * 0.46);
      ctx.scale(uiScale * popScale, uiScale * popScale);
      ctx.globalAlpha = textAlpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 58px sans-serif';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillText(callout, 3, 4);
      ctx.fillStyle = '#ffe082';
      ctx.fillText(callout, 0, 0);
      ctx.restore();
    }
  }

  _drawGunsight(ctx, x, y, showHit, aircraftType = 'mustang', reticleScale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(reticleScale, reticleScale);

    if (aircraftType === 'zero') {
      // IJN Type 98: pale gold, delicate thin graduated crosshair + concentric double range rings
      const col = 'rgba(248, 224, 148, 0.92)';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.25;

      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.stroke();

      // Delicate full crosshair with small center gap
      ctx.beginPath();
      ctx.moveTo(-54, 0); ctx.lineTo(-6, 0);
      ctx.moveTo(6, 0); ctx.lineTo(54, 0);
      ctx.moveTo(0, -54); ctx.lineTo(0, -6);
      ctx.moveTo(0, 6); ctx.lineTo(0, 54);
      ctx.stroke();

      // Range graduation ticks
      for (const d of [14, 30, 38]) {
        ctx.beginPath();
        ctx.moveTo(-d, -3); ctx.lineTo(-d, 3);
        ctx.moveTo(d, -3); ctx.lineTo(d, 3);
        ctx.moveTo(-3, -d); ctx.lineTo(3, -d);
        ctx.moveTo(-3, d); ctx.lineTo(3, d);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (aircraftType === 'spitfire') {
      // RAF Mk.II: orange-red, center dot + open British cross + range ring
      const col = 'rgba(255, 118, 62, 0.92)';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.6;

      ctx.beginPath();
      ctx.arc(0, 0, 36, 0, Math.PI * 2);
      ctx.stroke();

      // Open British cross ticks
      ctx.beginPath();
      ctx.moveTo(14, 0); ctx.lineTo(50, 0);
      ctx.moveTo(-14, 0); ctx.lineTo(-50, 0);
      ctx.moveTo(0, 14); ctx.lineTo(0, 48);
      ctx.moveTo(0, -14); ctx.lineTo(0, -48);
      ctx.stroke();

      // Inner stadia ticks along horizontal axis
      ctx.beginPath();
      ctx.moveTo(-22, -4); ctx.lineTo(-22, 4);
      ctx.moveTo(22, -4); ctx.lineTo(22, 4);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (aircraftType === 'fw190' || aircraftType === 'bf109' || aircraftType === 'me263') {
      // Luftwaffe Revi 16B: vivid amber, crisp German ring + horizontal & downward crosshair (open top half)
      const col = 'rgba(255, 178, 38, 0.95)';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 2.1;

      ctx.beginPath();
      ctx.arc(0, 0, 38, 0, Math.PI * 2);
      ctx.stroke();

      // Horizontal & downward crosshair only (top half stays completely clear)
      ctx.beginPath();
      ctx.moveTo(-52, 0); ctx.lineTo(-10, 0);
      ctx.moveTo(10, 0); ctx.lineTo(52, 0);
      ctx.moveTo(0, 10); ctx.lineTo(0, 56);
      ctx.stroke();

      // German lower range ticks & horizontal range markers
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-22, -3); ctx.lineTo(-22, 3);
      ctx.moveTo(22, -3); ctx.lineTo(22, 3);
      ctx.moveTo(-6, 18); ctx.lineTo(6, 18);
      ctx.moveTo(-4, 28); ctx.lineTo(4, 28);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (aircraftType === 'p38') {
      // USAAF N-3B (P-38L): bright amber ring, crisp horizontal mil-stadia ticks, short vertical bars
      const col = 'rgba(255, 196, 68, 0.94)';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.6;

      ctx.beginPath();
      ctx.arc(0, 0, 40, 0, Math.PI * 2);
      ctx.stroke();

      // Horizontal mil-stadia bars
      ctx.beginPath();
      ctx.moveTo(-54, 0); ctx.lineTo(-10, 0);
      ctx.moveTo(10, 0); ctx.lineTo(54, 0);
      ctx.moveTo(0, -28); ctx.lineTo(0, -10);
      ctx.moveTo(0, 10); ctx.lineTo(0, 28);
      ctx.stroke();

      for (const tx of [-28, -16, 16, 28]) {
        ctx.beginPath();
        ctx.moveTo(tx, -5); ctx.lineTo(tx, 5);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (aircraftType === 'shinden') {
      // Late-war IJN Type 4 (Shinden): warm gold-amber heavy 30mm cannon dual rings + bold lead brackets
      const col = 'rgba(255, 206, 96, 0.95)';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.7;

      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 46, 0, Math.PI * 2);
      ctx.stroke();

      // Bold 30mm lead brackets at 3 / 6 / 9 o'clock
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-56, 0); ctx.lineTo(-30, 0);
      ctx.moveTo(30, 0); ctx.lineTo(56, 0);
      ctx.moveTo(0, 30); ctx.lineTo(0, 56);
      ctx.stroke();

      // Fine inner ticks
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-14, -3); ctx.lineTo(-14, 3);
      ctx.moveTo(14, -3); ctx.lineTo(14, 3);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (aircraftType === 'savoia') {
      // Vintage ivory-gold ring-and-bead sight
      const col = 'rgba(248, 232, 178, 0.92)';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-44, 0); ctx.lineTo(-10, 0);
      ctx.moveTo(10, 0); ctx.lineTo(44, 0);
      ctx.moveTo(0, 10); ctx.lineTo(0, 42);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (aircraftType === 'curtiss') {
      // Pale-amber Aldis optical circle + fine crosshair
      const col = 'rgba(255, 214, 120, 0.90)';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, 36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-46, 0); ctx.lineTo(-6, 0);
      ctx.moveTo(6, 0); ctx.lineTo(46, 0);
      ctx.moveTo(0, -46); ctx.lineTo(0, -6);
      ctx.moveTo(0, 6); ctx.lineTo(0, 46);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 2.0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // USAAF K-14 (Mustang): amber, center dot + 6 outer gyro diamond dots + thin ring + crosshair ticks
      ctx.strokeStyle = AMBER;
      ctx.fillStyle = AMBER;
      ctx.lineWidth = 1.4;

      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.stroke();

      // 6 gyro diamond dots around the center pipper
      const gyroR = 30;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const dx = Math.cos(a) * gyroR;
        const dy = Math.sin(a) * gyroR;
        ctx.beginPath();
        ctx.moveTo(dx, dy - 3.2);
        ctx.lineTo(dx + 3.2, dy);
        ctx.lineTo(dx, dy + 3.2);
        ctx.lineTo(dx - 3.2, dy);
        ctx.closePath();
        ctx.fill();
      }

      // Thin outer cardinal ticks
      ctx.beginPath();
      ctx.moveTo(18, 0); ctx.lineTo(52, 0);
      ctx.moveTo(-18, 0); ctx.lineTo(-52, 0);
      ctx.moveTo(0, 18); ctx.lineTo(0, 52);
      ctx.moveTo(0, -18); ctx.lineTo(0, -52);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (showHit) {
      ctx.strokeStyle = '#ff5252';
      ctx.lineWidth = 2.4;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(sx * 7, sy * 7);
          ctx.lineTo(sx * 16, sy * 16);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  _drawLeadPipper(ctx, sx, sy, lx, ly, inEffectiveRange, radius = 10) {
    ctx.save();
    if (inEffectiveRange) {
      ctx.strokeStyle = 'rgba(255, 210, 64, 0.96)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(lx, ly, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 210, 64, 0.96)';
      ctx.beginPath();
      ctx.arc(lx, ly, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 210, 64, 0.78)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(lx, ly);
      ctx.setLineDash([4, 4]);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(220, 232, 245, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(lx, ly, Math.max(4, radius - 1.5), 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(220, 232, 245, 0.32)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(lx, ly);
      ctx.setLineDash([4, 4]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawContactMarker(ctx, w, h, contact, leadScreen) {
    const { screen, dist, isFriendly, isPrimary, isKing, name } = contact;
    if (!screen) return;

    const onScreen = screen.inFront && screen.x >= 20 && screen.x <= w - 20 && screen.y >= 20 && screen.y <= h - 20;

    if (onScreen) {
      ctx.save();
      if (isKing) {
        // Radiant gold double-diamond crown reticle for the King
        const rOuter = 24;
        const rInner = 16;
        ctx.strokeStyle = 'rgba(255, 212, 72, 0.98)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(screen.x, screen.y - rOuter);
        ctx.lineTo(screen.x + rOuter, screen.y);
        ctx.lineTo(screen.x, screen.y + rOuter);
        ctx.lineTo(screen.x - rOuter, screen.y);
        ctx.closePath();
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 240, 160, 0.92)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(screen.x, screen.y - rInner);
        ctx.lineTo(screen.x + rInner, screen.y);
        ctx.lineTo(screen.x, screen.y + rInner);
        ctx.lineTo(screen.x - rInner, screen.y);
        ctx.closePath();
        ctx.stroke();

        // Crisp drawn crown glyph above diamond
        const cy = screen.y - rOuter - 5;
        ctx.fillStyle = '#ffd24d';
        ctx.beginPath();
        ctx.moveTo(screen.x - 8, cy);
        ctx.lineTo(screen.x - 9, cy - 8);
        ctx.lineTo(screen.x - 3, cy - 4);
        ctx.lineTo(screen.x, cy - 10);
        ctx.lineTo(screen.x + 3, cy - 4);
        ctx.lineTo(screen.x + 9, cy - 8);
        ctx.lineTo(screen.x + 8, cy);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffe680';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`👑 ACE ${name} ${dist}m`, screen.x, cy - 14);

        if (isPrimary && leadScreen && leadScreen.inFront && dist < 650) {
          this._drawLeadPipper(ctx, screen.x, screen.y, leadScreen.x, leadScreen.y, dist <= 400, 11);
        }
      } else if (isFriendly) {
        // Blue diamond for teammates (prevents friendly confusion in dogfights)
        ctx.strokeStyle = 'rgba(92, 185, 255, 0.9)';
        ctx.lineWidth = 1.6;
        const r = 11;
        ctx.beginPath();
        ctx.moveTo(screen.x, screen.y - r);
        ctx.lineTo(screen.x + r, screen.y);
        ctx.lineTo(screen.x, screen.y + r);
        ctx.lineTo(screen.x - r, screen.y);
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = 'rgba(130, 205, 255, 0.92)';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${name} ${dist}m`, screen.x, screen.y - r - 5);
      } else {
        // Red box for enemies
        ctx.strokeStyle = isPrimary ? 'rgba(255, 92, 92, 0.95)' : 'rgba(255, 110, 90, 0.65)';
        ctx.lineWidth = isPrimary ? 1.8 : 1.2;
        const r = isPrimary ? 18 : 13;
        ctx.strokeRect(screen.x - r, screen.y - r, r * 2, r * 2);
        ctx.fillStyle = 'rgba(255, 138, 128, 0.95)';
        ctx.font = isPrimary ? '12px monospace' : '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${isPrimary ? '[TGT] ' : ''}${name} ${dist}m`, screen.x, screen.y - r - 6);

        if (isPrimary && leadScreen && leadScreen.inFront && dist < 650) {
          this._drawLeadPipper(ctx, screen.x, screen.y, leadScreen.x, leadScreen.y, dist <= 400, 10);
        }
      }
      ctx.restore();
    } else if (isKing || (!isFriendly && isPrimary)) {
      // Off-screen directional arrow: bold golden arrow always shown for King, red arrow for primary enemy
      let vx = screen.x - w / 2;
      let vy = screen.y - h / 2;
      if (!screen.inFront) {
        vx = -vx;
        vy = -vy;
      }
      const len = Math.hypot(vx, vy) || 1;
      const nx = vx / len;
      const ny = vy / len;
      const ax = w / 2 + nx * Math.min(w * 0.38, 320);
      const ay = h / 2 + ny * Math.min(h * 0.38, 220);

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(Math.atan2(ny, nx));
      ctx.fillStyle = isKing ? '#ffd24d' : 'rgba(255, 85, 85, 0.9)';
      ctx.beginPath();
      ctx.moveTo(isKing ? 18 : 14, 0);
      ctx.lineTo(isKing ? -10 : -8, isKing ? -10 : -8);
      ctx.lineTo(-4, 0);
      ctx.lineTo(isKing ? -10 : -8, isKing ? 10 : 8);
      ctx.closePath();
      ctx.fill();
      if (isKing) {
        ctx.strokeStyle = 'rgba(120, 72, 0, 0.9)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
      if (isKing) {
        ctx.save();
        ctx.fillStyle = '#ffe680';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`👑 ACE ${dist}m`, ax, ay + 20);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(255, 160, 150, 0.92)';
        ctx.font = '11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${dist}m`, ax, ay + 20);
      }
    }
  }

  _drawCompass(ctx, w, headingDeg, isSpectator, uiScale = 1) {
    const cx = w / 2;
    const y = 22 * uiScale + 4;
    ctx.save();
    ctx.translate(cx, y);
    ctx.scale(uiScale, uiScale);
    const boxW = w < 780 ? 132 : 200;
    ctx.fillStyle = HUD_BG;
    ctx.fillRect(-boxW / 2, -14, boxW, 24);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.strokeRect(-boxW / 2, -14, boxW, 24);

    ctx.textAlign = 'center';
    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = HUD_GREEN;
    ctx.fillText(`HDG ${String(headingDeg).padStart(3, '0')}°`, 0, 3);

    if (isSpectator) {
      ctx.fillStyle = '#ffe082';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('SPECTATOR MODE  [Tab: 次の機体]', 0, 28);
    }
    ctx.restore();
  }

  _drawScoreBar(ctx, self, teams, playerId, ai, isSpectator, pingMs, uiScale = 1, paneLabel = '', match = null, mode = null) {
    ctx.save();
    ctx.translate(12, 10);
    ctx.scale(uiScale, uiScale);
    const hasMatchInfo = Boolean(match && (match.remainingSec != null || (match.killLimit || 0) > 0));
    const boxW = hasMatchInfo ? 304 : 268;
    ctx.fillStyle = HUD_BG;
    ctx.fillRect(0, 0, boxW, 52);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.strokeRect(0, 0, boxW, 52);

    ctx.textAlign = 'left';
    ctx.font = 'bold 12.5px monospace';
    if (mode && mode.id !== 'dogfight') {
      ctx.fillStyle = '#ffd24d';
      ctx.fillText(mode.shortName || mode.id.toUpperCase(), 10, 20);
    } else {
      const blueScore = teams?.blue ?? 0;
      const redScore = teams?.red ?? 0;
      ctx.fillStyle = '#5cb3ff';
      ctx.fillText(`BLUE ${blueScore}`, 10, 20);
      ctx.fillStyle = '#cfd8e3';
      ctx.fillText('vs', 76, 20);
      ctx.fillStyle = '#ff6b6b';
      ctx.fillText(`RED ${redScore}`, 100, 20);
    }

    if (hasMatchInfo) {
      ctx.textAlign = 'right';
      ctx.font = 'bold 12px monospace';
      const parts = [];
      let color = '#e6eef5';
      if (match.remainingSec != null) {
        const sec = Math.max(0, match.remainingSec);
        const mm = String(Math.floor(sec / 60)).padStart(2, '0');
        const ss = String(sec % 60).padStart(2, '0');
        parts.push(`${mm}:${ss}`);
        if (sec <= 15) color = '#ff5c5c';
        else if (sec <= 60) color = '#ffbe42';
      }
      if ((match.killLimit || 0) > 0) {
        parts.push(`目標${match.killLimit}`);
      }
      ctx.fillStyle = color;
      ctx.fillText(parts.join(' '), boxW - 10, 20);
    } else if (typeof pingMs === 'number' && pingMs >= 0) {
      ctx.textAlign = 'right';
      ctx.font = '11px monospace';
      ctx.fillStyle = pingMs > 80 ? '#f5b942' : '#9be8b8';
      ctx.fillText(`${pingMs}ms`, boxW - 10, 20);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = (self.team || self.colorScheme) === 'red' ? '#ff918d' : '#8ecbff';
    const aiBadge = ai?.[self.id] ? ' [AI]' : '';
    const roleTag = paneLabel || (isSpectator ? 'CAM' : `P${playerId}`);
    ctx.font = 'bold 11.5px monospace';
    if (mode && (mode.id === 'balloon' || mode.id === 'balloon_low')) {
      const ps = mode.players?.[self.id];
      ctx.fillText(`${roleTag} ${self.name}${aiBadge}  ${ps?.popped ?? 0}個`, 10, 40);
    } else if (mode && mode.id === 'king_hunt') {
      const ps = mode.players?.[self.id];
      ctx.fillText(`${roleTag} ${self.name}${aiBadge}  👑${(ps?.kingTime ?? 0).toFixed(1)}s`, 10, 40);
    } else if (mode && mode.id === 'boss_b29') {
      const ps = mode.players?.[self.id];
      ctx.fillText(`${roleTag} ${self.name}${aiBadge}  与ダメ:${ps?.bossDamage ?? 0}`, 10, 40);
    } else if (mode && mode.id !== 'dogfight' && mode.id !== 'deathmatch') {
      const ps = mode.players?.[self.id];
      ctx.fillText(`${roleTag} ${self.name}${aiBadge}  PT:${ps?.score ?? 0}`, 10, 40);
    } else {
      ctx.fillText(`${roleTag} ${self.name}${aiBadge}  K:${self.kills} D:${self.deaths}`, 10, 40);
    }
    ctx.restore();
  }

  _drawModeOverlay(ctx, w, h, self, mode, objectiveInfo, uiScale = 1, modeToast = null, allowLead = true) {
    const ps = mode.players?.[self.id];
    let statusText = '';
    if (mode.id === 'boss_b29') {
      const bossList = Array.isArray(mode.bosses) ? mode.bosses : (mode.boss ? [mode.boss] : []);
      if (bossList.length > 0) {
        const aliveCount = bossList.filter((b) => b.alive).length;
        const totalHp = bossList.reduce((s, b) => s + Math.max(0, b.hp || 0), 0);
        const totalMaxHp = Math.max(1, bossList.reduce((s, b) => s + Math.max(1, b.maxHp || 1), 0));
        const ratio = Math.max(0, Math.min(1, totalHp / totalMaxHp));
        const barW = 312;
        const barH = 12;
        const isSingle = bossList.length === 1;
        const boxH = isSingle ? 42 : 56;
        ctx.save();
        ctx.translate(w / 2, Math.round(48 * uiScale + 14));
        ctx.scale(uiScale, uiScale);
        ctx.fillStyle = 'rgba(8, 14, 22, 0.80)';
        ctx.fillRect(-barW / 2 - 8, -18, barW + 16, boxH);
        ctx.strokeStyle = 'rgba(212, 224, 236, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(-barW / 2 - 8, -18, barW + 16, boxH);

        ctx.fillStyle = '#e8eef5';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(isSingle ? 'B-29 SUPERFORTRESS' : `B-29 編隊  残 ${aliveCount}/${bossList.length}機`, -barW / 2, -6);
        ctx.textAlign = 'right';
        ctx.fillStyle = ratio > 0.35 ? '#ffd5c2' : '#ff6b5c';
        ctx.fillText(`HP ${totalHp} / ${totalMaxHp}`, barW / 2, -6);

        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(-barW / 2, 0, barW, barH);
        const grad = ctx.createLinearGradient(-barW / 2, 0, barW / 2, 0);
        grad.addColorStop(0, '#e53935');
        grad.addColorStop(1, '#ffb300');
        ctx.fillStyle = grad;
        ctx.fillRect(-barW / 2, 0, barW * ratio, barH);

        if (!isSingle) {
          // Individual bomber mini-bars for multi-bomber formations
          const segGap = 6;
          const segW = (barW - segGap * (bossList.length - 1)) / bossList.length;
          bossList.forEach((b, idx) => {
            const sx = -barW / 2 + idx * (segW + segGap);
            const br = b.alive ? Math.max(0, Math.min(1, (b.hp || 0) / Math.max(1, b.maxHp || 1))) : 0;
            ctx.fillStyle = 'rgba(255,255,255,0.12)';
            ctx.fillRect(sx, 20, segW, 6);
            if (br > 0) {
              ctx.fillStyle = br > 0.45 ? '#ffa726' : '#ff5252';
              ctx.fillRect(sx, 20, segW * br, 6);
            }
            ctx.fillStyle = b.alive ? (b.isFlagship ? '#ffe082' : '#cfdbe6') : '#6e7b88';
            ctx.font = 'bold 9px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`#${b.id ?? idx + 1}${b.isFlagship ? '★' : ''}${b.alive ? '' : '✕'}`, sx + segW / 2, 34);
          });
        }
        ctx.restore();
      }
      statusText = '';
    } else if ((mode.id === 'balloon' || mode.id === 'balloon_low') && ps) {
      const topPopped = Math.max(0, ...Object.values(mode.players || {}).map((p) => p.popped || 0));
      const totalB = mode.balloonsTotal ?? (mode.balloons?.length || 20);
      const remB = mode.balloonsRemaining ?? (mode.balloons || []).filter((b) => b.a).length;
      statusText = `残風船 ${remB}/${totalB}  |  自分 ${ps.popped ?? 0}個  |  TOP ${topPopped}個`;
    } else if (mode.id === 'king_hunt' && ps) {
      const topTime = Math.max(0, ...Object.values(mode.players || {}).map((p) => p.kingTime || 0));
      if (self.id === mode.kingId) {
        statusText = `👑 YOU ARE ACE!  ${(ps.kingTime ?? 0).toFixed(1)}s  [弾数∞]`;
      } else if (mode.kingId == null) {
        statusText = `👑 ACE不在（最初の撃墜で獲得！）  |  自分 ${(ps.kingTime ?? 0).toFixed(1)}s  |  TOP ${topTime.toFixed(1)}s`;
      } else {
        const aceAc = (this._lastAircraftList || []).find((a) => a.id === mode.kingId);
        const aceName = aceAc?.name || `P${mode.kingId}`;
        statusText = `👑 ACE: ${aceName}  |  自分 ${(ps.kingTime ?? 0).toFixed(1)}s  |  TOP ${topTime.toFixed(1)}s`;
      }
    } else if (mode.id === 'landing_challenge' && ps) {
      const legTxt = ps.progress >= ps.total ? 'COMPLETE!' : `LEG ${ps.progress + 1}/${ps.total} → ${ps.targetBaseName || ''}`;
      statusText = `${legTxt}  |  SCORE ${ps.score}`;
    }

    if (statusText) {
      ctx.save();
      ctx.translate(w / 2, Math.round(48 * uiScale + 6));
      ctx.scale(uiScale, uiScale);
      ctx.font = 'bold 12px monospace';
      const tw = Math.max(180, ctx.measureText(statusText).width + 24);
      ctx.fillStyle = 'rgba(6, 14, 24, 0.72)';
      ctx.strokeStyle = 'rgba(255, 210, 77, 0.65)';
      ctx.lineWidth = 1.3;
      ctx.fillRect(-tw / 2, -11, tw, 22);
      ctx.strokeRect(-tw / 2, -11, tw, 22);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe28a';
      ctx.fillText(statusText, 0, 0);
      ctx.restore();
    }

    // 3D-projected objective diamond/bracket or off-screen arrow
    if (objectiveInfo?.kind === 'boss' && Array.isArray(objectiveInfo.bossTargets)) {
      for (const t of objectiveInfo.bossTargets) {
        const s = t.screen;
        if (!s) continue;
        const onScreen = s.inFront && s.x >= 20 && s.x <= w - 20 && s.y >= 20 && s.y <= h - 20;
        if (onScreen) {
          ctx.save();
          if (t.isPrimary) {
            const r = 26;
            ctx.strokeStyle = 'rgba(255, 82, 82, 0.96)';
            ctx.lineWidth = 2.4;
            ctx.strokeRect(s.x - r, s.y - r, r * 2, r * 2);
            ctx.strokeStyle = 'rgba(220, 232, 244, 0.85)';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(s.x - (r - 5), s.y - (r - 5), (r - 5) * 2, (r - 5) * 2);
            ctx.fillStyle = t.isFlagship ? '#ffe082' : '#ff9d92';
            ctx.font = 'bold 12px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`${t.label}  ${t.dist}m`, s.x, s.y - r - 7);

            if (allowLead && t.leadScreen && t.leadScreen.inFront && t.dist < 800) {
              this._drawLeadPipper(ctx, s.x, s.y, t.leadScreen.x, t.leadScreen.y, t.dist <= 550, 12);
            }
          } else {
            const r = 17;
            ctx.strokeStyle = 'rgba(255, 110, 100, 0.72)';
            ctx.lineWidth = 1.4;
            ctx.strokeRect(s.x - r, s.y - r, r * 2, r * 2);
            ctx.fillStyle = t.isFlagship ? '#ffe082' : 'rgba(255, 168, 158, 0.88)';
            ctx.font = '10px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`${t.label} ${t.dist}m`, s.x, s.y - r - 5);
          }
          ctx.restore();
        } else if (t.isPrimary) {
          let vx = s.x - w / 2;
          let vy = s.y - h / 2;
          if (!s.inFront) { vx = -vx; vy = -vy; }
          const len = Math.hypot(vx, vy) || 1;
          const nx = vx / len;
          const ny = vy / len;
          const ax = w / 2 + nx * Math.min(w * 0.36, 300);
          const ay = h / 2 + ny * Math.min(h * 0.36, 200);
          ctx.save();
          ctx.translate(ax, ay);
          ctx.rotate(Math.atan2(ny, nx));
          ctx.fillStyle = '#ff5c5c';
          ctx.beginPath();
          ctx.moveTo(15, 0);
          ctx.lineTo(-9, -8);
          ctx.lineTo(-4, 0);
          ctx.lineTo(-9, 8);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          ctx.fillStyle = '#ff9d92';
          ctx.font = 'bold 11px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`${t.label} ${t.dist}m`, ax, ay + 20);
        }
      }
    } else if (objectiveInfo?.screen) {
      const { screen, leadScreen, kind, label, dist, color } = objectiveInfo;
      const isBoss = kind === 'boss';
      const onScreen = screen.inFront && screen.x >= 20 && screen.x <= w - 20 && screen.y >= 20 && screen.y <= h - 20;
      const col = color || '#ffd24d';
      if (onScreen) {
        ctx.save();
        if (isBoss) {
          // Bold double red-silver target bracket for B-29 boss
          const r = 26;
          ctx.strokeStyle = 'rgba(255, 82, 82, 0.96)';
          ctx.lineWidth = 2.4;
          ctx.strokeRect(screen.x - r, screen.y - r, r * 2, r * 2);
          ctx.strokeStyle = 'rgba(220, 232, 244, 0.85)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(screen.x - (r - 5), screen.y - (r - 5), (r - 5) * 2, (r - 5) * 2);
          ctx.fillStyle = '#ff9d92';
          ctx.font = 'bold 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`B-29  ${dist}m`, screen.x, screen.y - r - 7);

          if (allowLead && leadScreen && leadScreen.inFront && dist < 800) {
            this._drawLeadPipper(ctx, screen.x, screen.y, leadScreen.x, leadScreen.y, dist <= 550, 12);
          }
        } else {
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.0;
          const r = 16;
          ctx.beginPath();
          ctx.moveTo(screen.x, screen.y - r);
          ctx.lineTo(screen.x + r, screen.y);
          ctx.lineTo(screen.x, screen.y + r);
          ctx.lineTo(screen.x - r, screen.y);
          ctx.closePath();
          ctx.stroke();
          ctx.fillStyle = col;
          ctx.font = 'bold 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`${label} ${dist}m`, screen.x, screen.y - r - 6);
        }
        ctx.restore();
      } else {
        let vx = screen.x - w / 2;
        let vy = screen.y - h / 2;
        if (!screen.inFront) {
          vx = -vx;
          vy = -vy;
        }
        const len = Math.hypot(vx, vy) || 1;
        const nx = vx / len;
        const ny = vy / len;
        const ax = w / 2 + nx * Math.min(w * 0.36, 300);
        const ay = h / 2 + ny * Math.min(h * 0.36, 200);
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(Math.atan2(ny, nx));
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(15, 0);
        ctx.lineTo(-9, -8);
        ctx.lineTo(-4, 0);
        ctx.lineTo(-9, 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = col;
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${label} ${dist}m`, ax, ay + 20);
      }
    }

    // Celebratory toast banner for balloon pops / gate passes / landing grades
    if (modeToast && modeToast.timer > 0) {
      ctx.save();
      ctx.translate(w / 2, h * 0.22);
      ctx.scale(uiScale, uiScale);
      const alpha = Math.min(1, modeToast.timer * 1.6);
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 20px sans-serif';
      const tw = Math.max(180, ctx.measureText(modeToast.text).width + 32);
      ctx.fillStyle = 'rgba(8, 16, 26, 0.78)';
      ctx.strokeStyle = modeToast.color || '#ffd24d';
      ctx.lineWidth = 2;
      ctx.fillRect(-tw / 2, -20, tw, 40);
      ctx.strokeRect(-tw / 2, -20, tw, 40);
      ctx.fillStyle = modeToast.color || '#ffd24d';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(modeToast.text, 0, 0);
      ctx.restore();
    }
  }

  _drawSimpleHud(ctx, w, h, self, touchLayout = false, _radarRadius = 0, infiniteAmmo = false, topClear = 10) {
    const spec = getAircraftSpec(self.aircraftType);
    const vTo = spec.vTakeoffKmh || 180;
    const vLd = spec.vLandKmh || 155;
    const vStallLd = spec.vStallLandKmh || 120;
    const lowWarnKmh = (self.gearPos ?? 0) > 0.5 ? vStallLd + 10 : vTo - 20;
    const gearActive = Boolean(self.onGround || (self.gearPos ?? 0) > 0.1);
    const gearMoving = !spec.isSeaplane && (
      ((self.gearPos ?? 0) > 0.03 && (self.gearPos ?? 0) < 0.97) ||
      (self.gearTarget !== undefined && Math.abs((self.gearTarget ?? 0) - (self.gearPos ?? 0)) > 0.03)
    );
    const gearBlinkOn = Math.floor(performance.now() / 160) % 2 === 0;

    const s = touchLayout
      ? Math.max(0.62, Math.min(0.84, w / 920, h / 460))
      : Math.max(0.76, Math.min(1.06, w / 960, h / 620));
    const cardW = 228;
    const cardH = 114;
    const padX = 12;
    const padB = 12;

    const leftCardY = touchLayout ? Math.max(58, topClear + 54) : (h - padB - cardH * s);
    const rightCardX = w - padX - cardW * s;
    const rightCardY = touchLayout ? Math.max(10, topClear) : (h - padB - cardH * s);

    const spdKmh = Math.round((self.airspeed || 0) * 3.6);
    const altM = Math.round(self.pos?.[1] || 0);
    const vs = Math.round(self.climbRate || 0);
    const thrPct = Math.round((self.throttle || 0) * 100);
    const temp = Math.round(self.engineTemp || 40);
    const ammo = self.weapons?.[0]?.ammo ?? 0;
    const hpPct = Math.round(self.hp ?? 0);
    const hpRatio = Math.max(0, Math.min(1, (self.hp ?? 0) / Math.max(1, self.maxHp || 100)));
    const isWep = self.hasWep !== false && (self.throttle || 0) > 1.005;
    const wepSec = Math.max(0, self.wepFuel ?? 0);
    const wepFmt = `${Math.floor(wepSec / 60)}:${String(wepSec % 60).padStart(2, '0')}`;
    const gearLbl = spec.isSeaplane
      ? 'SEA'
      : gearMoving
        ? ((self.gearTarget ?? 0) > 0.5 ? 'G:↓DN' : 'G:↑UP')
        : (self.gearPos > 0.9 ? 'G:DN' : self.gearPos < 0.05 ? 'G:UP' : 'G:--');
    const flapLbl = self.flapStage === 0 ? 'F:UP' : self.flapStage === 1 ? 'F:CM' : 'F:LN';

    // Flight Card: SPD / ALT / G / Gear & Flaps (upper-left in touch mode, bottom-left on desktop)
    ctx.save();
    ctx.translate(padX, leftCardY);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(6, 12, 18, 0.72)';
    ctx.fillRect(0, 0, cardW, cardH);
    ctx.strokeStyle = 'rgba(130, 255, 165, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, cardW, cardH);

    // SPD
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9bb0c4';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('SPD', 10, 22);
    ctx.fillStyle = spdKmh < lowWarnKmh ? HUD_WARN : '#eafff0';
    ctx.font = 'bold 31px monospace';
    ctx.fillText(String(spdKmh).padStart(3, ' '), 40, 32);
    ctx.fillStyle = '#9bb0c4';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('km/h', 102, 31);

    // ALT + VS arrow
    ctx.fillStyle = '#9bb0c4';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('ALT', 10, 62);
    ctx.fillStyle = self.agl < 120 && !self.onGround ? HUD_WARN : '#eafff0';
    ctx.font = 'bold 28px monospace';
    ctx.fillText(String(altM).padStart(4, ' '), 40, 68);
    ctx.fillStyle = '#9bb0c4';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('m', 110, 67);
    ctx.textAlign = 'right';
    ctx.fillStyle = vs < -10 ? '#ff9966' : '#8ef0b2';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`${vs >= 0 ? '↑+' : '↓'}${vs}`, cardW - 10, 67);

    // Bottom info strip: G / Gear / Flap / Type + TO/LD reference speeds
    ctx.textAlign = 'left';
    ctx.fillStyle = self.gLoad > 5 || self.gLoad < -2 ? HUD_WARN : '#dce8f2';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`G ${self.gLoad >= 0 ? '+' : ''}${self.gLoad.toFixed(1)}`, 10, 91);
    if (gearMoving) {
      ctx.fillStyle = gearBlinkOn ? 'rgba(255, 174, 52, 0.92)' : 'rgba(110, 68, 12, 0.55)';
      ctx.fillRect(88, 79, 48, 15);
      ctx.fillStyle = gearBlinkOn ? '#11161c' : '#ffcf70';
      ctx.fillText(gearLbl, 91, 91);
      ctx.fillStyle = '#9be8b8';
      ctx.fillText(flapLbl, 140, 91);
    } else {
      ctx.fillStyle = self.gearPos > 0.05 ? '#ffe082' : '#9be8b8';
      ctx.fillText(`${gearLbl} ${flapLbl}`, 92, 91);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#b9c9d8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText((self.aircraftType || '').toUpperCase(), cardW - 10, 91);

    ctx.textAlign = 'left';
    ctx.font = 'bold 10.5px monospace';
    ctx.fillStyle = gearActive ? '#7ceeff' : '#8098ab';
    ctx.fillText(`▲TO:${vTo}`, 10, 108);
    ctx.fillStyle = gearActive ? '#ffe066' : '#8098ab';
    ctx.fillText(`●LD:${vLd} km/h`, 82, 108);
    ctx.restore();

    // Engine & Combat Card: THR / TEMP / AMMO / HP (upper-right beside radar in touch mode)
    ctx.save();
    ctx.translate(rightCardX, rightCardY);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(6, 12, 18, 0.72)';
    ctx.fillRect(0, 0, cardW, cardH);
    ctx.strokeStyle = isWep ? 'rgba(255, 174, 66, 0.65)' : 'rgba(130, 255, 165, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, cardW, cardH);

    // THR % + WEP badge + Temp
    ctx.textAlign = 'left';
    ctx.fillStyle = isWep ? '#ffae42' : '#eafff0';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(`${thrPct}%`, 10, 28);

    const isRocket = Boolean(self.isRocket);
    const thrBadge = isRocket
      ? (self.rocketFuelEmpty ? 'NO FUEL' : isWep ? '2-CH' : (thrPct >= 99 ? 'MIL' : thrPct <= 1 ? 'GLIDE' : ''))
      : (self.hasWep !== false && self.wepEmpty
          ? 'NO WEP'
          : isWep
            ? `WEP ${wepFmt}`
            : (thrPct >= 99 ? 'MIL' : thrPct <= 1 ? 'IDLE' : ''));
    if (thrBadge) {
      ctx.fillStyle = self.rocketFuelEmpty ? HUD_WARN : (isWep ? '#ffae42' : '#9be8b8');
      ctx.font = 'bold 12px monospace';
      ctx.fillText(thrBadge, 84, 24);
    }

    ctx.textAlign = 'right';
    if (isRocket) {
      const fSec = Math.max(0, self.rocketFuel ?? 0);
      const fFmt = `${Math.floor(fSec / 60)}:${String(fSec % 60).padStart(2, '0')}`;
      ctx.fillStyle = self.rocketFuelEmpty ? HUD_WARN : fSec < 60 ? '#ffbe42' : '#9ceeff';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(fFmt, cardW - 10, 27);
    } else {
      ctx.fillStyle = temp >= 120 ? HUD_WARN : temp >= 105 ? '#ffbe42' : '#c6f5d5';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(`${temp}°C`, cardW - 10, 27);
    }

    // Horizontal throttle bar (0..138% scale)
    const barW = cardW - 20;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(10, 35, barW, 8);
    const thrFill = Math.min(1, (self.throttle || 0) / 1.38);
    ctx.fillStyle = isWep ? '#ff9f2e' : '#3ad17c';
    ctx.fillRect(10, 35, barW * thrFill, 8);
    // 100% MIL tick mark
    const milX = 10 + barW * (1.0 / 1.38);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(milX - 1, 33, 2, 12);

    // Large AMMO & HP
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9bb0c4';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('AMMO', 10, 62);
    ctx.fillStyle = infiniteAmmo ? '#8ef0b2' : (ammo < 120 ? HUD_WARN : AMBER);
    ctx.font = 'bold 26px monospace';
    ctx.fillText(infiniteAmmo ? '∞' : String(ammo).padStart(3, '0'), 10, 86);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#9bb0c4';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`HP${self.engineDamaged ? ' [ENG]' : ''}`, cardW - 10, 62);
    ctx.fillStyle = hpRatio > 0.5 ? '#3ad17c' : hpRatio > 0.25 ? '#f5b942' : '#ff4d4d';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(`${hpPct}%`, cardW - 10, 84);

    // Thick HP bar along bottom right
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(88, 90, cardW - 98, 7);
    ctx.fillStyle = hpRatio > 0.5 ? '#3ad17c' : hpRatio > 0.25 ? '#f5b942' : '#ff4d4d';
    ctx.fillRect(88, 90, (cardW - 98) * hpRatio, 7);
    ctx.restore();
  }

  _drawRadar(ctx, w, _h, self, aircraft, primaryEnemyId, topClear = 46, mode = null, rightOffset = 10) {
    const r = Math.round(Math.max(34, Math.min(72, Math.min(w, _h) * 0.115)));
    const cx = w - r - rightOffset;
    const cy = topClear + r + 4;
    const RANGE_M = 4500;
    const selfX = self.pos?.[0] || 0;
    const selfZ = self.pos?.[2] || 0;
    const selfY = self.pos?.[1] || 0;
    const selfTeam = self.team || self.colorScheme || 'blue';
    const hdgRad = ((self.headingDeg || 0) * Math.PI) / 180;
    // Heading-up basis: +Y_canvas is down, so ahead = -Y, right = +X
    const fx = Math.sin(hdgRad);
    const fz = -Math.cos(hdgRad);
    const rx = Math.cos(hdgRad);
    const rz = Math.sin(hdgRad);
    const scale = (r - 4) / RANGE_M;

    const toRadar = (wx, wz) => {
      const dx = wx - selfX;
      const dz = wz - selfZ;
      const relRight = dx * rx + dz * rz;
      const relFwd = dx * fx + dz * fz;
      return { x: relRight * scale, y: -relFwd * scale };
    };

    ctx.save();
    ctx.translate(cx, cy);

    // Disc background & clip
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6, 16, 22, 0.72)';
    ctx.fill();
    ctx.save();
    ctx.clip();

    // Subtle 60° forward FOV cone
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, -Math.PI / 2 - Math.PI / 6, -Math.PI / 2 + Math.PI / 6);
    ctx.closePath();
    ctx.fillStyle = 'rgba(130, 255, 165, 0.08)';
    ctx.fill();

    // Islands silhouettes
    for (const isl of ISLANDS) {
      const p = toRadar(isl.x, isl.z);
      if (isl.shape === 'flat_airstrip' && isl.runway) {
        const iw = Math.max(4, ((isl.flatHalfW ?? 115) * 2 + 70) * scale);
        const il = Math.max(10, ((isl.flatHalfL ?? 520) * 2 + 70) * scale);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(-(isl.runway.heading || 0) - hdgRad);
        ctx.fillStyle = 'rgba(84, 128, 96, 0.36)';
        ctx.fillRect(-iw / 2, -il / 2, iw, il);
        ctx.restore();
      } else {
        const ir = Math.max(3, isl.radius * scale * 0.85);
        ctx.beginPath();
        ctx.arc(p.x, p.y, ir, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(84, 128, 96, 0.32)';
        ctx.fill();
      }

      if (isl.runway) {
        const rp = toRadar(isl.runway.x, isl.runway.z);
        const rwLen = Math.max(8, isl.runway.length * scale);
        ctx.save();
        ctx.translate(rp.x, rp.y);
        // Three.js runway heading relative to self heading
        ctx.rotate(-isl.runway.heading - hdgRad);
        ctx.fillStyle = 'rgba(235, 242, 248, 0.85)';
        ctx.fillRect(-1.5, -rwLen / 2, 3, rwLen);
        ctx.restore();
      }
    }

    // Neutral seaplane turquoise water lanes
    for (const zone of SEAPLANE_ZONES) {
      const zp = toRadar(zone.x, zone.z);
      const zLen = Math.max(9, zone.length * scale);
      const zWid = Math.max(3, zone.width * scale);
      ctx.save();
      ctx.translate(zp.x, zp.y);
      ctx.rotate(-(zone.heading || 0) - hdgRad);
      ctx.fillStyle = 'rgba(40, 224, 232, 0.68)';
      ctx.fillRect(-zWid / 2, -zLen / 2, zWid, zLen);
      ctx.restore();
    }

    // Return-to-Zone boundary (dashed perimeter + subtle red out-of-zone shading)
    const zoneCenter = toRadar(0, 0);
    const zoneR = ZONE_BOUNDARY_RADIUS * scale;
    if (Math.hypot(zoneCenter.x, zoneCenter.y) - zoneR > -r - 4) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-r - 2, -r - 2, (r + 2) * 2, (r + 2) * 2);
      ctx.arc(zoneCenter.x, zoneCenter.y, zoneR, 0, Math.PI * 2, true);
      ctx.fillStyle = self.outOfBounds ? 'rgba(255, 68, 56, 0.26)' : 'rgba(255, 68, 56, 0.14)';
      ctx.fill('evenodd');

      ctx.beginPath();
      ctx.arc(zoneCenter.x, zoneCenter.y, zoneR, 0, Math.PI * 2);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = self.outOfBounds ? 'rgba(255, 92, 68, 0.95)' : 'rgba(255, 128, 86, 0.78)';
      ctx.lineWidth = self.outOfBounds ? 2.0 : 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Mode objectives on radar (balloons, target landing base)
    if (mode && mode.id !== 'dogfight') {
      const ps = mode.players?.[self.id];
      if (Array.isArray(mode.balloons) && mode.balloons.length > 0) {
        const isScramble = mode.id === 'balloon' || mode.id === 'balloon_low';
        let nearestB = null;
        let nearestDSq = Infinity;
        for (const b of mode.balloons) {
          if (!b.a) continue;
          const bp = toRadar(b.p[0], b.p[2]);
          if (isScramble) {
            const dx = b.p[0] - selfX;
            const dz = b.p[2] - selfZ;
            const dSq = dx * dx + dz * dz;
            if (dSq < nearestDSq) {
              nearestDSq = dSq;
              nearestB = bp;
            }
          }
          ctx.beginPath();
          ctx.arc(bp.x, bp.y, isScramble ? 3.2 : (b.t === 'neutral' ? 3.8 : 2.6), 0, Math.PI * 2);
          ctx.fillStyle = b.t === 'blue'
            ? '#4ca8ff'
            : b.t === 'red'
              ? '#ff5c5c'
              : b.t === 'low'
                ? '#ff6b4a'
                : b.t === 'scramble'
                  ? '#ffae42'
                  : '#ffd24d';
          ctx.fill();
        }
        if (isScramble && nearestB) {
          ctx.beginPath();
          ctx.arc(nearestB.x, nearestB.y, 5.6, 0, Math.PI * 2);
          ctx.strokeStyle = mode.id === 'balloon_low' ? '#ff9d80' : '#ffe082';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
      if (mode.id === 'boss_b29') {
        const bossList = Array.isArray(mode.bosses) ? mode.bosses : (mode.boss ? [mode.boss] : []);
        for (const b of bossList) {
          if (!b.alive) continue;
          let bp = toRadar(b.p[0], b.p[2]);
          const bd = Math.hypot(bp.x, bp.y);
          if (bd > r - 8) {
            bp = { x: (bp.x / bd) * (r - 8), y: (bp.y / bd) * (r - 8) };
          }
          ctx.save();
          ctx.translate(bp.x, bp.y);
          ctx.beginPath();
          ctx.arc(0, 0, 7.6, 0, Math.PI * 2);
          ctx.strokeStyle = '#ff5252';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.strokeStyle = '#eef4fa';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(-5.5, 0); ctx.lineTo(5.5, 0);
          ctx.moveTo(0, -4.5); ctx.lineTo(0, 4.5);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (mode.id === 'landing_challenge' && ps?.targetPos) {
        const tp = toRadar(ps.targetPos[0], ps.targetPos[2]);
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, 7, 0, Math.PI * 2);
        ctx.strokeStyle = '#4dff91';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Inner range ring (50% = 2.25 km) & crosshairs
    ctx.strokeStyle = 'rgba(130, 255, 165, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
    ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
    ctx.moveTo(0, -r); ctx.lineTo(0, r);
    ctx.stroke();

    ctx.restore(); // end disc clip

    // Outer bezel ring
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = self.outOfBounds ? 'rgba(255, 92, 68, 0.85)' : 'rgba(130, 255, 165, 0.48)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // North 'N' indicator rotating around rim
    const nx = -Math.sin(hdgRad) * (r - 9);
    const ny = -Math.cos(hdgRad) * (r - 9);
    ctx.fillStyle = '#ffe082';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);

    // Aircraft blips (directional arrowheads + heading ticks; allies blue, enemies red, King gold)
    const isFfaRadar = mode?.id === 'king_hunt' || mode?.id === 'deathmatch';
    const isCoopRadar = mode?.id === 'boss_b29';
    const kingIdRadar = mode?.id === 'king_hunt' ? mode.kingId : null;
    for (const ac of aircraft) {
      if (!ac.alive || ac.id === self.id) continue;
      let p = toRadar(ac.pos?.[0] || 0, ac.pos?.[2] || 0);
      const distPx = Math.hypot(p.x, p.y);
      const clamped = distPx > r - 5;
      if (clamped) {
        p = { x: (p.x / distPx) * (r - 5), y: (p.y / distPx) * (r - 5) };
      }
      const isKingBlip = Boolean(isFfaRadar && ac.id === kingIdRadar);
      const isFriendly = isCoopRadar || (!isFfaRadar && (ac.team || ac.colorScheme) === selfTeam);
      const isRtb = Boolean(ac.rtbMode);
      const isPrimary = !isRtb && primaryEnemyId && ac.id === primaryEnemyId;
      const blipCol = isKingBlip
        ? '#ffd24d'
        : isRtb
          ? 'rgba(160, 200, 210, 0.55)'
          : (isFriendly ? '#5cb3ff' : '#ff5c5c');

      if (isKingBlip) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8.8, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 224, 112, 0.95)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6.2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.0;
        ctx.stroke();
      } else if (isPrimary) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }

      if (!clamped) {
        const otherHdg = ((ac.headingDeg || 0) * Math.PI) / 180;
        const relAng = otherHdg - hdgRad;
        const s = isKingBlip ? 1.18 : 1.0;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(relAng);
        // Forward heading leader tick
        ctx.beginPath();
        ctx.moveTo(0, -6.2 * s);
        ctx.lineTo(0, (isPrimary ? -11.5 : -9.5) * s);
        ctx.strokeStyle = blipCol;
        ctx.lineWidth = isPrimary ? 1.7 : 1.3;
        ctx.stroke();
        // Directional fighter arrowhead
        ctx.beginPath();
        ctx.moveTo(0, -6.2 * s);
        ctx.lineTo(4.6 * s, 4.4 * s);
        ctx.lineTo(0, 1.8 * s);
        ctx.lineTo(-4.6 * s, 4.4 * s);
        ctx.closePath();
        ctx.fillStyle = blipCol;
        ctx.fill();
        ctx.strokeStyle = 'rgba(6, 12, 18, 0.85)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, isKingBlip ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = blipCol;
        ctx.fill();
        ctx.strokeStyle = 'rgba(6, 12, 18, 0.8)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }

      // Altitude difference chevron (> +150m or < -150m)
      if (!clamped) {
        const dy = (ac.pos?.[1] || 0) - selfY;
        if (Math.abs(dy) > 150) {
          ctx.fillStyle = blipCol;
          ctx.font = 'bold 8px monospace';
          ctx.fillText(dy > 0 ? '^' : 'v', p.x + 6, p.y + (dy > 0 ? -4 : 4));
        }
      }
    }

    // Self aircraft triangle at center pointing UP
    ctx.fillStyle = '#eafff0';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();

    // Subtle range caption
    ctx.fillStyle = 'rgba(180, 215, 195, 0.72)';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('4.5km', 0, r + 9);

    ctx.restore();
    return r;
  }

  _drawWarnings(ctx, w, h, self, uiScale = 1, enableGloc = true) {
    const warnings = [];
    if (self.stallFactor > 0.15 || self.buffet > 0.65) warnings.push('STALL');
    if (self.isRocket && self.rocketFuelEmpty) warnings.push('NO FUEL — GLIDE TO RUNWAY');
    else if (self.isRocket && (self.rocketFuel ?? 0) > 0 && (self.rocketFuel ?? 0) < 60) warnings.push('LOW FUEL');
    if (self.overheated) warnings.push('OVERHEAT — ENGINE FAILING');
    else if (self.engineHot) warnings.push('ENGINE HOT');
    if (!self.rtbMode) {
      if (self.engineFailed) warnings.push('ENGINE FAILED');
      else if (self.engineDamaged) warnings.push('ENGINE DAMAGED');
      const tailDmg = self.partDamage?.tail || 0;
      if (tailDmg >= 0.85) warnings.push('TAIL CONTROLS LOST');
      else if (tailDmg >= 0.40) warnings.push('TAIL DAMAGED');
      if (Math.max(self.partDamage?.wingLeft || 0, self.partDamage?.wingRight || 0) >= 0.40) {
        warnings.push('WING DAMAGED');
      }
    }
    const spec = getAircraftSpec(self.aircraftType);
    const seaplaneLanding = spec.isSeaplane && self.airspeed < ((spec.vTakeoffKmh || 125) / 3.6) * 1.2;
    if (!self.onGround && !seaplaneLanding && (self.gearPos ?? 0) < 0.5 && self.agl < 110 && self.climbRate < -8) warnings.push('PULL UP');
    if ((self.glocTimer || 0) > 0) warnings.push('G-LOC!');
    else if (self.blackout > 0.38 || self.redout > 0.38) warnings.push('HIGH-G');
    if (self.outOfBounds) warnings.push('RETURN TO ZONE');
    if (self.airbrake) warnings.push('AIRBRAKE');
    else if (self.braking && self.onGround) warnings.push('BRAKE');
    if (self.repairing) warnings.push('REPAIR / REARM');

    if (warnings.length === 0) return;
    const blink = Math.floor(performance.now() / 180) % 2 === 0;
    if (!blink && warnings[0] !== 'RETURN TO ZONE' && warnings[0] !== 'REPAIR / REARM' && warnings[0] !== 'AIRBRAKE') return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.round(28 * uiScale)}px monospace`;
    ctx.fillStyle = warnings[0] === 'REPAIR / REARM' ? HUD_GREEN : HUD_WARN;
    ctx.fillText(warnings.join('  •  '), w / 2, h * 0.24);
    ctx.restore();
  }
}
