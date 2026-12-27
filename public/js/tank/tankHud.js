// 2D Canvas HUD for BATTLE STATION : TANK
import {
  TANK_BOUNDARY,
  TANK_MAP_HALF,
  getBuildingStateLevel,
  getRiverCenter,
  getTankMap,
  isBuildingPassable,
} from '../../games/tank/tankTerrain.js';
import { getTankSpec } from '../../games/tank/tankTypes.js';

export class TankHud {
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
    const targetW = Math.floor(nw * dpr);
    const targetH = Math.floor(nh * dpr);
    if (this.width === nw && this.height === nh && this.canvas.width === targetW && this.canvas.height === targetH) {
      return;
    }
    this.width = nw;
    this.height = nh;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw({
    snapshot,
    self,
    aimScreen,
    targetScreen,
    yawLag = 0,
    projectedEnemies,
    projectedCaps = [],
    viewMode,
    zoomActive,
    scopeMag,
    dispersionRad,
    penPreview,
    targetInfo = null,
    rangefinder = null,
    lastHit,
    hitMarker,
    damageIndicators,
    killFeed,
    isTouch,
    topLeftOffsetY = 14,
    toast,
    injuryFlash,
    finishOverlay,
    viewport = null,
    clearCanvas = true,
    paneTag = null,
    showTeamStatus = true,
  }) {
    const ctx = this.ctx;
    if (clearCanvas) {
      ctx.clearRect(0, 0, this.width, this.height);
    }
    if (!snapshot || !self) return;

    const w = viewport ? viewport.w : this.width;
    const h = viewport ? viewport.h : this.height;
    if (viewport) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(viewport.x, viewport.y, viewport.w, viewport.h);
      ctx.clip();
      ctx.translate(viewport.x, viewport.y);
    }

    const rules = snapshot.rules || {};
    const spec = getTankSpec(self.tankType);
    const compact = w < 960 || h < 560;

    // 1. Optical Scope / Binoculars / Closed Cupola overlays (gunner view is always optical)
    if (viewMode === 'gunner') {
      this._drawGunnerScope(ctx, w, h, spec, scopeMag, aimScreen, yawLag, penPreview, rules.showPenMarker !== false);
    } else if (viewMode === 'commander' && zoomActive && self.hatchOpen && !self.commanderInjured) {
      this._drawBinoculars(ctx, w, h);
    } else if (viewMode === 'commander' && !self.hatchOpen) {
      this._drawClosedCupolaFrame(ctx, w, h, compact);
    }

    // 2. Capture Zone objective diamonds (dim near center so aiming stays clean)
    if (projectedCaps && projectedCaps.length > 0) {
      this._drawCapMarkers(ctx, w, h, projectedCaps, compact);
    }

    // 2b. Enemy / Ally markers
    for (const item of projectedEnemies || []) {
      this._drawTankMarker(ctx, item, compact);
    }

    // 3. Double reticle (external & commander views only; gunner uses authentic etched optics!)
    if (!(viewMode === 'commander' && zoomActive && self.hatchOpen && !self.commanderInjured)) {
      if (viewMode !== 'gunner') {
        this._drawReticle(ctx, w, h, self, aimScreen, targetScreen, yawLag, dispersionRad, penPreview, rules.showPenMarker !== false, false, compact, spec.optics);
      }
      if (hitMarker && hitMarker.timer > 0) {
        this._drawHitMarker(ctx, aimScreen || targetScreen || { x: w * 0.5, y: h * 0.5 }, hitMarker);
      }
    }

    // 3b. Directional incoming damage arcs
    if (damageIndicators && damageIndicators.length > 0) {
      this._drawDamageIndicators(ctx, w, h, damageIndicators);
    }

    // 4. Score bar (top center) & Team Status panel (top left)
    this._drawScoreBar(ctx, w, snapshot, self, compact);
    if (showTeamStatus) {
      this._drawTeamStatusPanel(ctx, w, h, snapshot, self, compact, Boolean(isTouch), topLeftOffsetY);
    }
    if (paneTag) {
      ctx.save();
      ctx.font = '800 11px monospace';
      const padX = 8;
      const tw = ctx.measureText(paneTag.text).width + padX * 2;
      const tagX = 10;
      const tagY = showTeamStatus ? Math.max(10, topLeftOffsetY) : 10;
      if (!showTeamStatus) {
        ctx.fillStyle = 'rgba(9, 15, 22, 0.80)';
        ctx.fillRect(tagX, tagY, tw, 20);
        ctx.strokeStyle = paneTag.color || 'rgba(130, 190, 240, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(tagX, tagY, tw, 20);
        ctx.fillStyle = paneTag.color || '#eaf3fc';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(paneTag.text, tagX + padX, tagY + 10.5);
      } else {
        const bx = Math.max(10, Math.floor((w - tw) * 0.5));
        const by = 46;
        ctx.fillStyle = 'rgba(9, 15, 22, 0.78)';
        ctx.fillRect(bx, by, tw, 18);
        ctx.strokeStyle = paneTag.color || 'rgba(130, 190, 240, 0.45)';
        ctx.lineWidth = 1.1;
        ctx.strokeRect(bx, by, tw, 18);
        ctx.fillStyle = paneTag.color || '#eaf3fc';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(paneTag.text, bx + padX, by + 9.5);
      }
      ctx.restore();
    }

    // 5. Large WING-style Tank Silhouette & Telemetry Console (bottom-left on desktop, compact top-left on touch)
    if (isTouch) {
      this._drawMobileStatusPanel(ctx, w, h, self, spec, viewMode, lastHit, damageIndicators);
      this._drawMobileFireBar(ctx, w, h, self, spec, viewMode, zoomActive, scopeMag, targetInfo, rangefinder, rules.showPenMarker !== false);
    } else {
      this._drawStatusPanel(ctx, w, h, self, spec, viewMode, lastHit, compact, false, damageIndicators);
      // 6. Fire-Control & Weapons Console (bottom-right, symmetrically matched height to bottom-left)
      this._drawFireControlPanel(ctx, w, h, self, spec, viewMode, zoomActive, scopeMag, penPreview, targetInfo, rangefinder, rules.showPenMarker !== false, compact);
    }

    // 7. Minimap (top-right) & compact kill feed below it
    this._drawMinimap(ctx, w, snapshot, self, compact, Boolean(isTouch));
    if (killFeed && killFeed.length > 0) {
      this._drawKillFeed(ctx, w, killFeed, compact, Boolean(isTouch));
    }

    // 7. Repairing / commander injury / toast
    if (self.repairing) {
      this._drawRepairBar(ctx, w, h, self.repairProgress);
    }
    if (toast && toast.timer > 0) {
      ctx.save();
      ctx.font = `800 ${compact ? 15 : 18}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillText(toast.text, w * 0.5 + 1, h * 0.24 + 1);
      ctx.fillStyle = toast.color || '#ffe082';
      ctx.fillText(toast.text, w * 0.5, h * 0.24);
      ctx.restore();
    }

    if (injuryFlash > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(180, 10, 10, ${Math.min(0.85, injuryFlash)})`;
      ctx.fillRect(0, 0, w, h);
      if (injuryFlash > 0.35) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('車長負傷！帰還するまで砲手視点のみ', w * 0.5, h * 0.5);
      }
      ctx.restore();
    }

    if (!self.alive) {
      ctx.save();
      ctx.fillStyle = 'rgba(10, 12, 16, 0.55)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ff9185';
      ctx.font = '800 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`撃破された — 再出撃まで ${self.respawnTimer.toFixed(1)}s`, w * 0.5, h * 0.5);
      ctx.restore();
    }

    if (finishOverlay) {
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${finishOverlay.progress * 0.5})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (viewport) {
      ctx.restore();
    }
  }

  drawSplitBorders(viewports) {
    if (!Array.isArray(viewports) || viewports.length <= 1) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(16, 24, 34, 0.96)';
    ctx.lineWidth = 3;
    for (const vp of viewports) {
      ctx.strokeRect(vp.x + 0.5, vp.y + 0.5, vp.w - 1, vp.h - 1);
    }
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.40)';
    ctx.lineWidth = 1;
    if (viewports.length === 2) {
      const y = viewports[1].y;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
      ctx.stroke();
    } else if (viewports.length >= 3) {
      const midX = viewports[1].x;
      const midY = viewports[2].y;
      ctx.beginPath();
      ctx.moveTo(midX, 0);
      ctx.lineTo(midX, this.height);
      ctx.moveTo(0, midY);
      ctx.lineTo(this.width, midY);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawGunnerScope(ctx, w, h, spec, scopeMag, aimScreen = null, yawLag = 0, penPreview = null, showPenMarker = false) {
    const optics = spec?.optics || 'allied';
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.455;
    ctx.save();

    // Subtle WW2 coated-glass radial tint inside the lens
    const glassGrad = ctx.createRadialGradient(cx, cy, r * 0.40, cx, cy, r);
    glassGrad.addColorStop(0, optics === 'german' ? 'rgba(255, 244, 210, 0.03)' : optics === 'soviet' ? 'rgba(220, 245, 225, 0.03)' : 'rgba(235, 242, 248, 0.02)');
    glassGrad.addColorStop(1, 'rgba(6, 10, 10, 0.18)');
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Soft optical eye-relief blur around scope rim (no hard cutout stroke!)
    const rimGrad = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r * 1.03);
    rimGrad.addColorStop(0.0, 'rgba(2, 3, 5, 0)');
    rimGrad.addColorStop(0.42, 'rgba(2, 3, 5, 0.14)');
    rimGrad.addColorStop(0.70, 'rgba(2, 3, 5, 0.46)');
    rimGrad.addColorStop(0.88, 'rgba(2, 3, 5, 0.84)');
    rimGrad.addColorStop(1.0, 'rgba(2, 3, 5, 0.985)');
    ctx.fillStyle = rimGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle extra dark eyepiece feather outside lens radius
    const outerMax = Math.hypot(w, h);
    const farGrad = ctx.createRadialGradient(cx, cy, r * 0.98, cx, cy, outerMax * 0.65);
    farGrad.addColorStop(0.0, 'rgba(2, 3, 5, 0)');
    farGrad.addColorStop(0.18, 'rgba(2, 3, 5, 0.72)');
    farGrad.addColorStop(1.0, 'rgba(1, 2, 4, 0.96)');
    ctx.fillStyle = farGrad;
    ctx.fillRect(0, 0, w, h);

    // Gunner optics camera is rigidly locked to the barrel, so the etched reticle sits at exact center
    const sx = cx;
    const sy = cy;

    // Subtle penetration tint ONLY on the central aiming apex (no arcade green circle!)
    let apexColor = null;
    if (showPenMarker && penPreview) {
      apexColor = penPreview.marker === 'pen' ? '#4dff91' : penPreview.marker === 'marginal' ? '#ffd24d' : '#ff5b4d';
    }

    // Clip etched reticle lines softly inside the clear optical field
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
    ctx.clip();

    const drawEtched = (fn) => {
      // Soft pale-amber backlit edge halo so dark etched lines stay legible in shadows
      ctx.strokeStyle = 'rgba(255, 248, 220, 0.24)';
      ctx.fillStyle = 'rgba(255, 248, 220, 0.24)';
      ctx.lineWidth = 3.2;
      fn(true);
      ctx.strokeStyle = 'rgba(14, 18, 16, 0.92)';
      ctx.fillStyle = 'rgba(14, 18, 16, 0.92)';
      ctx.lineWidth = 1.6;
      fn(false);
    };

    const drawTri = (x, tipY, hw, hh) => {
      ctx.beginPath();
      ctx.moveTo(x, tipY);
      ctx.lineTo(x - hw, tipY + hh);
      ctx.lineTo(x + hw, tipY + hh);
      ctx.closePath();
      ctx.fill();
    };

    if (optics === 'german') {
      // German Zeiss T.Z.F. style: △ △ △  ▲  △ △ △ + upper curved range scale arc
      const step = r * 0.135;
      drawEtched((halo) => {
        // Horizontal fine stadia baseline
        ctx.beginPath();
        ctx.moveTo(sx - r * 0.72, sy + 2);
        ctx.lineTo(sx - r * 0.055, sy + 2);
        ctx.moveTo(sx + r * 0.055, sy + 2);
        ctx.lineTo(sx + r * 0.72, sy + 2);
        ctx.stroke();

        // Central large aiming triangle (▲)
        drawTri(sx, sy, halo ? 11.5 : 9.5, halo ? 23 : 20);

        // Flanking smaller △ stadia triangles
        for (let i = -3; i <= 3; i++) {
          if (i === 0) continue;
          const x = sx + i * step;
          drawTri(x, sy + 5, halo ? 7 : 5.5, halo ? 14.5 : 12);
        }

        // Subtle upper Zeiss range-drum arc with ticks
        const arcR = r * 0.74;
        ctx.beginPath();
        ctx.arc(cx, cy, arcR, -Math.PI * 0.76, -Math.PI * 0.24);
        ctx.stroke();
        for (let a = -3; a <= 3; a++) {
          const ang = -Math.PI * 0.5 + a * 0.13;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * (arcR - 6), cy + Math.sin(ang) * (arcR - 6));
          ctx.lineTo(cx + Math.cos(ang) * (arcR + 7), cy + Math.sin(ang) * (arcR + 7));
          ctx.stroke();
        }
      });

      if (apexColor) {
        ctx.fillStyle = apexColor;
        drawTri(sx, sy, 6.2, 12.5);
      }

      ctx.font = '700 10px monospace';
      ctx.fillStyle = 'rgba(20, 24, 22, 0.85)';
      ctx.textAlign = 'center';
      ctx.fillText('4   2       2   4', sx, sy + 36);
    } else if (optics === 'soviet') {
      // Soviet TSh-16 style: | △ | △ | ▲ | △ | △ | alternating horizontal lead gauge + vertical range drop ladder
      const step = r * 0.088;
      drawEtched((halo) => {
        // Horizontal line through the gauge
        ctx.beginPath();
        ctx.moveTo(sx - r * 0.78, sy);
        ctx.lineTo(sx - step * 0.65, sy);
        ctx.moveTo(sx + step * 0.65, sy);
        ctx.lineTo(sx + r * 0.78, sy);
        ctx.stroke();

        // Central aiming chevron (▲)
        drawTri(sx, sy, halo ? 10 : 8.5, halo ? 20 : 17);

        // Alternating | and △ horizontal lead gauge flanking center
        for (const side of [-1, 1]) {
          for (let k = 1; k <= 6; k++) {
            const x = sx + side * (k * step);
            if (k % 2 === 1) {
              // Vertical bar |
              ctx.beginPath();
              ctx.moveTo(x, sy - (halo ? 11 : 9));
              ctx.lineTo(x, sy + (halo ? 11 : 9));
              ctx.stroke();
            } else {
              // Triangle △
              ctx.beginPath();
              ctx.moveTo(x, sy + 2);
              ctx.lineTo(x - (halo ? 6 : 4.8), sy + (halo ? 13 : 11));
              ctx.lineTo(x + (halo ? 6 : 4.8), sy + (halo ? 13 : 11));
              ctx.closePath();
              ctx.stroke();
            }
          }
        }

        // Vertical drop stadia ladder below center
        ctx.beginPath();
        ctx.moveTo(sx, sy + 22);
        ctx.lineTo(sx, sy + r * 0.68);
        ctx.stroke();
        for (let d = 1; d <= 5; d++) {
          const y = sy + 22 + d * (r * 0.092);
          const half = d % 2 === 0 ? 15 : 8;
          ctx.beginPath();
          ctx.moveTo(sx - half, y);
          ctx.lineTo(sx + half, y);
          ctx.stroke();
        }
      });

      if (apexColor) {
        ctx.fillStyle = apexColor;
        drawTri(sx, sy, 5.5, 11);
      }

      ctx.font = '700 10px monospace';
      ctx.fillStyle = 'rgba(20, 24, 22, 0.88)';
      ctx.textAlign = 'center';
      ctx.fillText('4', sx - step * 2, sy - 12);
      ctx.fillText('4', sx + step * 2, sy - 12);
      ctx.fillText('8', sx - step * 4, sy - 12);
      ctx.fillText('8', sx + step * 4, sy - 12);
      ctx.fillText('12', sx - step * 6, sy - 12);
      ctx.fillText('12', sx + step * 6, sy - 12);
    } else {
      // Western (USA/UK) & Japanese crosshair sight: thick outer posts + fine center cross + drop ticks
      drawEtched((halo) => {
        // Fine inner crosshair
        ctx.beginPath();
        ctx.moveTo(sx - r * 0.42, sy);
        ctx.lineTo(sx - 12, sy);
        ctx.moveTo(sx + 12, sy);
        ctx.lineTo(sx + r * 0.42, sy);
        ctx.moveTo(sx, sy - r * 0.36);
        ctx.lineTo(sx, sy - 12);
        ctx.moveTo(sx, sy + 12);
        ctx.lineTo(sx, sy + r * 0.68);
        ctx.stroke();

        // Horizontal lead ticks
        for (let i = -3; i <= 3; i++) {
          if (i === 0) continue;
          const x = sx + i * (r * 0.105);
          const th = Math.abs(i) % 2 === 0 ? 11 : 6;
          ctx.beginPath();
          ctx.moveTo(x, sy - th);
          ctx.lineTo(x, sy + th);
          ctx.stroke();
        }

        // Vertical ballistic drop ticks
        for (let d = 1; d <= 5; d++) {
          const y = sy + d * (r * 0.11);
          const hw = 10 + d * 2.6;
          ctx.beginPath();
          ctx.moveTo(sx - hw, y);
          ctx.lineTo(sx + hw, y);
          ctx.stroke();
        }

        // Thick outer framing posts (classic M71D / No.50 / IJA feel)
        ctx.lineWidth = halo ? 7 : 4.5;
        ctx.beginPath();
        ctx.moveTo(sx - r * 0.92, sy); ctx.lineTo(sx - r * 0.42, sy);
        ctx.moveTo(sx + r * 0.42, sy); ctx.lineTo(sx + r * 0.92, sy);
        ctx.moveTo(sx, sy + r * 0.68); ctx.lineTo(sx, sy + r * 0.92);
        ctx.stroke();
      });

      if (apexColor) {
        ctx.fillStyle = apexColor;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
    ctx.restore();
  }

  _drawBinoculars(ctx, w, h) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w * 0.28, h * 0.44);
    const sep = r * 0.72;
    const midX = Math.round(cx);
    const outerMax = Math.hypot(w, h);

    const drawLensHalf = (clipX, clipW, lensCx) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipX, 0, clipW, h);
      ctx.clip();

      // Subtle coated-glass radial tint inside the lens
      const glassGrad = ctx.createRadialGradient(lensCx, cy, r * 0.40, lensCx, cy, r);
      glassGrad.addColorStop(0, 'rgba(235, 244, 248, 0.025)');
      glassGrad.addColorStop(1, 'rgba(6, 10, 12, 0.18)');
      ctx.fillStyle = glassGrad;
      ctx.fillRect(clipX, 0, clipW, h);

      // Soft optical eye-relief blur around lens rim (matching gunner scope)
      const rimGrad = ctx.createRadialGradient(lensCx, cy, r * 0.72, lensCx, cy, r * 1.04);
      rimGrad.addColorStop(0.0, 'rgba(2, 3, 5, 0)');
      rimGrad.addColorStop(0.42, 'rgba(2, 3, 5, 0.14)');
      rimGrad.addColorStop(0.70, 'rgba(2, 3, 5, 0.48)');
      rimGrad.addColorStop(0.88, 'rgba(2, 3, 5, 0.86)');
      rimGrad.addColorStop(1.0, 'rgba(2, 3, 5, 0.985)');
      ctx.fillStyle = rimGrad;
      ctx.fillRect(clipX, 0, clipW, h);

      // Subtle outer eyepiece feather outside lens radius
      const farGrad = ctx.createRadialGradient(lensCx, cy, r * 0.98, lensCx, cy, outerMax * 0.65);
      farGrad.addColorStop(0.0, 'rgba(2, 3, 5, 0)');
      farGrad.addColorStop(0.18, 'rgba(2, 3, 5, 0.72)');
      farGrad.addColorStop(1.0, 'rgba(1, 2, 4, 0.96)');
      ctx.fillStyle = farGrad;
      ctx.fillRect(clipX, 0, clipW, h);
      ctx.restore();
    };

    ctx.save();
    // Seamless figure-8 optical blur (zero seam along x = midX)
    drawLensHalf(0, midX, cx - sep);
    drawLensHalf(midX, w - midX, cx + sep);

    // Clean mil-style range crosshair
    ctx.strokeStyle = 'rgba(255, 228, 150, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 56, cy);
    ctx.lineTo(cx - 10, cy);
    ctx.moveTo(cx + 10, cy);
    ctx.lineTo(cx + 56, cy);
    ctx.moveTo(cx, cy - 18);
    ctx.lineTo(cx, cy - 6);
    ctx.moveTo(cx, cy + 6);
    ctx.lineTo(cx, cy + 36);
    for (let i = -2; i <= 2; i++) {
      if (i === 0) continue;
      const tx = cx + i * 20;
      ctx.moveTo(tx, cy - 4);
      ctx.lineTo(tx, cy + 4);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawClosedCupolaFrame(ctx, w, h, compact) {
    // Narrow armored cupola periscope opening lowered so the reticle sits comfortably in view
    const left = Math.floor(w * (compact ? 0.09 : 0.11));
    const right = w - left;
    const top = Math.floor(h * (compact ? 0.34 : 0.35));
    const bottom = Math.floor(h * (compact ? 0.74 : 0.75));
    const slitW = right - left;
    const slitH = bottom - top;

    ctx.save();
    // Deep dark outer surround (matching eyepiece surround)
    ctx.fillStyle = 'rgba(3, 5, 7, 0.97)';
    ctx.fillRect(0, 0, w, top);
    ctx.fillRect(0, bottom, w, h - bottom);
    ctx.fillRect(0, top, left, slitH);
    ctx.fillRect(right, top, w - right, slitH);

    // Clip soft periscope glass tint and eye-relief edge blurs inside slit
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, slitW, slitH);
    ctx.clip();

    // Faint periscope green armored-glass tint
    ctx.fillStyle = 'rgba(130, 195, 145, 0.045)';
    ctx.fillRect(left, top, slitW, slitH);

    const blurY = Math.round(slitH * 0.16);
    const blurX = Math.round(slitW * 0.14);
    const addStops = (g) => {
      g.addColorStop(0.0, 'rgba(3, 5, 7, 0.97)');
      g.addColorStop(0.35, 'rgba(3, 5, 7, 0.55)');
      g.addColorStop(0.70, 'rgba(3, 5, 7, 0.16)');
      g.addColorStop(1.0, 'rgba(3, 5, 7, 0)');
      return g;
    };

    // Top blur
    ctx.fillStyle = addStops(ctx.createLinearGradient(0, top, 0, top + blurY));
    ctx.fillRect(left, top, slitW, blurY);
    // Bottom blur
    ctx.fillStyle = addStops(ctx.createLinearGradient(0, bottom, 0, bottom - blurY));
    ctx.fillRect(left, bottom - blurY, slitW, blurY);
    // Left blur
    ctx.fillStyle = addStops(ctx.createLinearGradient(left, 0, left + blurX, 0));
    ctx.fillRect(left, top, blurX, slitH);
    // Right blur
    ctx.fillStyle = addStops(ctx.createLinearGradient(right, 0, right - blurX, 0));
    ctx.fillRect(right - blurX, top, blurX, slitH);

    // Subtle elliptical corner-softening vignette
    ctx.save();
    ctx.translate(left + slitW * 0.5, top + slitH * 0.5);
    ctx.scale(slitW * 0.56, slitH * 0.56);
    const cornerGrad = ctx.createRadialGradient(0, 0, 0.58, 0, 0, 1.0);
    cornerGrad.addColorStop(0.0, 'rgba(3, 5, 7, 0)');
    cornerGrad.addColorStop(0.67, 'rgba(3, 5, 7, 0.35)');
    cornerGrad.addColorStop(1.0, 'rgba(3, 5, 7, 0.85)');
    ctx.fillStyle = cornerGrad;
    ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
    ctx.restore();
    ctx.restore();
    ctx.restore();
  }

  _drawCapMarkers(ctx, w, h, projectedCaps, compact) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = compact ? 13 : 15;
    ctx.save();
    for (const cap of projectedCaps) {
      const sp = cap.screen;
      if (!sp || !sp.inFront) continue;
      if (sp.x < -30 || sp.x > w + 30 || sp.y < -30 || sp.y > h + 30) continue;
      const x = Math.max(26, Math.min(w - 26, sp.x));
      const y = Math.max(48, Math.min(h - 48, sp.y));
      const distFromCenter = Math.hypot(x - cx, y - cy);
      const alpha = distFromCenter < 95 ? 0.30 : 0.88;
      const col = cap.contested
        ? '#ffd24d'
        : cap.owner === 'blue'
          ? '#4ca3ff'
          : cap.owner === 'red'
            ? '#ff6b5c'
            : '#e6eef7';

      ctx.save();
      ctx.globalAlpha = alpha;
      // Diamond shield
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(10, 15, 22, 0.82)';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Subtle capture progress arc around diamond if actively contested/capturing
      const pFrac = Math.min(1, Math.abs(cap.progress || 0) / 100);
      if (pFrac > 0.02 && pFrac < 0.99) {
        const pCol = (cap.progress || 0) > 0 ? '#4ca3ff' : '#ff6b5c';
        ctx.strokeStyle = pCol;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(x, y, r + 4, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * pFrac);
        ctx.stroke();
      }

      // Letter A / B / C
      ctx.font = `900 ${compact ? 11 : 13}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = col;
      ctx.fillText(cap.id, x, y + 0.5);

      // Distance underneath
      ctx.font = `700 ${compact ? 10 : 11}px monospace`;
      ctx.textBaseline = 'top';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'round';
      ctx.strokeText(`${cap.dist}m`, x, y + r + 3);
      ctx.fillStyle = '#f0f6fc';
      ctx.fillText(`${cap.dist}m`, x, y + r + 3);
      ctx.restore();
    }
    ctx.restore();
  }

  _drawTankMarker(ctx, item, compact) {
    const { tank, screen, isAlly, dist } = item;
    if (screen.y < -20) return;
    ctx.save();
    const liftPx = compact ? 30 : 34;
    const x = screen.x;
    const y = Math.max(52, screen.y - liftPx);
    const col = isAlly ? '#5eb0ff' : '#ff5b4d';

    // Enlarged inverted triangle pointer (▼) lifted above hull & reticle
    const tw = compact ? 9 : 8.5;
    const th = compact ? 13 : 12;
    ctx.fillStyle = col;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - tw, y - th);
    ctx.lineTo(x + tw, y - th);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Enlarged HP bar above triangle
    const bw = compact ? 52 : 50;
    const bh = 6;
    const barY = y - th - 9;
    const pct = tank.maxHp > 0 ? Math.max(0, Math.min(1, tank.hp / tank.maxHp)) : 0;
    ctx.fillStyle = 'rgba(6, 10, 14, 0.80)';
    ctx.fillRect(x - bw * 0.5, barY, bw, bh);
    ctx.fillStyle = col;
    ctx.fillRect(x - bw * 0.5, barY, bw * pct, bh);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - bw * 0.5, barY, bw, bh);

    // High-contrast distance label above HP bar
    const label = `${dist}m`;
    ctx.font = `800 ${compact ? 15 : 14}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.84)';
    ctx.lineWidth = 3.4;
    ctx.lineJoin = 'round';
    ctx.strokeText(label, x, barY - 4);
    ctx.fillStyle = '#f4f9ff';
    ctx.fillText(label, x, barY - 4);
    ctx.restore();
  }

  _drawReticle(ctx, w, h, self, aimScreen, targetScreen, yawLag, dispersionRad, penPreview, showPenMarker, zoomed, compact = false, optics = 'allied') {
    const tgtOn = Boolean(targetScreen && targetScreen.inFront);
    const tx = tgtOn ? targetScreen.x : w * 0.5;
    const ty = tgtOn ? targetScreen.y : h * 0.5;
    const aimOn = Boolean(
      aimScreen && aimScreen.inFront &&
      aimScreen.x >= -24 && aimScreen.x <= w + 24 &&
      aimScreen.y >= -24 && aimScreen.y <= h + 24
    );
    const sep = aimOn ? Math.hypot(aimScreen.x - tx, aimScreen.y - ty) : Infinity;
    const aligned = aimOn && sep <= 16;

    ctx.save();

    // 1. Subtle desired-target cursor (only while turret is still slewing or gun is off-screen)
    if (!aimOn || !aligned) {
      const armIn = 18;
      const armOut = compact ? 38 : 42;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(tx - armOut, ty); ctx.lineTo(tx - armIn, ty);
      ctx.moveTo(tx + armIn, ty); ctx.lineTo(tx + armOut, ty);
      ctx.moveTo(tx, ty - armOut); ctx.lineTo(tx, ty - armIn);
      ctx.moveTo(tx, ty + armIn); ctx.lineTo(tx, ty + armOut);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(235, 245, 255, 0.62)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(tx - armOut, ty); ctx.lineTo(tx - armIn, ty);
      ctx.moveTo(tx + armIn, ty); ctx.lineTo(tx + armOut, ty);
      ctx.moveTo(tx, ty - armOut); ctx.lineTo(tx, ty - armIn);
      ctx.moveTo(tx, ty + armIn); ctx.lineTo(tx, ty + armOut);
      ctx.stroke();

      if (!aimOn) {
        const turnLeft = yawLag > 0;
        const cx = turnLeft ? tx - (armOut + 12) : tx + (armOut + 12);
        const dir = turnLeft ? -1 : 1;
        ctx.strokeStyle = 'rgba(255, 210, 77, 0.82)';
        ctx.lineWidth = 2.0;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - dir * 8, ty - 12);
        ctx.lineTo(cx + dir * 4, ty);
        ctx.lineTo(cx - dir * 8, ty + 12);
        ctx.stroke();
        ctx.restore();
        return;
      }
    }

    const x = aimScreen.x;
    const y = aimScreen.y;
    const reloading = self.reloadTimer > 0;

    // 2. Dispersion / reload ring matched to reticle line weight & dark halo
    const minDisp = compact ? 52 : 58;
    const maxDisp = compact ? 150 : 168;
    const dispPx = Math.max(minDisp, Math.min(maxDisp, dispersionRad * (zoomed ? 3800 : 2500)));

    if (reloading) ctx.setLineDash([8, 7]);
    ctx.beginPath();
    ctx.arc(x, y, dispPx, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.strokeStyle = reloading
      ? 'rgba(255, 168, 86, 0.62)'
      : aligned
        ? 'rgba(77, 255, 145, 0.52)'
        : 'rgba(255, 224, 130, 0.50)';
    ctx.lineWidth = 1.15;
    ctx.stroke();
    ctx.setLineDash([]);

    // 3. Transplanted national gunner reticle at live gun-barrel bore (larger span, fine crisp lines)
    const S = compact ? 78 : 88;
    const baseCol = reloading
      ? 'rgba(255, 168, 86, 0.62)'
      : aligned
        ? 'rgba(255, 244, 210, 0.90)'
        : 'rgba(255, 224, 130, 0.72)';
    let apexCol = baseCol;
    if (showPenMarker && penPreview) {
      if (penPreview.marker === 'pen') apexCol = '#4dff91';
      else if (penPreview.marker === 'marginal') apexCol = '#ffd24d';
      else apexCol = '#ff5b4d';
    }

    const drawSight = (fn) => {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      fn(true);
      ctx.strokeStyle = baseCol;
      ctx.fillStyle = baseCol;
      fn(false);
    };

    const traceTri = (cx, tipY, hw, hh) => {
      ctx.beginPath();
      ctx.moveTo(cx, tipY);
      ctx.lineTo(cx - hw, tipY + hh);
      ctx.lineTo(cx + hw, tipY + hh);
      ctx.closePath();
    };

    const fillApexTri = (hw, hh) => {
      traceTri(x, y, hw, hh);
      ctx.fillStyle = apexCol;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    };

    if (optics === 'german') {
      // German Zeiss T.Z.F. style: △ △ △  ▲  △ △ △ + upper range-drum arc
      const step = S * 0.28;
      drawSight((halo) => {
        ctx.lineWidth = halo ? 2.2 : 1.15;
        ctx.beginPath();
        ctx.moveTo(x - S, y + 1.5);
        ctx.lineTo(x - 16, y + 1.5);
        ctx.moveTo(x + 16, y + 1.5);
        ctx.lineTo(x + S, y + 1.5);
        ctx.stroke();

        // Flanking crisp hollow stadia triangles (△)
        for (let i = -3; i <= 3; i++) {
          if (i === 0) continue;
          traceTri(x + i * step, y + 3, 3.8, 7.8);
          ctx.stroke();
        }

        // Subtle upper Zeiss range-drum arc with 5 fine ticks
        const arcR = S * 0.84;
        ctx.beginPath();
        ctx.arc(x, y, arcR, -Math.PI * 0.72, -Math.PI * 0.28);
        ctx.stroke();
        for (const a of [-0.20, -0.10, 0, 0.10, 0.20]) {
          const ang = -Math.PI * 0.5 + a;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(ang) * (arcR - 3.5), y + Math.sin(ang) * (arcR - 3.5));
          ctx.lineTo(x + Math.cos(ang) * (arcR + 3.5), y + Math.sin(ang) * (arcR + 3.5));
          ctx.stroke();
        }
      });

      // Sleek central aiming triangle (▲) tinted by penetration marker
      fillApexTri(6.2, 13.5);
    } else if (optics === 'soviet') {
      // Soviet TSh-16 style: | △ | △ | ▲ | △ | △ | + vertical ballistic drop stem
      const step = S * 0.19;
      drawSight((halo) => {
        ctx.lineWidth = halo ? 2.2 : 1.15;
        ctx.beginPath();
        ctx.moveTo(x - S * 1.06, y);
        ctx.lineTo(x - 14, y);
        ctx.moveTo(x + 14, y);
        ctx.lineTo(x + S * 1.06, y);
        ctx.stroke();

        // Alternating | and hollow △ horizontal lead gauge
        for (const side of [-1, 1]) {
          for (let k = 1; k <= 5; k++) {
            const gx = x + side * (k * step);
            if (k % 2 === 1) {
              ctx.beginPath();
              ctx.moveTo(gx, y - 7);
              ctx.lineTo(gx, y + 7);
              ctx.stroke();
            } else {
              traceTri(gx, y + 2, 3.8, 7.8);
              ctx.stroke();
            }
          }
        }

        // Vertical ballistic drop stem with 3 fine ticks
        ctx.beginPath();
        ctx.moveTo(x, y + 16);
        ctx.lineTo(x, y + S * 0.76);
        ctx.moveTo(x - 7, y + S * 0.34);
        ctx.lineTo(x + 7, y + S * 0.34);
        ctx.moveTo(x - 10, y + S * 0.50);
        ctx.lineTo(x + 10, y + S * 0.50);
        ctx.moveTo(x - 13, y + S * 0.66);
        ctx.lineTo(x + 13, y + S * 0.66);
        ctx.stroke();
      });

      // Sleek central aiming triangle (▲) tinted by penetration marker
      fillApexTri(6.0, 12.5);
    } else {
      // Allied (USA M71D / UK No.50) & Japanese (九七式) classic framing posts + fine crosshair
      drawSight((halo) => {
        ctx.lineWidth = halo ? 2.1 : 1.1;
        ctx.beginPath();
        ctx.moveTo(x - S * 0.58, y);
        ctx.lineTo(x - 14, y);
        ctx.moveTo(x + 14, y);
        ctx.lineTo(x + S * 0.58, y);
        ctx.moveTo(x, y - S * 0.54);
        ctx.lineTo(x, y - 14);
        ctx.moveTo(x, y + 14);
        ctx.lineTo(x, y + S * 0.58);
        // Horizontal lead ticks
        ctx.moveTo(x - S * 0.26, y - 5);
        ctx.lineTo(x - S * 0.26, y + 5);
        ctx.moveTo(x + S * 0.26, y - 5);
        ctx.lineTo(x + S * 0.26, y + 5);
        ctx.moveTo(x - S * 0.44, y - 7);
        ctx.lineTo(x - S * 0.44, y + 7);
        ctx.moveTo(x + S * 0.44, y - 7);
        ctx.lineTo(x + S * 0.44, y + 7);
        // 3 vertical ballistic drop ticks
        ctx.moveTo(x - 6, y + S * 0.26);
        ctx.lineTo(x + 6, y + S * 0.26);
        ctx.moveTo(x - 9, y + S * 0.40);
        ctx.lineTo(x + 9, y + S * 0.40);
        ctx.moveTo(x - 12, y + S * 0.54);
        ctx.lineTo(x + 12, y + S * 0.54);
        ctx.stroke();

        // Sleeker outer framing posts
        ctx.lineWidth = halo ? 3.4 : 2.2;
        ctx.beginPath();
        ctx.moveTo(x - S * 1.06, y);
        ctx.lineTo(x - S * 0.58, y);
        ctx.moveTo(x + S * 0.58, y);
        ctx.lineTo(x + S * 1.06, y);
        ctx.moveTo(x, y + S * 0.58);
        ctx.lineTo(x, y + S * 0.94);
        ctx.stroke();
      });

      // Crisp central aiming dot tinted by penetration marker
      ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = apexCol;
      ctx.beginPath();
      ctx.arc(x, y, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawHitMarker(ctx, pos, hm) {
    const alpha = Math.min(1, hm.timer / 0.35);
    const col = hm.outcome === 'kill'
      ? `rgba(255, 78, 66, ${alpha})`
      : hm.outcome === 'ricochet'
        ? `rgba(255, 210, 77, ${alpha})`
        : `rgba(77, 255, 145, ${alpha})`;
    const rIn = hm.outcome === 'kill' ? 12 : 11;
    const rOut = hm.outcome === 'kill' ? 34 : 28;

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.strokeStyle = col;
    ctx.lineWidth = hm.outcome === 'kill' ? 3.8 : 3.0;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(dx * rIn, dy * rIn);
      ctx.lineTo(dx * rOut, dy * rOut);
      ctx.stroke();
    }
    if (hm.outcome === 'kill') {
      ctx.beginPath();
      ctx.arc(0, 0, rOut + 7, 0, Math.PI * 2);
      ctx.stroke();
    } else if (hm.outcome === 'pen' && hm.damage > 0) {
      ctx.font = '800 14px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillText(`-${hm.damage}`, rOut + 7, -rIn + 1);
      ctx.fillStyle = col;
      ctx.fillText(`-${hm.damage}`, rOut + 6, -rIn);
    }
    ctx.restore();
  }

  _drawDamageIndicators(ctx, w, h, list) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.24;
    ctx.save();
    for (const d of list) {
      // Keep center-screen arc punchy (1.3s) while compass ring marker lingers longer
      const centerRem = d.timer - Math.max(0, (d.maxTimer || 1.3) - 1.3);
      if (centerRem <= 0) continue;
      const alpha = Math.max(0, Math.min(1, centerRem / 1.3));
      // Canvas angle: -PI/2 is forward (top). relAngle > 0 means attacker to the right.
      const ang = -Math.PI / 2 + d.relAngle;
      ctx.strokeStyle = d.outcome === 'ricochet'
        ? `rgba(255, 210, 77, ${alpha * 0.85})`
        : `rgba(255, 65, 54, ${alpha * 0.9})`;
      ctx.lineWidth = d.outcome === 'ricochet' ? 5 : 7;
      ctx.beginPath();
      ctx.arc(cx, cy, r, ang - 0.34, ang + 0.34);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawKillFeed(ctx, w, killFeed, compact, isTouch = false) {
    const mapSize = isTouch ? 92 : (compact ? 116 : 172);
    const xRight = isTouch ? w - 12 : w - 16;
    let y = (isTouch ? 10 : 14) + mapSize + (isTouch ? 8 : 10);
    ctx.save();
    ctx.font = `700 ${isTouch ? 9 : (compact ? 10 : 11)}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const items = killFeed.slice(isTouch ? -2 : -4);
    for (const entry of items) {
      const alpha = Math.min(1, entry.timer / 1.5);
      const txt = `${entry.killer} 💥 ${entry.victim}`;
      const tw = ctx.measureText(txt).width;
      const bh = isTouch ? 17 : 20;
      ctx.fillStyle = `rgba(10, 16, 22, ${0.68 * alpha})`;
      ctx.fillRect(xRight - tw - 10, y, tw + 10, bh);
      ctx.fillStyle = entry.isPlayerKill
        ? `rgba(77, 255, 145, ${alpha})`
        : entry.isPlayerDeath
          ? `rgba(255, 107, 92, ${alpha})`
          : `rgba(235, 242, 248, ${alpha})`;
      ctx.fillText(txt, xRight - 5, y + bh * 0.5);
      y += bh + (isTouch ? 3 : 4);
    }
    ctx.restore();
  }

  _drawScoreBar(ctx, w, snapshot, self, compact) {
    const mode = snapshot.mode;
    const match = snapshot.match;
    const mm = match?.remainingSec != null ? Math.floor(match.remainingSec / 60) : 0;
    const ss = match?.remainingSec != null ? String(match.remainingSec % 60).padStart(2, '0') : '00';
    const timeText = match?.remainingSec != null ? `${mm}:${ss}` : '--:--';

    ctx.save();
    const bw = compact ? 240 : 310;
    const bh = 28;
    ctx.fillStyle = 'rgba(8, 14, 20, 0.78)';
    ctx.fillRect((w - bw) * 0.5, 10, bw, bh);
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.28)';
    ctx.strokeRect((w - bw) * 0.5, 10, bw, bh);

    ctx.font = `700 ${compact ? 11 : 12}px monospace`;
    ctx.textBaseline = 'middle';
    const cy = 24;
    if (mode?.hasCapZones) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#5eb0ff';
      ctx.fillText(`BLUE ${snapshot.teams?.blueScore ?? 0}`, (w - bw) * 0.5 + 10, cy);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe082';
      ctx.fillText(`${timeText}`, w * 0.5, cy);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ff7a6b';
      ctx.fillText(`${snapshot.teams?.redScore ?? 0} RED`, (w + bw) * 0.5 - 10, cy);
    } else if (mode?.isTeamMode) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#5eb0ff';
      ctx.fillText(`BLUE ${snapshot.teams?.blueKills ?? 0}`, (w - bw) * 0.5 + 10, cy);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe082';
      ctx.fillText(`${timeText}`, w * 0.5, cy);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ff7a6b';
      ctx.fillText(`${snapshot.teams?.redKills ?? 0} RED`, (w + bw) * 0.5 - 10, cy);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe082';
      ctx.fillText(`DM  |  K:${self.kills} D:${self.deaths}  |  ${timeText}`, w * 0.5, cy);
    }

    // A/B/C zone pills with live capture progress fill below score bar
    if (mode?.hasCapZones && snapshot.capZones) {
      const startX = w * 0.5 - 66;
      snapshot.capZones.forEach((cz, idx) => {
        const px = startX + idx * 46;
        const col = cz.contested ? '#ffd24d' : cz.owner === 'blue' ? '#4ca3ff' : cz.owner === 'red' ? '#ff6b5c' : '#9ab0c4';
        ctx.fillStyle = 'rgba(8, 14, 20, 0.8)';
        ctx.fillRect(px, 42, 38, 22);
        const pct = Math.abs(cz.progress || 0) / 100;
        if (pct > 0) {
          ctx.fillStyle = cz.progress >= 0 ? 'rgba(76, 163, 255, 0.4)' : 'rgba(255, 107, 92, 0.4)';
          ctx.fillRect(px + 1, 43, 36 * pct, 20);
        }
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(px, 42, 38, 22);
        ctx.fillStyle = col;
        ctx.font = '800 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(cz.id, px + 19, 53);
      });
    }
    ctx.restore();
  }

  _drawTeamStatusPanel(ctx, w, h, snapshot, self, compact, isTouch, topLeftOffsetY = 14) {
    const tanks = snapshot.tanks || [];
    if (tanks.length === 0) return;
    const isTeamMode = snapshot.mode?.isTeamMode !== false;

    const drawPip = (px, py, pw, ph, t, teamColor, showHp) => {
      ctx.save();
      if (!t.alive) {
        ctx.fillStyle = 'rgba(20, 26, 32, 0.72)';
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px, py, pw, ph);
        ctx.strokeStyle = 'rgba(255, 110, 96, 0.55)';
        ctx.beginPath();
        ctx.moveTo(px + 2, py + 2); ctx.lineTo(px + pw - 2, py + ph - 2);
        ctx.moveTo(px + pw - 2, py + 2); ctx.lineTo(px + 2, py + ph - 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(10, 16, 22, 0.80)';
        ctx.fillRect(px, py, pw, ph);
        const pct = showHp ? Math.max(0.15, Math.min(1, t.hp / Math.max(1, t.maxHp))) : 1;
        ctx.fillStyle = teamColor;
        ctx.fillRect(px, py, pw * pct, ph);
        if (t.id === self.id) {
          ctx.strokeStyle = '#4dff91';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(px - 0.5, py - 0.5, pw + 1, ph + 1);
        }
      }
      ctx.restore();
    };

    if (isTouch) {
      // Compact single-strip bar right below _drawMobileStatusPanel (y: 44..128)
      const x = 12;
      const y = 132;
      const pw = 216;
      const ph = 30;
      ctx.save();
      ctx.fillStyle = 'rgba(9, 15, 22, 0.78)';
      ctx.fillRect(x, y, pw, ph);
      ctx.strokeStyle = 'rgba(130, 190, 240, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x, y, pw, ph);

      if (isTeamMode) {
        const blue = tanks.filter((t) => t.team === 'blue');
        const red = tanks.filter((t) => t.team === 'red');
        const bAlive = blue.filter((t) => t.alive).length;
        const rAlive = red.filter((t) => t.alive).length;
        // Split top accent bar
        ctx.fillStyle = 'rgba(94, 176, 255, 0.75)';
        ctx.fillRect(x, y, pw * 0.5, 2);
        ctx.fillStyle = 'rgba(255, 107, 92, 0.75)';
        ctx.fillRect(x + pw * 0.5, y, pw * 0.5, 2);

        ctx.textBaseline = 'middle';
        ctx.font = '800 9.5px monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#5eb0ff';
        ctx.fillText(`B ${bAlive}/${blue.length}`, x + 6, y + 10.5);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#ff6b5c';
        ctx.fillText(`${rAlive}/${red.length} R`, x + pw - 6, y + 10.5);
        ctx.textAlign = 'center';
        ctx.font = '700 8px monospace';
        ctx.fillStyle = 'rgba(200, 216, 232, 0.55)';
        ctx.fillText('VS', x + pw * 0.5, y + 10.5);

        const maxSide = Math.max(1, blue.length, red.length);
        const pipGap = 2;
        const halfW = pw * 0.5 - 10;
        const pipW = Math.max(5, Math.min(12, Math.floor((halfW - pipGap * (maxSide - 1)) / maxSide)));
        const pipY = y + 19;
        blue.forEach((t, idx) => drawPip(x + 6 + idx * (pipW + pipGap), pipY, pipW, 6, t, '#5eb0ff', t.team === self.team));
        red.forEach((t, idx) => drawPip(x + pw - 6 - pipW - idx * (pipW + pipGap), pipY, pipW, 6, t, '#ff6b5c', t.team === self.team));
      } else {
        const aliveCnt = tanks.filter((t) => t.alive).length;
        ctx.textBaseline = 'middle';
        ctx.font = '800 9.5px monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#dce8f4';
        ctx.fillText(`生存 ${aliveCnt}/${tanks.length}`, x + 6, y + 10.5);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#ffe082';
        ctx.fillText(`撃破 ${self.kills || 0}`, x + pw - 6, y + 10.5);
        const pipGap = 2;
        const pipW = Math.max(4, Math.min(11, Math.floor((pw - 12 - pipGap * (tanks.length - 1)) / Math.max(1, tanks.length))));
        tanks.forEach((t, idx) => drawPip(x + 6 + idx * (pipW + pipGap), y + 19, pipW, 6, t, t.id === self.id ? '#4dff91' : '#e08b63', t.id === self.id));
      }
      ctx.restore();
      return;
    }

    // Desktop / Gamepad top-left panel
    const x = 16;
    const y = topLeftOffsetY;
    const pw = compact ? 236 : 272;
    ctx.save();

    if (isTeamMode) {
      const blue = tanks.filter((t) => t.team === 'blue');
      const red = tanks.filter((t) => t.team === 'red');
      const bAlive = blue.filter((t) => t.alive).length;
      const rAlive = red.filter((t) => t.alive).length;
      const maxSide = Math.max(blue.length, red.length);
      const compactPips = maxSide > 5;
      const headerH = 24;
      const rowH = compact ? 16 : 18;
      const bodyH = compactPips
        ? (Math.ceil(maxSide / 5) * 14 + 10)
        : (maxSide * rowH + 8);
      const ph = headerH + bodyH;

      ctx.fillStyle = 'rgba(9, 15, 22, 0.78)';
      ctx.fillRect(x, y, pw, ph);
      ctx.strokeStyle = 'rgba(130, 190, 240, 0.28)';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(x, y, pw, ph);
      // Blue / Red split top accent strip
      ctx.fillStyle = 'rgba(94, 176, 255, 0.78)';
      ctx.fillRect(x, y, pw * 0.5, 2.5);
      ctx.fillStyle = 'rgba(255, 107, 92, 0.78)';
      ctx.fillRect(x + pw * 0.5, y, pw * 0.5, 2.5);

      ctx.textBaseline = 'middle';
      ctx.font = `800 ${compact ? 10 : 11}px monospace`;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#5eb0ff';
      ctx.fillText(`BLUE ${bAlive}/${blue.length}`, x + 8, y + 13);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ff6b5c';
      ctx.fillText(`${rAlive}/${red.length} RED`, x + pw - 8, y + 13);
      ctx.textAlign = 'center';
      ctx.font = '700 9px monospace';
      ctx.fillStyle = 'rgba(190, 210, 228, 0.58)';
      ctx.fillText('VS', x + pw * 0.5, y + 13);

      // Divider
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 6, y + headerH);
      ctx.lineTo(x + pw - 6, y + headerH);
      ctx.moveTo(x + pw * 0.5, y + headerH + 3);
      ctx.lineTo(x + pw * 0.5, y + ph - 5);
      ctx.stroke();

      if (compactPips) {
        // 6v6..10v10 compact 5-per-row pip grid
        const pipGap = 4;
        const colW = pw * 0.5 - 16;
        const pipW = Math.floor((colW - pipGap * 4) / 5);
        blue.forEach((t, idx) => {
          const col = idx % 5;
          const row = Math.floor(idx / 5);
          drawPip(x + 8 + col * (pipW + pipGap), y + headerH + 6 + row * 14, pipW, 9, t, '#5eb0ff', t.team === self.team);
        });
        red.forEach((t, idx) => {
          const col = idx % 5;
          const row = Math.floor(idx / 5);
          drawPip(x + pw * 0.5 + 8 + col * (pipW + pipGap), y + headerH + 6 + row * 14, pipW, 9, t, '#ff6b5c', t.team === self.team);
        });
      } else {
        // 2-column compact roster (up to 5v5)
        const colW = pw * 0.5 - 10;
        const drawTeamColumn = (list, colX, teamCol, isAllyTeam) => {
          list.forEach((t, idx) => {
            const ry = y + headerH + 4 + idx * rowH + rowH * 0.5;
            const spec = getTankSpec(t.tankType);
            const isSelf = t.id === self.id;
            const dotCol = !t.alive ? 'rgba(130,140,150,0.45)' : (isSelf ? '#4dff91' : teamCol);
            ctx.fillStyle = dotCol;
            ctx.beginPath();
            ctx.arc(colX + 4, ry, isSelf ? 3.5 : 2.8, 0, Math.PI * 2);
            ctx.fill();

            ctx.textAlign = 'left';
            ctx.font = `${isSelf ? 800 : 700} ${compact ? 9.5 : 10.5}px sans-serif`;
            ctx.fillStyle = !t.alive
              ? 'rgba(160, 172, 184, 0.48)'
              : (isSelf ? '#ffe082' : '#d8e4f0');
            const nameMaxW = t.alive ? (isAllyTeam ? colW - 44 : colW - 14) : colW - 34;
            ctx.fillText(spec.shortName, colX + 11, ry + 0.5, nameMaxW);

            if (!t.alive) {
              ctx.textAlign = 'right';
              ctx.font = '700 9px monospace';
              ctx.fillStyle = '#ff9185';
              ctx.fillText(`${Math.ceil(t.respawnTimer || 0)}s`, colX + colW - 2, ry + 0.5);
            } else if (isAllyTeam) {
              // Show slim HP bar ONLY for allied team (preserves enemy HP fog-of-war)
              const bw = 28;
              const bx = colX + colW - bw - 2;
              const hpPct = Math.max(0, Math.min(1, t.hp / Math.max(1, t.maxHp)));
              ctx.fillStyle = 'rgba(255,255,255,0.12)';
              ctx.fillRect(bx, ry - 2.5, bw, 5);
              ctx.fillStyle = hpPct > 0.5 ? '#4dff91' : hpPct > 0.25 ? '#ffd24d' : '#ff5b4d';
              ctx.fillRect(bx, ry - 2.5, bw * hpPct, 5);
            }
          });
        };
        drawTeamColumn(blue, x + 6, '#5eb0ff', self.team === 'blue');
        drawTeamColumn(red, x + pw * 0.5 + 4, '#ff6b5c', self.team === 'red');
      }
    } else {
      // Deathmatch (FFA): alive count + pip strip + top 3 kill leaders
      const aliveCnt = tanks.filter((t) => t.alive).length;
      const leaders = [...tanks].sort((a, b) => (b.kills || 0) - (a.kills || 0) || (b.damageDealt || 0) - (a.damageDealt || 0)).slice(0, 3);
      const headerH = 24;
      const ph = headerH + 16 + leaders.length * 16 + 6;
      ctx.fillStyle = 'rgba(9, 15, 22, 0.78)';
      ctx.fillRect(x, y, pw, ph);
      ctx.strokeStyle = 'rgba(130, 190, 240, 0.28)';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(x, y, pw, ph);
      ctx.fillStyle = 'rgba(240, 191, 98, 0.72)';
      ctx.fillRect(x, y, pw, 2.5);

      ctx.textBaseline = 'middle';
      ctx.font = `800 ${compact ? 10 : 11}px monospace`;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#dce8f4';
      ctx.fillText(`生存 ${aliveCnt}/${tanks.length}`, x + 8, y + 13);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffe082';
      ctx.fillText(`撃破 ${self.kills || 0}`, x + pw - 8, y + 13);

      const pipGap = 3;
      const pipW = Math.max(5, Math.min(16, Math.floor((pw - 16 - pipGap * (tanks.length - 1)) / Math.max(1, tanks.length))));
      tanks.forEach((t, idx) => {
        drawPip(x + 8 + idx * (pipW + pipGap), y + headerH + 3, pipW, 8, t, t.id === self.id ? '#4dff91' : '#e08b63', t.id === self.id);
      });

      leaders.forEach((t, idx) => {
        const ry = y + headerH + 22 + idx * 16;
        const isSelf = t.id === self.id;
        ctx.textAlign = 'left';
        ctx.font = `${isSelf ? 800 : 700} 10px sans-serif`;
        ctx.fillStyle = isSelf ? '#4dff91' : (t.alive ? '#dce8f4' : 'rgba(160,172,184,0.52)');
        ctx.fillText(`${idx + 1}. ${t.name}`, x + 8, ry, pw - 52);
        ctx.textAlign = 'right';
        ctx.font = '700 10px monospace';
        ctx.fillStyle = '#ffe082';
        ctx.fillText(`${t.kills || 0}K`, x + pw - 8, ry);
      });
    }
    ctx.restore();
  }

  _drawStatusPanel(ctx, w, h, self, spec, viewMode, lastHit, compact, isTouch, damageIndicators = []) {
    const pw = isTouch ? 256 : (compact ? 256 : 336);
    const ph = isTouch ? 152 : (compact ? 148 : 188);
    const x = 16;
    const y = h - ph - (isTouch ? 152 : 16);
    const hpPct = Math.max(0, Math.min(1, self.hp / Math.max(1, self.maxHp)));

    // Right-to-left geometry so columns read: 速度・ダメージ | 車体 | ギア・HP
    const gearColW = isTouch ? 24 : (compact ? 24 : 30);
    const hpColW = isTouch ? 18 : (compact ? 18 : 24);
    const rightPad = compact ? 7 : 10;
    const ghGap = compact ? 5 : 7;
    const leftPad = compact ? 6 : 9;
    const rightZoneW = leftPad + gearColW + ghGap + hpColW + rightPad;
    const div2X = x + pw - rightZoneW;
    const gearColX = div2X + leftPad;
    const hpColX = gearColX + gearColW + ghGap;

    const dollW = isTouch ? 80 : (compact ? 84 : 114);
    const div1X = div2X - dollW;

    const tx = x + (compact ? 8 : 10);
    const tw = div1X - tx - (compact ? 8 : 10);

    const colTopY = y + (compact ? 10 : 12);
    const colBotY = y + ph - (compact ? 9 : 11);
    const colH = colBotY - colTopY;

    ctx.save();
    // Console shell
    ctx.fillStyle = 'rgba(9, 15, 22, 0.84)';
    ctx.fillRect(x, y, pw, ph);
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, pw, ph);
    // Top amber accent strip
    ctx.fillStyle = 'rgba(240, 191, 98, 0.68)';
    ctx.fillRect(x, y, pw, 3);

    // --- Column 1 (Left): 速度・ダメージ (Speed & 2x2 Module Grid) ---
    const kmh = Math.round(Math.abs(self.speed) * 3.6);
    let gridTopY;
    let gridBotY;

    if (!isTouch) {
      ctx.save();
      ctx.textAlign = 'left';
      ctx.font = `800 ${compact ? 11 : 13}px monospace`;
      ctx.fillStyle = '#c8d8e8';
      ctx.fillText(spec.shortName.toUpperCase(), tx, y + (compact ? 20 : 25));

      ctx.textAlign = 'right';
      ctx.font = `800 ${compact ? 22 : 30}px monospace`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${kmh}`, tx + tw - (compact ? 28 : 36), y + (compact ? 47 : 59));
      ctx.font = `700 ${compact ? 10 : 12}px monospace`;
      ctx.fillStyle = '#90a6bc';
      ctx.fillText('km/h', tx + tw, y + (compact ? 47 : 59));

      const hDivY = y + (compact ? 60 : 77);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tx, hDivY);
      ctx.lineTo(tx + tw, hDivY);
      ctx.stroke();
      ctx.restore();

      gridTopY = y + (compact ? 69 : 89);
      gridBotY = y + ph - (compact ? 11 : 14);
    } else {
      ctx.save();
      ctx.textAlign = 'left';
      ctx.font = '800 10px monospace';
      ctx.fillStyle = '#c8d8e8';
      ctx.fillText(spec.shortName.toUpperCase(), tx, y + 18);
      ctx.textAlign = 'right';
      ctx.font = '800 12px monospace';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${kmh}km/h`, tx + tw, y + 18);

      // Slim reload bar on mobile touch (bottom-right Fire Control panel is hidden)
      const rMax = Math.max(0.1, self.reloadMax || spec.reloadSec || 5);
      const ready = self.reloadTimer <= 0;
      const reloadPct = ready ? 1 : Math.max(0, Math.min(1, 1 - self.reloadTimer / rMax));
      const rY = y + 27;
      const rH = 15;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(tx, rY, tw, rH);
      ctx.fillStyle = ready ? '#4dff91' : '#ff9f43';
      ctx.fillRect(tx, rY, tw * reloadPct, rH);
      ctx.font = '800 9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#081016';
      const clipSuffix = (self.clipSize || 1) > 1 ? ` [${self.clipLeft ?? 0}/${self.clipSize}]` : '';
      ctx.fillText(ready ? `READY${clipSuffix}` : `装填 ${self.reloadTimer.toFixed(1)}s`, tx + tw * 0.5, rY + rH * 0.5 + 0.5);

      // Compact ammo row
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.font = '800 9px monospace';
      ctx.fillStyle = self.ammoType === 'ap' ? '#ffe082' : '#9ab0c4';
      ctx.fillText(`${self.ammoType === 'ap' ? '▶' : ''}AP:${self.ammoAp}`, tx, y + 53);
      ctx.fillStyle = self.ammoType === 'he' ? '#ff9f43' : '#9ab0c4';
      ctx.fillText(`${self.ammoType === 'he' ? '▶' : ''}HE:${self.ammoHe}`, tx + 36, y + 53);
      ctx.fillStyle = '#c8d6e5';
      ctx.fillText(`S:${self.smokeCharges}`, tx + 72, y + 53);
      ctx.restore();

      gridTopY = y + 66;
      gridBotY = y + ph - 10;
    }

    // 2x2 Module Status Grid (red highlight only when damaged, no '!')
    const pills = [
      { label: self.trackTimer > 0 ? `履帯 ${self.trackTimer.toFixed(0)}s` : '履帯', bad: self.trackTimer > 0 },
      { label: '砲塔', bad: Boolean(self.turretDamaged) },
      { label: '機関', bad: Boolean(self.engineDamaged) },
      { label: '車長', bad: Boolean(self.commanderInjured) },
    ];
    const mGap = 4;
    const cellW = (tw - mGap) * 0.5;
    const mCellH = (gridBotY - gridTopY - mGap) * 0.5;
    ctx.save();
    ctx.font = `800 ${isTouch ? 10 : (compact ? 10 : 12)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    pills.forEach((p, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const px = tx + col * (cellW + mGap);
      const py = gridTopY + row * (mCellH + mGap);
      ctx.fillStyle = p.bad ? 'rgba(255, 65, 54, 0.44)' : 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(px, py, cellW, mCellH);
      ctx.strokeStyle = p.bad ? '#ff5b4d' : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = p.bad ? 1.6 : 1;
      ctx.strokeRect(px, py, cellW, mCellH);
      ctx.fillStyle = p.bad ? '#ffd4ce' : '#8ea3b8';
      ctx.fillText(p.label, px + cellW * 0.5, py + mCellH * 0.5 + 0.5);
    });
    ctx.restore();

    // Vertical dividers
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(div1X, y + 8);
    ctx.lineTo(div1X, y + ph - 8);
    ctx.moveTo(div2X, y + 8);
    ctx.lineTo(div2X, y + ph - 8);
    ctx.stroke();
    ctx.restore();

    // --- Column 2 (Middle): 車体 (Articulated Tank Silhouette & Hit-Zone Paperdoll) ---
    const dcx = div1X + dollW * 0.5;
    const dcy = y + ph * 0.50;
    const ds = isTouch ? 0.62 : (compact ? 0.66 : 0.90);
    const blinkRed = Math.floor(performance.now() / 220) % 2 === 0;
    const hullRelRot = -(self.hullYaw - self.turretYaw); // Turret always points UP; hull rotates around it

    ctx.save();
    ctx.translate(dcx, dcy);
    ctx.scale(ds, ds);

    // Subtle compass ring around silhouette
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.stroke();

    // Rotated Hull + Tracks + Engine
    ctx.save();
    ctx.rotate(hullRelRot);
    const trackBad = self.trackTimer > 0;
    const trackCol = trackBad ? (blinkRed ? '#ff5b4d' : '#aa2e24') : '#4dff91';
    ctx.fillStyle = trackBad ? 'rgba(255, 91, 77, 0.32)' : 'rgba(77, 255, 145, 0.16)';
    ctx.strokeStyle = trackCol;
    ctx.lineWidth = 1.6;
    // Left track
    ctx.fillRect(-26, -32, 9, 64);
    ctx.strokeRect(-26, -32, 9, 64);
    // Right track
    ctx.fillRect(17, -32, 9, 64);
    ctx.strokeRect(17, -32, 9, 64);

    // Main Hull body
    const hullStroke = hpPct > 0.5 ? '#7ee787' : hpPct > 0.25 ? '#ffd24d' : '#ff5b4d';
    ctx.fillStyle = hpPct > 0.5 ? 'rgba(126, 231, 135, 0.16)' : hpPct > 0.25 ? 'rgba(255, 210, 77, 0.2)' : 'rgba(255, 91, 77, 0.26)';
    ctx.strokeStyle = hullStroke;
    ctx.fillRect(-16, -29, 32, 58);
    ctx.strokeRect(-16, -29, 32, 58);

    // Front glacis arrow hint
    ctx.fillStyle = hullStroke;
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(-5, -29);
    ctx.lineTo(5, -29);
    ctx.closePath();
    ctx.fill();

    // Rear engine block
    const engBad = Boolean(self.engineDamaged);
    ctx.fillStyle = engBad ? (blinkRed ? '#ff5b4d' : '#8a231c') : 'rgba(77, 255, 145, 0.35)';
    ctx.fillRect(-11, 13, 22, 13);

    // Incoming hit-zone flash on hull face
    if (lastHit && lastHit.timer > 0) {
      const alpha = Math.min(1, lastHit.timer / 0.8);
      ctx.strokeStyle = lastHit.outcome === 'ricochet'
        ? `rgba(255, 210, 77, ${alpha})`
        : `rgba(255, 65, 54, ${alpha})`;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      if (lastHit.zone === 'rear' || lastHit.zone === 'turret_rear') {
        ctx.moveTo(-20, 34); ctx.lineTo(20, 34);
      } else if (lastHit.zone === 'side' || lastHit.zone === 'turret_side') {
        ctx.moveTo(-30, -24); ctx.lineTo(-30, 24);
        ctx.moveTo(30, -24); ctx.lineTo(30, 24);
      } else {
        ctx.moveTo(-20, -35); ctx.lineTo(20, -35);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Turret + Gun Barrel (always upright / points in aim direction)
    const turBad = Boolean(self.turretDamaged);
    ctx.strokeStyle = turBad ? '#ff6b5c' : '#b5e8c6';
    ctx.fillStyle = turBad ? 'rgba(255, 107, 92, 0.38)' : 'rgba(181, 232, 198, 0.26)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -1, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Barrel pointing UP
    ctx.strokeStyle = turBad ? '#ff6b5c' : '#b5e8c6';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(0, -45);
    ctx.stroke();
    // Commander cupola dot
    const cupCol = self.commanderInjured ? '#ff5b4d' : (self.hatchOpen ? '#4dff91' : '#7ec0ff');
    ctx.fillStyle = cupCol;
    ctx.beginPath();
    ctx.arc(-4.5, 2, 3.8, 0, Math.PI * 2);
    ctx.fill();

    // Directional incoming-fire markers around compass ring (live turret-relative bearing)
    if (damageIndicators && damageIndicators.length > 0) {
      for (const d of damageIndicators) {
        if (!d || d.timer <= 0) continue;
        const relFromTurret = d.worldYaw != null ? -(d.worldYaw - self.turretYaw) : (d.relAngle || 0);
        const ang = -Math.PI * 0.5 + relFromTurret;
        const alpha = Math.max(0, Math.min(1, d.timer / 1.1));
        const rgb = d.outcome === 'ricochet' ? '255, 210, 77' : '255, 68, 56';

        // Glowing directional arc on r=48 compass ring
        ctx.strokeStyle = `rgba(${rgb}, ${alpha * 0.9})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(0, 0, 48, ang - 0.28, ang + 0.28);
        ctx.stroke();

        // Crisp inward-pointing triangular pointer wedge
        const tipX = Math.cos(ang) * 40.5;
        const tipY = Math.sin(ang) * 40.5;
        const b1X = Math.cos(ang - 0.15) * 51.5;
        const b1Y = Math.sin(ang - 0.15) * 51.5;
        const b2X = Math.cos(ang + 0.15) * 51.5;
        const b2Y = Math.sin(ang + 0.15) * 51.5;
        ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
        ctx.strokeStyle = `rgba(0, 0, 0, ${alpha * 0.72})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(b1X, b1Y);
        ctx.lineTo(b2X, b2Y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();

    // Hit flash / Pivot / Shift label above paperdoll
    ctx.save();
    ctx.font = '800 10px sans-serif';
    ctx.textAlign = 'center';
    if (lastHit && lastHit.timer > 0) {
      ctx.fillStyle = lastHit.outcome === 'ricochet' ? '#ffd24d' : '#ff6b5c';
      ctx.fillText(lastHit.outcome === 'ricochet' ? '跳弾!' : '被弾!', dcx, y + 16);
    } else if (self.shifting) {
      ctx.fillStyle = '#ffd24d';
      ctx.fillText('SHIFT...', dcx, y + 16);
    } else if (self.pivotTurning) {
      ctx.fillStyle = '#7ec0ff';
      ctx.fillText('信地旋回', dcx, y + 16);
    } else {
      ctx.font = '700 9px monospace';
      ctx.fillStyle = 'rgba(190, 210, 228, 0.65)';
      ctx.fillText('HULL / TURRET', dcx, y + 15);
    }

    // Hatch status label beneath HULL / TURRET paperdoll
    const hatchOpen = Boolean(self.hatchOpen && !self.commanderInjured);
    const hatchLabel = self.commanderInjured ? '負傷' : (hatchOpen ? 'OPEN' : 'CLOSED');
    ctx.font = `800 ${compact ? 9 : 10}px monospace`;
    ctx.textAlign = 'center';
    ctx.fillStyle = self.commanderInjured ? '#ff7a6b' : hatchOpen ? '#4dff91' : '#7ec0ff';
    ctx.fillText(`HATCH:${hatchLabel}`, dcx, y + ph - (compact ? 9 : 11));
    ctx.restore();

    // --- Column 3 (Right): ギア・HP (Vertical Gear Bar & Vertical HP Bar) ---
    const gears = [
      { v: 4, lbl: '4' },
      { v: 3, lbl: '3' },
      { v: 2, lbl: '2' },
      { v: 1, lbl: '1' },
      { v: 0, lbl: 'N' },
      { v: -1, lbl: 'R1' },
      { v: -2, lbl: 'R2' },
    ];
    const gGap = 2;
    const cellH = (colH - gGap * (gears.length - 1)) / gears.length;
    const activeGear = self.activeGear != null ? self.activeGear : (self.gearNotch || 0);
    const cruiseGear = self.gearNotch || 0;
    ctx.save();
    ctx.font = `800 ${compact ? 9 : 11}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    gears.forEach((g, idx) => {
      const gy = colTopY + idx * (cellH + gGap);
      const isActive = g.v === activeGear;
      const isFilledStep =
        (activeGear > 0 && g.v > 0 && g.v < activeGear) ||
        (activeGear < 0 && g.v < 0 && g.v > activeGear);
      const isCruiseTarget = cruiseGear !== 0 && g.v === cruiseGear;

      ctx.fillStyle = isActive
        ? (self.shifting ? '#ffd24d' : g.v < 0 ? '#ff7a6b' : g.v === 0 ? '#7d92a8' : '#4dff91')
        : isFilledStep
          ? (activeGear < 0 ? 'rgba(255, 122, 107, 0.22)' : 'rgba(77, 255, 145, 0.22)')
          : 'rgba(255,255,255,0.08)';
      ctx.fillRect(gearColX, gy, gearColW, cellH);

      if (isCruiseTarget) {
        ctx.fillStyle = '#ffe082';
        ctx.fillRect(gearColX, gy, 3, cellH);
      }

      ctx.strokeStyle = isCruiseTarget
        ? '#ffe082'
        : isActive
          ? 'rgba(255,255,255,0.65)'
          : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = isCruiseTarget ? 1.8 : 1;
      ctx.strokeRect(gearColX, gy, gearColW, cellH);

      ctx.fillStyle = isActive ? '#081016' : (isFilledStep || isCruiseTarget ? '#d8e6f3' : '#90a4b8');
      ctx.fillText(g.lbl, gearColX + gearColW * 0.5, gy + cellH * 0.5 + 0.5);
    });
    ctx.restore();

    // Vertical HP Bar
    const hpBarTop = colTopY + (compact ? 13 : 15);
    const hpBarBot = colBotY - (compact ? 14 : 16);
    const hpBarH = hpBarBot - hpBarTop;
    const hpColCenter = hpColX + hpColW * 0.5;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${compact ? 8 : 9}px monospace`;
    ctx.fillStyle = '#90a6bc';
    ctx.fillText('HP', hpColCenter, colTopY + 5);

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(hpColX, hpBarTop, hpColW, hpBarH);
    const fillH = hpBarH * hpPct;
    ctx.fillStyle = hpPct > 0.5 ? '#35d07f' : hpPct > 0.25 ? '#f5b942' : '#ff5b4d';
    ctx.fillRect(hpColX, hpBarBot - fillH, hpColW, fillH);

    // Subtle 25% / 50% / 75% tick marks
    ctx.fillStyle = 'rgba(8,16,22,0.55)';
    for (const frac of [0.25, 0.5, 0.75]) {
      const tickY = hpBarBot - hpBarH * frac;
      ctx.fillRect(hpColX, tickY - 0.5, hpColW, 1);
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(hpColX, hpBarTop, hpColW, hpBarH);

    ctx.font = `800 ${compact ? 9 : 10}px monospace`;
    ctx.fillStyle = '#dce8f5';
    ctx.fillText(`${Math.round(self.hp)}`, hpColCenter, colBotY - 5);
    ctx.restore();
    ctx.restore();
  }

  _drawFireControlPanel(ctx, w, h, self, spec, viewMode, zoomActive, scopeMag, penPreview, targetInfo, rangefinder, showPenMarker, compact) {
    const pw = compact ? 256 : 336;
    const ph = compact ? 148 : 188;
    const x = w - pw - 16;
    const y = h - ph - 16;
    const tx = x + 14;
    const tw = pw - 28;

    ctx.save();
    ctx.fillStyle = 'rgba(9, 15, 22, 0.84)';
    ctx.fillRect(x, y, pw, ph);
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, pw, ph);
    ctx.fillStyle = 'rgba(126, 231, 135, 0.68)';
    ctx.fillRect(x, y, pw, 3);

    const open = Boolean(self.hatchOpen && !self.commanderInjured);
    const viewLabel = viewMode === 'gunner'
      ? `砲手 ${(scopeMag || 2.5).toFixed(1)}x`
      : viewMode === 'commander'
        ? (zoomActive && open ? '双眼鏡 3.2x' : open ? '車長（開）' : '車長（閉 🛡）')
        : '車体外';
    const rfTxt = rangefinder ? `${rangefinder.distM}m` : '---';
    const rfColor = rangefinder?.kind === 'tank' ? '#4dff91' : rangefinder ? '#ffe082' : '#7f97ad';

    // Row 1: View & Real-Time Rangefinder
    ctx.textAlign = 'left';
    ctx.font = `800 ${compact ? 12 : 14}px sans-serif`;
    ctx.fillStyle = '#9ed4ff';
    ctx.fillText(viewLabel, tx, y + (compact ? 22 : 28));
    ctx.textAlign = 'right';
    ctx.font = `800 ${compact ? 11 : 12}px monospace`;
    ctx.fillStyle = rfColor;
    ctx.fillText(`測距 ${rfTxt}`, tx + tw, y + (compact ? 22 : 28));

    // Row 2: Enlarged Main Gun Reload Bar (primary reload indicator for gunner optics!)
    const rMax = Math.max(0.1, self.reloadMax || spec?.reloadSec || 5);
    const ready = self.reloadTimer <= 0;
    const reloadPct = ready ? 1 : Math.max(0, Math.min(1, 1 - self.reloadTimer / rMax));
    const rY = y + (compact ? 33 : 42);
    const rH = compact ? 22 : 30;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(tx, rY, tw, rH);
    ctx.fillStyle = ready ? '#4dff91' : '#ff9f43';
    ctx.fillRect(tx, rY, tw * reloadPct, rH);
    ctx.save();
    ctx.font = `800 ${compact ? 12 : 15}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#081016';
    const clipSuffix = (self.clipSize || 1) > 1 ? ` [${self.clipLeft ?? 0}/${self.clipSize}]` : '';
    ctx.fillText(ready ? `MAIN GUN READY${clipSuffix}` : `装填中  ${self.reloadTimer.toFixed(1)}s`, tx + tw * 0.5, rY + rH * 0.5 + 0.5);
    ctx.restore();

    // Row 3: Ammo & Smoke pill strip
    const aY = rY + rH + (compact ? 9 : 12);
    const aH = compact ? 22 : 28;
    const pills = [
      { label: `AP ${self.ammoAp}`, active: self.ammoType === 'ap', col: '#ffe082' },
      { label: `HE ${self.ammoHe}`, active: self.ammoType === 'he', col: '#ff9f43' },
      // 同軸機銃は効果がなかったため廃止（歩兵戦流用向けに保持）
      // { label: `MG ${self.ammoMg}`, active: false, col: '#b8ccde' },
      { label: `SMK ${self.smokeCharges}`, active: false, col: '#9ad0ff' },
    ];
    const gap = 5;
    const pW = Math.floor((tw - gap * (pills.length - 1)) / pills.length);
    ctx.save();
    ctx.font = `800 ${compact ? 11 : 13}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    pills.forEach((p, idx) => {
      const px = tx + idx * (pW + gap);
      ctx.fillStyle = p.active ? 'rgba(255, 224, 130, 0.22)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(px, aY, pW, aH);
      ctx.strokeStyle = p.active ? p.col : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = p.active ? 2.0 : 1;
      ctx.strokeRect(px, aY, pW, aH);
      ctx.fillStyle = p.active ? p.col : '#9ab0c4';
      ctx.fillText(p.label, px + pW * 0.5, aY + aH * 0.5 + 0.5);
    });
    ctx.restore();

    // Divider before penetration readout
    const divY = aY + aH + (compact ? 8 : 11);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(tx, divY);
    ctx.lineTo(tx + tw, divY);
    ctx.stroke();

    // Row 4: Target Info (penetration symbol + up to 3 directly visible enemy contacts)
    if (targetInfo && targetInfo.contacts && targetInfo.contacts.length > 0) {
      const contacts = targetInfo.contacts;
      const marker = showPenMarker ? targetInfo.marker : null;
      const hasMarker = marker === 'pen' || marker === 'marginal' || marker === 'ricochet';
      const isPen = marker === 'pen';
      const isMarg = marker === 'marginal';
      const col = hasMarker
        ? (isPen ? '#4dff91' : isMarg ? '#ffd24d' : '#ff5b4d')
        : '#8ec5f0';
      const bgCol = hasMarker
        ? (isPen ? 'rgba(77, 255, 145, 0.14)' : isMarg ? 'rgba(255, 210, 77, 0.14)' : 'rgba(255, 91, 77, 0.14)')
        : 'rgba(130, 190, 240, 0.10)';
      const borderCol = hasMarker ? col : 'rgba(130, 190, 240, 0.45)';

      // Left framed square vector icon badge (○ / △ / × or neutral LOS sight)
      const badgeSize = compact ? 40 : 48;
      const bx = tx;
      const by = divY + (compact ? 7 : 8);
      const cx = bx + badgeSize * 0.5;
      const cy = by + badgeSize * 0.5;
      ctx.save();
      ctx.fillStyle = bgCol;
      ctx.fillRect(bx, by, badgeSize, badgeSize);
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, badgeSize, badgeSize);

      ctx.strokeStyle = col;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (isPen) {
        ctx.lineWidth = compact ? 2.6 : 3.2;
        const r = compact ? 10 : 13;
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      } else if (isMarg) {
        ctx.lineWidth = compact ? 2.6 : 3.2;
        const r = compact ? 11 : 14;
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx + r * 0.96, cy + r * 0.78);
        ctx.lineTo(cx - r * 0.96, cy + r * 0.78);
        ctx.closePath();
      } else if (hasMarker) {
        ctx.lineWidth = compact ? 2.6 : 3.2;
        const r = compact ? 9 : 12;
        ctx.moveTo(cx - r, cy - r);
        ctx.lineTo(cx + r, cy + r);
        ctx.moveTo(cx + r, cy - r);
        ctx.lineTo(cx - r, cy + r);
      } else {
        // Minimal neutral LOS sight mark when enemies are visible without gun on target
        ctx.lineWidth = 1.6;
        const r = compact ? 6 : 8;
        const tIn = r + 2;
        const tOut = r + (compact ? 5 : 6.5);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.moveTo(cx - tOut, cy); ctx.lineTo(cx - tIn, cy);
        ctx.moveTo(cx + tIn, cy); ctx.lineTo(cx + tOut, cy);
        ctx.moveTo(cx, cy - tOut); ctx.lineTo(cx, cy - tIn);
        ctx.moveTo(cx, cy + tIn); ctx.lineTo(cx, cy + tOut);
      }
      ctx.stroke();

      // Right column: up to 3 directly visible enemies (name + HP bar + distance)
      const rx = bx + badgeSize + (compact ? 9 : 12);
      const fracs = contacts.length === 1 ? [0.50] : contacts.length === 2 ? [0.30, 0.70] : [0.17, 0.50, 0.83];
      const dotR = compact ? 2.2 : 2.6;
      const fontSz = compact ? 10 : 12;
      const distColW = compact ? 34 : 42;
      const hpBarW = compact ? 36 : 54;
      const hpBarH = compact ? 4 : 5;
      ctx.textBaseline = 'middle';
      contacts.forEach((entry, idx) => {
        const rowY = by + badgeSize * fracs[idx];
        const tSpec = getTankSpec(entry.tank.tankType);
        const dotCol = entry.aimed && hasMarker ? col : (entry.aimed ? '#ffd24d' : '#ff5b4d');

        ctx.fillStyle = dotCol;
        ctx.beginPath();
        ctx.arc(rx + 3, rowY, dotR, 0, Math.PI * 2);
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.font = `800 ${fontSz}px monospace`;
        ctx.fillStyle = entry.aimed ? '#ffffff' : '#d8e6f3';
        ctx.fillText(tSpec.shortName.toUpperCase(), rx + 10, rowY);

        // Compact enemy HP bar
        const hpBarX = tx + tw - distColW - hpBarW;
        const hpBarY = rowY - hpBarH * 0.5;
        const eHpPct = Math.max(0, Math.min(1, entry.tank.hp / Math.max(1, entry.tank.maxHp)));
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(hpBarX, hpBarY, hpBarW, hpBarH);
        ctx.fillStyle = '#ff5b4d';
        ctx.fillRect(hpBarX, hpBarY, hpBarW * eHpPct, hpBarH);
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(hpBarX, hpBarY, hpBarW, hpBarH);

        ctx.textAlign = 'right';
        ctx.font = `700 ${fontSz}px monospace`;
        ctx.fillStyle = entry.aimed ? '#ffe082' : '#9ec4e6';
        ctx.fillText(`${entry.distM}m`, tx + tw, rowY);
      });
      ctx.restore();
    } else {
      ctx.textAlign = 'center';
      ctx.font = `700 ${compact ? 12 : 13}px monospace`;
      ctx.fillStyle = 'rgba(170, 192, 214, 0.72)';
      ctx.fillText('NO TARGET INFO', tx + tw * 0.5, divY + (compact ? 28 : 35));
    }
    ctx.restore();
  }

  _drawMobileStatusPanel(ctx, w, h, self, spec, viewMode, lastHit, damageIndicators = []) {
    const x = 12;
    const y = 44;
    const pw = 216;
    const ph = 84;
    const hpPct = Math.max(0, Math.min(1, self.hp / Math.max(1, self.maxHp)));
    const dollW = 64;
    const divX = x + dollW;
    const rx = divX + 8;
    const rw = pw - dollW - 16;

    ctx.save();
    ctx.fillStyle = 'rgba(9, 15, 22, 0.80)';
    ctx.fillRect(x, y, pw, ph);
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.30)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(x, y, pw, ph);
    ctx.fillStyle = 'rgba(240, 191, 98, 0.72)';
    ctx.fillRect(x, y, pw, 2.5);

    // Divider
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(divX, y + 6);
    ctx.lineTo(divX, y + ph - 6);
    ctx.stroke();

    // Left: Miniature Hull / Turret Paperdoll + live incoming-fire markers
    const dcx = x + dollW * 0.5;
    const dcy = y + 39;
    const blinkRed = Math.floor(performance.now() / 220) % 2 === 0;
    const hullRelRot = -(self.hullYaw - self.turretYaw);

    ctx.save();
    ctx.translate(dcx, dcy);
    ctx.scale(0.50, 0.50);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.rotate(hullRelRot);
    const trackBad = self.trackTimer > 0;
    const trackCol = trackBad ? (blinkRed ? '#ff5b4d' : '#aa2e24') : '#4dff91';
    ctx.fillStyle = trackBad ? 'rgba(255, 91, 77, 0.35)' : 'rgba(77, 255, 145, 0.18)';
    ctx.strokeStyle = trackCol;
    ctx.lineWidth = 2;
    ctx.fillRect(-26, -32, 9, 64);
    ctx.strokeRect(-26, -32, 9, 64);
    ctx.fillRect(17, -32, 9, 64);
    ctx.strokeRect(17, -32, 9, 64);

    const hullStroke = hpPct > 0.5 ? '#7ee787' : hpPct > 0.25 ? '#ffd24d' : '#ff5b4d';
    ctx.fillStyle = hpPct > 0.5 ? 'rgba(126, 231, 135, 0.18)' : hpPct > 0.25 ? 'rgba(255, 210, 77, 0.22)' : 'rgba(255, 91, 77, 0.28)';
    ctx.strokeStyle = hullStroke;
    ctx.fillRect(-16, -29, 32, 58);
    ctx.strokeRect(-16, -29, 32, 58);

    const engBad = Boolean(self.engineDamaged);
    ctx.fillStyle = engBad ? (blinkRed ? '#ff5b4d' : '#8a231c') : 'rgba(77, 255, 145, 0.38)';
    ctx.fillRect(-11, 13, 22, 13);

    if (lastHit && lastHit.timer > 0) {
      const alpha = Math.min(1, lastHit.timer / 0.8);
      ctx.strokeStyle = lastHit.outcome === 'ricochet'
        ? `rgba(255, 210, 77, ${alpha})`
        : `rgba(255, 65, 54, ${alpha})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      if (lastHit.zone === 'rear' || lastHit.zone === 'turret_rear') {
        ctx.moveTo(-20, 34); ctx.lineTo(20, 34);
      } else if (lastHit.zone === 'side' || lastHit.zone === 'turret_side') {
        ctx.moveTo(-30, -24); ctx.lineTo(-30, 24);
        ctx.moveTo(30, -24); ctx.lineTo(30, 24);
      } else {
        ctx.moveTo(-20, -35); ctx.lineTo(20, -35);
      }
      ctx.stroke();
    }
    ctx.restore();

    const turBad = Boolean(self.turretDamaged);
    ctx.strokeStyle = turBad ? '#ff6b5c' : '#b5e8c6';
    ctx.fillStyle = turBad ? 'rgba(255, 107, 92, 0.4)' : 'rgba(181, 232, 198, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -1, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(0, -45);
    ctx.stroke();

    if (damageIndicators && damageIndicators.length > 0) {
      for (const d of damageIndicators) {
        if (!d || d.timer <= 0) continue;
        const relFromTurret = d.worldYaw != null ? -(d.worldYaw - self.turretYaw) : (d.relAngle || 0);
        const ang = -Math.PI * 0.5 + relFromTurret;
        const alpha = Math.max(0, Math.min(1, d.timer / 1.1));
        const rgb = d.outcome === 'ricochet' ? '255, 210, 77' : '255, 68, 56';
        ctx.strokeStyle = `rgba(${rgb}, ${alpha * 0.92})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 48, ang - 0.30, ang + 0.30);
        ctx.stroke();
        ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 39, Math.sin(ang) * 39);
        ctx.lineTo(Math.cos(ang - 0.18) * 53, Math.sin(ang - 0.18) * 53);
        ctx.lineTo(Math.cos(ang + 0.18) * 53, Math.sin(ang + 0.18) * 53);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // Mini hatch label at bottom of paperdoll column
    const hatchOpen = Boolean(self.hatchOpen && !self.commanderInjured);
    ctx.font = '800 7.5px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = self.commanderInjured ? '#ff7a6b' : hatchOpen ? '#4dff91' : '#7ec0ff';
    ctx.fillText(self.commanderInjured ? '負傷' : (hatchOpen ? 'HATCH:OPEN' : 'HATCH:CLSD'), dcx, y + ph - 7);

    // Right Row 1: Vehicle short name + km/h + live gear badge
    const kmh = Math.round(Math.abs(self.speed) * 3.6);
    const activeGear = self.activeGear != null ? self.activeGear : (self.gearNotch || 0);
    const gearLabel = activeGear > 0 ? String(activeGear) : activeGear < 0 ? `R${Math.abs(activeGear)}` : 'N';
    const isCruise = Boolean(self.gearNotch && self.gearNotch !== 0);

    ctx.textAlign = 'left';
    ctx.font = '800 10px sans-serif';
    ctx.fillStyle = '#d4e2f0';
    ctx.fillText(spec.shortName, rx, y + 18);

    // Gear badge on right edge
    const gbW = 24;
    const gbH = 16;
    const gbX = rx + rw - gbW;
    const gbY = y + 7;
    ctx.fillStyle = isCruise ? 'rgba(255, 210, 77, 0.28)' : 'rgba(255, 255, 255, 0.10)';
    ctx.fillRect(gbX, gbY, gbW, gbH);
    ctx.strokeStyle = isCruise ? '#ffd24d' : 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1;
    ctx.strokeRect(gbX, gbY, gbW, gbH);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 10px monospace';
    ctx.fillStyle = isCruise ? '#ffe082' : '#eaf3fc';
    ctx.fillText(gearLabel, gbX + gbW * 0.5, gbY + gbH * 0.5 + 0.5);

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    ctx.font = '800 11px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${kmh}km/h`, gbX - 5, y + 18);

    // Right Row 2: Horizontal HP bar
    const hpY = y + 29;
    const hpH = 14;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(rx, hpY, rw, hpH);
    ctx.fillStyle = hpPct > 0.5 ? '#4dff91' : hpPct > 0.25 ? '#ffd24d' : '#ff5b4d';
    ctx.fillRect(rx, hpY, rw * hpPct, hpH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.strokeRect(rx, hpY, rw, hpH);
    ctx.font = '800 9.5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = hpPct > 0.35 ? '#06100a' : '#ffffff';
    ctx.fillText(`HP ${Math.max(0, Math.round(self.hp))}/${Math.round(self.maxHp)}`, rx + rw * 0.5, hpY + hpH * 0.5 + 0.5);

    // Right Row 3: 4 inline slim module chips
    const chips = [
      { lbl: self.trackTimer > 0 ? `履${Math.ceil(self.trackTimer)}` : '履', bad: self.trackTimer > 0 },
      { lbl: '砲', bad: Boolean(self.turretDamaged) },
      { lbl: '機', bad: Boolean(self.engineDamaged) },
      { lbl: '長', bad: Boolean(self.commanderInjured) },
    ];
    const cGap = 4;
    const cW = (rw - cGap * 3) / 4;
    const cY = y + 51;
    const cH = 22;
    ctx.font = '800 10px sans-serif';
    chips.forEach((c, idx) => {
      const cx = rx + idx * (cW + cGap);
      ctx.fillStyle = c.bad ? 'rgba(255, 65, 54, 0.48)' : 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(cx, cY, cW, cH);
      ctx.strokeStyle = c.bad ? '#ff5b4d' : 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = c.bad ? 1.5 : 1;
      ctx.strokeRect(cx, cY, cW, cH);
      ctx.fillStyle = c.bad ? '#ffe2de' : '#8ea3b8';
      ctx.fillText(c.lbl, cx + cW * 0.5, cY + cH * 0.5 + 0.5);
    });
    ctx.restore();
  }

  _drawMobileFireBar(ctx, w, h, self, spec, viewMode, zoomActive, scopeMag, targetInfo, rangefinder, showPenMarker) {
    if (w < 540) return;
    const bw = Math.max(188, Math.min(268, w - 390));
    const bh = 44;
    const x = Math.floor((w - bw) * 0.5);
    const y = h - bh - 10;

    ctx.save();
    ctx.fillStyle = 'rgba(9, 15, 22, 0.80)';
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.30)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(x, y, bw, bh);
    ctx.fillStyle = 'rgba(126, 231, 135, 0.68)';
    ctx.fillRect(x, y, bw, 2.5);

    // Left 28x28 penetration / LOS badge
    const badgeSize = 28;
    const bx = x + 7;
    const by = y + Math.floor((bh - badgeSize) * 0.5) + 1;
    const bcx = bx + badgeSize * 0.5;
    const bcy = by + badgeSize * 0.5;
    const hasContacts = Boolean(targetInfo && targetInfo.contacts && targetInfo.contacts.length > 0);
    const marker = (hasContacts && showPenMarker) ? targetInfo.marker : null;
    const isPen = marker === 'pen';
    const isMarg = marker === 'marginal';
    const isRic = marker === 'ricochet';
    const col = isPen ? '#4dff91' : isMarg ? '#ffd24d' : isRic ? '#ff5b4d' : (hasContacts ? '#8ec5f0' : 'rgba(160,185,205,0.45)');
    const bgCol = isPen ? 'rgba(77,255,145,0.16)' : isMarg ? 'rgba(255,210,77,0.16)' : isRic ? 'rgba(255,91,77,0.16)' : 'rgba(130,190,240,0.08)';

    ctx.fillStyle = bgCol;
    ctx.fillRect(bx, by, badgeSize, badgeSize);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(bx, by, badgeSize, badgeSize);

    ctx.strokeStyle = col;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (isPen) {
      ctx.lineWidth = 2.4;
      ctx.arc(bcx, bcy, 8, 0, Math.PI * 2);
    } else if (isMarg) {
      ctx.lineWidth = 2.4;
      ctx.moveTo(bcx, bcy - 8.5);
      ctx.lineTo(bcx + 8, bcy + 6.5);
      ctx.lineTo(bcx - 8, bcy + 6.5);
      ctx.closePath();
    } else if (isRic) {
      ctx.lineWidth = 2.4;
      ctx.moveTo(bcx - 7, bcy - 7); ctx.lineTo(bcx + 7, bcy + 7);
      ctx.moveTo(bcx + 7, bcy - 7); ctx.lineTo(bcx - 7, bcy + 7);
    } else {
      ctx.lineWidth = 1.4;
      ctx.arc(bcx, bcy, 5, 0, Math.PI * 2);
      ctx.moveTo(bcx - 9, bcy); ctx.lineTo(bcx - 6.5, bcy);
      ctx.moveTo(bcx + 6.5, bcy); ctx.lineTo(bcx + 9, bcy);
      ctx.moveTo(bcx, bcy - 9); ctx.lineTo(bcx, bcy - 6.5);
      ctx.moveTo(bcx, bcy + 6.5); ctx.lineTo(bcx, bcy + 9);
    }
    ctx.stroke();

    const rx = bx + badgeSize + 8;
    const rw = x + bw - rx - 8;

    // Top row: reload bar + real-time rangefinder
    const rMax = Math.max(0.1, self.reloadMax || spec?.reloadSec || 5);
    const ready = self.reloadTimer <= 0;
    const reloadPct = ready ? 1 : Math.max(0, Math.min(1, 1 - self.reloadTimer / rMax));
    const rangeTxt = rangefinder ? `${rangefinder.distM}m` : '---';
    const rangeColor = rangefinder?.kind === 'tank' ? '#4dff91' : rangefinder ? '#ffe082' : '#7f97ad';
    const rangeW = 38;
    const barW = Math.max(60, rw - rangeW - 4);
    const barY = y + 8;
    const barH = 12;

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(rx, barY, barW, barH);
    ctx.fillStyle = ready ? '#4dff91' : '#ff9f43';
    ctx.fillRect(rx, barY, barW * reloadPct, barH);
    ctx.font = '800 8.5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#07100a';
    const clipSuffix = (self.clipSize || 1) > 1 ? ` [${self.clipLeft ?? 0}/${self.clipSize}]` : '';
    ctx.fillText(ready ? `READY${clipSuffix}` : `装填 ${self.reloadTimer.toFixed(1)}s`, rx + barW * 0.5, barY + barH * 0.5 + 0.5);

    ctx.textAlign = 'right';
    ctx.font = '800 9.5px monospace';
    ctx.fillStyle = rangeColor;
    ctx.fillText(rangeTxt, rx + rw, barY + barH * 0.5 + 0.5);

    // Bottom row: closest visible contact or optics / NO TARGET INFO
    const bRowY = y + 31;
    if (hasContacts) {
      const c = targetInfo.contacts[0];
      const distStr = `${c.distM}m`;
      ctx.font = '700 9.5px monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = c.aimed ? '#ffe082' : '#9ec4e6';
      ctx.fillText(distStr, rx + rw, bRowY);

      const miniW = 34;
      const miniX = rx + rw - 38 - miniW;
      const hpFrac = Math.max(0, Math.min(1, c.hpPct != null ? c.hpPct : 1));
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(miniX, bRowY - 3, miniW, 6);
      ctx.fillStyle = hpFrac > 0.5 ? '#ff7060' : hpFrac > 0.25 ? '#ffd24d' : '#ff3f34';
      ctx.fillRect(miniX, bRowY - 3, miniW * hpFrac, 6);

      ctx.textAlign = 'left';
      ctx.font = '800 9.5px sans-serif';
      ctx.fillStyle = c.aimed ? '#ffe082' : '#dce8f4';
      const maxNameW = Math.max(40, miniX - rx - 4);
      ctx.fillText(c.name, rx, bRowY, maxNameW);
    } else {
      const open = Boolean(self.hatchOpen && !self.commanderInjured);
      const opticsTxt = viewMode === 'gunner'
        ? `砲手 ${(scopeMag || 2.5).toFixed(1)}x`
        : viewMode === 'commander' && zoomActive && open
          ? '双眼鏡 3.2x'
          : 'NO TARGET INFO';
      ctx.textAlign = 'center';
      ctx.font = '700 9.5px monospace';
      ctx.fillStyle = 'rgba(170, 192, 214, 0.78)';
      ctx.fillText(opticsTxt, rx + rw * 0.5, bRowY);
    }
    ctx.restore();
  }

  _drawMinimap(ctx, w, snapshot, self, compact, isTouch = false) {
    const size = isTouch ? 92 : (compact ? 116 : 172);
    const x0 = w - size - (isTouch ? 12 : 16);
    const y0 = isTouch ? 10 : 14;
    const cx = x0 + size * 0.5;
    const cy = y0 + size * 0.5;
    const radius = size * 0.5;
    const toMap = (wx, wz) => ({
      mx: x0 + ((wx + TANK_MAP_HALF) / (TANK_MAP_HALF * 2)) * size,
      my: y0 + ((wz + TANK_MAP_HALF) / (TANK_MAP_HALF * 2)) * size,
    });

    ctx.save();
    // Circular radar backdrop
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18, 26, 20, 0.86)';
    ctx.fill();

    // Clip all terrain, buildings, and icons cleanly to the circular radar
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
    ctx.clip();

    // Faint radar range ring & crosshairs
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();

    const map = getTankMap(snapshot.mapId);
    const mapScale = size / (TANK_MAP_HALF * 2);

    // River / stream band
    if (map.river) {
      ctx.fillStyle = map.river.passable ? 'rgba(47, 109, 130, 0.72)' : 'rgba(38, 104, 152, 0.88)';
      if (map.river.axis === 'ns') {
        const hw = Math.max(4, map.river.halfWidth * mapScale * 2);
        ctx.beginPath();
        for (let z = -TANK_MAP_HALF; z <= TANK_MAP_HALF; z += 40) {
          const rx = getRiverCenter(map.river, z);
          const pt = toMap(rx, z);
          if (z === -TANK_MAP_HALF) ctx.moveTo(pt.mx, pt.my);
          else ctx.lineTo(pt.mx, pt.my);
        }
        ctx.strokeStyle = 'rgba(42, 118, 168, 0.90)';
        ctx.lineWidth = hw;
        ctx.stroke();
      } else {
        const stPt = toMap(0, map.river.center);
        ctx.fillRect(x0, stPt.my - 2, size, 4);
      }
    }

    // Bridges (clearly highlighted across rivers)
    for (const br of map.bridges || []) {
      const bm = toMap(br.x, br.z);
      const bw = Math.max(4, br.w * mapScale);
      const bd = Math.max(4, br.l * mapScale);
      ctx.fillStyle = '#dfd4be';
      ctx.fillRect(bm.mx - bw * 0.5, bm.my - bd * 0.5, bw, bd);
    }

    // Cover footprints (houses, ruins, bunkers, walls, bocage hedgerows, boulders, wrecks)
    for (const b of map.buildings) {
      const st = getBuildingStateLevel(snapshot.buildingStates, b.id);
      if (isBuildingPassable(b, st)) continue;
      const bm = toMap(b.x, b.z);
      const bw = Math.max(2, b.w * mapScale);
      const bd = Math.max(2, b.d * mapScale);
      if (st >= 2) ctx.fillStyle = 'rgba(85, 82, 78, 0.55)';
      else if (st === 1) ctx.fillStyle = 'rgba(96, 78, 66, 0.72)';
      else if (b.kind === 'hedge') ctx.fillStyle = 'rgba(54, 105, 44, 0.82)';
      else if (b.kind === 'fallen_tree') ctx.fillStyle = 'rgba(130, 96, 62, 0.85)';
      else if (b.kind === 'church' || b.kind === 'tower') ctx.fillStyle = 'rgba(225, 178, 118, 0.95)';
      else if (b.kind === 'barricade') ctx.fillStyle = 'rgba(196, 152, 98, 0.88)';
      else if (b.kind === 'rock') ctx.fillStyle = 'rgba(116, 122, 128, 0.82)';
      else if (b.kind === 'wreck') ctx.fillStyle = 'rgba(90, 72, 58, 0.88)';
      else if (b.kind === 'bunker') ctx.fillStyle = 'rgba(165, 172, 178, 0.85)';
      else ctx.fillStyle = 'rgba(182, 168, 146, 0.78)';
      ctx.fillRect(bm.mx - bw * 0.5, bm.my - bd * 0.5, bw, bd);
    }

    // Repair bases (pulsing when player needs persistent RTB repair)
    const needsRtb = Boolean(self.turretDamaged || self.engineDamaged || self.commanderInjured);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
    for (const base of map.repairBases) {
      const m = toMap(base.x, base.z);
      const isOwn = base.team === self.team;
      ctx.strokeStyle = base.team === 'blue' ? '#4ca3ff' : '#ff6b5c';
      ctx.lineWidth = needsRtb && isOwn ? 2.5 : 1.4;
      ctx.beginPath();
      ctx.arc(m.mx, m.my, needsRtb && isOwn ? 6 + pulse * 4 : 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.lineWidth = 1;

    // Cap zones
    for (const cz of snapshot.capZones || []) {
      const m = toMap(cz.x, cz.z);
      ctx.fillStyle = cz.owner === 'blue' ? '#4ca3ff' : cz.owner === 'red' ? '#ff6b5c' : '#e6eef7';
      ctx.font = '800 9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cz.id, m.mx, m.my);
    }

    // Tanks
    const isTeamMode = snapshot.mode?.isTeamMode !== false;
    const spotted = new Set(snapshot.spottedByTeam?.[self.team] || []);
    for (const t of snapshot.tanks) {
      if (!t.alive) continue;
      const isSelf = t.id === self.id;
      const isAlly = !isSelf && isTeamMode && t.team === self.team;
      if (!isSelf && !isAlly && !snapshot.rules?.alwaysSpotEnemies && !spotted.has(t.id)) continue;
      const m = toMap(t.pos[0], t.pos[2]);
      ctx.fillStyle = isSelf ? '#4dff91' : isAlly ? '#5eb0ff' : '#ff5b4d';
      ctx.beginPath();
      ctx.arc(m.mx, m.my, isSelf ? 3.5 : 2.8, 0, Math.PI * 2);
      ctx.fill();
      if (isSelf) {
        // Translucent turret view cone
        const ang = Math.atan2(-Math.cos(t.turretYaw), -Math.sin(t.turretYaw));
        ctx.fillStyle = 'rgba(77, 255, 145, 0.16)';
        ctx.beginPath();
        ctx.moveTo(m.mx, m.my);
        ctx.arc(m.mx, m.my, 24, ang - 0.35, ang + 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(77,255,145,0.85)';
        ctx.beginPath();
        ctx.moveTo(m.mx, m.my);
        ctx.lineTo(m.mx - Math.sin(t.turretYaw) * 16, m.my - Math.cos(t.turretYaw) * 16);
        ctx.stroke();
      }
    }

    // Subtle dashed playable boundary ring inside radar
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(224, 138, 76, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * (TANK_BOUNDARY / TANK_MAP_HALF), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // End circular clip
    ctx.restore();

    // Crisp outer circular border & golden top heading arc
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(130, 190, 240, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.strokeStyle = 'rgba(240, 191, 98, 0.7)';
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // Compact North label
    ctx.fillStyle = 'rgba(240, 191, 98, 0.9)';
    ctx.font = `800 ${isTouch ? 8 : 9}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, y0 + 7);

    ctx.restore();
  }

  _drawRepairBar(ctx, w, h, progress) {
    const bw = 200;
    const x = (w - bw) * 0.5;
    const y = h * 0.78;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 14, 20, 0.8)';
    ctx.fillRect(x, y, bw, 22);
    ctx.fillStyle = '#4dff91';
    ctx.fillRect(x + 2, y + 2, (bw - 4) * Math.max(0, Math.min(1, progress)), 18);
    ctx.fillStyle = '#081016';
    ctx.font = '800 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('帰還修理・補給中...', w * 0.5, y + 15);
    ctx.restore();
  }
}
